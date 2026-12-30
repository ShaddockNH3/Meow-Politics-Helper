import { DurableObject } from 'cloudflare:workers'
import {
  randomToken,
  sanitizeDeviceName,
  sanitizePlatform,
  sha256Hex,
  timingSafeEqualStr,
} from './crypto'

const MAX_OPS_PER_PUSH = 100
const MAX_OP_CIPHERTEXT_LEN = 2 * 1024 * 1024 // 2 MiB
const MAX_SNAPSHOT_CIPHERTEXT_LEN = 4 * 1024 * 1024 // 4 MiB
const MAX_PULL_LIMIT = 500

export interface DeviceRecord {
  device_id: string
  name: string
  platform: string
  created_at: number
  last_seen_at: number
  is_current?: boolean
}

export interface IncomingOp {
  op_id: string
  device_id: string
  ciphertext: string
}

export type StoredOp = {
  seq: number
  op_id: string
  device_id: string
  ciphertext: string
  created_at: number
}

export interface VaultRpcError {
  ok: false
  status: number
  error: string
}

type DeviceRow = {
  device_id: string
  name: string
  platform: string
  token_hash: string
  created_at: number
  last_seen_at: number
  revoked_at: number | null
}

export class SyncVault extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS vault_meta (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          vault_id TEXT NOT NULL,
          auth_proof_hash TEXT NOT NULL,
          latest_seq INTEGER NOT NULL DEFAULT 0,
          created_at INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS devices (
          device_id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          platform TEXT NOT NULL,
          token_hash TEXT NOT NULL UNIQUE,
          created_at INTEGER NOT NULL,
          last_seen_at INTEGER NOT NULL,
          revoked_at INTEGER
        );
        CREATE TABLE IF NOT EXISTS sync_ops (
          seq INTEGER PRIMARY KEY AUTOINCREMENT,
          op_id TEXT NOT NULL UNIQUE,
          device_id TEXT NOT NULL,
          ciphertext TEXT NOT NULL,
          created_at INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS snapshots (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          base_seq INTEGER NOT NULL,
          ciphertext TEXT NOT NULL,
          created_at INTEGER NOT NULL
        );
      `)
    })
  }

  private getMeta(): { vault_id: string; auth_proof_hash: string; latest_seq: number } | null {
    const rows = this.ctx.storage.sql
      .exec<{ vault_id: string; auth_proof_hash: string; latest_seq: number }>(
        'SELECT vault_id, auth_proof_hash, latest_seq FROM vault_meta WHERE id = 1',
      )
      .toArray()
    return rows.length ? rows[0] : null
  }

  private async authenticate(token: string): Promise<DeviceRow | null> {
    if (!token) return null
    const tokenHash = await sha256Hex(token)
    const rows = this.ctx.storage.sql
      .exec<DeviceRow>(
        'SELECT * FROM devices WHERE token_hash = ? AND revoked_at IS NULL',
        tokenHash,
      )
      .toArray()
    if (!rows.length) return null
    const dev = rows[0]
    const now = Date.now()
    this.ctx.storage.sql.exec(
      'UPDATE devices SET last_seen_at = ? WHERE device_id = ?',
      now,
      dev.device_id,
    )
    dev.last_seen_at = now
    return dev
  }

  private broadcastSyncNotify(excludeDeviceId: string, latestSeq: number): void {
    const sockets = this.ctx.getWebSockets()
    const payload = JSON.stringify({ type: 'sync_notify', latest_seq: latestSeq })
    for (const ws of sockets) {
      const tags = this.ctx.getTags(ws)
      if (excludeDeviceId && tags.includes(excludeDeviceId)) continue
      try {
        ws.send(payload)
      } catch {
        // 忽略已断开连接
      }
    }
  }

  async createVault(input: {
    vault_id: string
    auth_proof: string
    device_id: string
    device_name: string
    platform: string
  }): Promise<
    | { ok: true; vault_id: string; device_id: string; device_token: string; latest_seq: number }
    | VaultRpcError
  > {
    if (this.getMeta()) {
      return { ok: false, status: 409, error: '该同步空间已存在' }
    }
    if (!input.vault_id || !input.auth_proof || !input.device_id) {
      return { ok: false, status: 400, error: '初始化参数不完整' }
    }

    const now = Date.now()
    const proofHash = await sha256Hex(input.auth_proof)
    const deviceToken = randomToken(32)
    const tokenHash = await sha256Hex(deviceToken)

    this.ctx.storage.sql.exec(
      'INSERT INTO vault_meta (id, vault_id, auth_proof_hash, latest_seq, created_at) VALUES (1, ?, ?, 0, ?)',
      input.vault_id,
      proofHash,
      now,
    )
    this.ctx.storage.sql.exec(
      `INSERT INTO devices (device_id, name, platform, token_hash, created_at, last_seen_at, revoked_at)
       VALUES (?, ?, ?, ?, ?, ?, NULL)`,
      input.device_id,
      sanitizeDeviceName(input.device_name, '主设备'),
      sanitizePlatform(input.platform),
      tokenHash,
      now,
      now,
    )

    return {
      ok: true,
      vault_id: input.vault_id,
      device_id: input.device_id,
      device_token: deviceToken,
      latest_seq: 0,
    }
  }

  async issueDeviceForPairing(input: {
    host_token: string
    guest_device_id: string
    guest_device_name: string
    guest_platform: string
  }): Promise<{ ok: true; device_token: string; vault_id: string } | VaultRpcError> {
    const meta = this.getMeta()
    if (!meta) return { ok: false, status: 404, error: '同步空间不存在' }
    const host = await this.authenticate(input.host_token)
    if (!host) return { ok: false, status: 401, error: '当前设备凭证已失效' }

    const now = Date.now()
    const guestToken = randomToken(32)
    const tokenHash = await sha256Hex(guestToken)
    const devId = input.guest_device_id.slice(0, 64)

    this.ctx.storage.sql.exec(
      `INSERT OR REPLACE INTO devices (device_id, name, platform, token_hash, created_at, last_seen_at, revoked_at)
       VALUES (?, ?, ?, ?, ?, ?, NULL)`,
      devId,
      sanitizeDeviceName(input.guest_device_name, '新设备'),
      sanitizePlatform(input.guest_platform),
      tokenHash,
      now,
      now,
    )
    return { ok: true, device_token: guestToken, vault_id: meta.vault_id }
  }

  async recoverDevice(input: {
    auth_proof: string
    device_id: string
    device_name: string
    platform: string
  }): Promise<
    | { ok: true; vault_id: string; device_id: string; device_token: string; latest_seq: number }
    | VaultRpcError
  > {
    const meta = this.getMeta()
    if (!meta) return { ok: false, status: 404, error: '未找到对应的同步空间' }
    if (!input.auth_proof || !input.device_id) {
      return { ok: false, status: 400, error: '恢复参数不完整' }
    }

    const proofHash = await sha256Hex(input.auth_proof)
    if (!timingSafeEqualStr(proofHash, meta.auth_proof_hash)) {
      return { ok: false, status: 403, error: '恢复码校验失败' }
    }

    const now = Date.now()
    const deviceToken = randomToken(32)
    const tokenHash = await sha256Hex(deviceToken)

    this.ctx.storage.sql.exec(
      `INSERT OR REPLACE INTO devices (device_id, name, platform, token_hash, created_at, last_seen_at, revoked_at)
       VALUES (?, ?, ?, ?, ?, ?, NULL)`,
      input.device_id.slice(0, 64),
      sanitizeDeviceName(input.device_name, '恢复设备'),
      sanitizePlatform(input.platform),
      tokenHash,
      now,
      now,
    )
    return {
      ok: true,
      vault_id: meta.vault_id,
      device_id: input.device_id,
      device_token: deviceToken,
      latest_seq: meta.latest_seq,
    }
  }

  async pushOps(input: {
    token: string
    ops: IncomingOp[]
  }): Promise<{ ok: true; latest_seq: number; accepted: number; duplicates: number } | VaultRpcError> {
    const dev = await this.authenticate(input.token)
    if (!dev) return { ok: false, status: 401, error: '设备凭证无效或已被移除' }

    const ops = Array.isArray(input.ops) ? input.ops : []
    if (ops.length > MAX_OPS_PER_PUSH) {
      return { ok: false, status: 400, error: `单次最多上传 ${MAX_OPS_PER_PUSH} 条变更` }
    }

    const now = Date.now()
    let accepted = 0
    let duplicates = 0
    let latestSeq = this.getMeta()?.latest_seq ?? 0

    for (const op of ops) {
      if (!op || !op.op_id || typeof op.ciphertext !== 'string' || !op.ciphertext) {
        return { ok: false, status: 400, error: '变更数据包格式无效' }
      }
      if (op.ciphertext.length > MAX_OP_CIPHERTEXT_LEN) {
        return { ok: false, status: 413, error: '单条变更数据过大' }
      }
      const existing = this.ctx.storage.sql
        .exec<{ seq: number }>('SELECT seq FROM sync_ops WHERE op_id = ?', op.op_id)
        .toArray()
      if (existing.length) {
        duplicates += 1
        continue
      }
      const inserted = this.ctx.storage.sql
        .exec<{ seq: number }>(
          'INSERT INTO sync_ops (op_id, device_id, ciphertext, created_at) VALUES (?, ?, ?, ?) RETURNING seq',
          op.op_id,
          dev.device_id,
          op.ciphertext,
          now,
        )
        .one()
      latestSeq = inserted.seq
      accepted += 1
    }

    if (accepted > 0) {
      this.ctx.storage.sql.exec(
        'UPDATE vault_meta SET latest_seq = ? WHERE id = 1',
        latestSeq,
      )
      this.broadcastSyncNotify(dev.device_id, latestSeq)
    }

    return { ok: true, latest_seq: latestSeq, accepted, duplicates }
  }

  async pullOps(input: {
    token: string
    since: number
    limit?: number
  }): Promise<
    | {
        ok: true
        latest_seq: number
        snapshot: { base_seq: number; ciphertext: string; created_at: number } | null
        ops: StoredOp[]
        has_more: boolean
      }
    | VaultRpcError
  > {
    const dev = await this.authenticate(input.token)
    if (!dev) return { ok: false, status: 401, error: '设备凭证无效或已被移除' }

    const since = Math.max(0, Math.floor(Number(input.since) || 0))
    const limit = Math.min(MAX_PULL_LIMIT, Math.max(1, Math.floor(Number(input.limit) || 200)))
    const latestSeq = this.getMeta()?.latest_seq ?? 0

    let snapshot: { base_seq: number; ciphertext: string; created_at: number } | null = null
    let effectiveSince = since

    if (since === 0) {
      const snapRows = this.ctx.storage.sql
        .exec<{ base_seq: number; ciphertext: string; created_at: number }>(
          'SELECT base_seq, ciphertext, created_at FROM snapshots ORDER BY base_seq DESC LIMIT 1',
        )
        .toArray()
      if (snapRows.length) {
        snapshot = snapRows[0]
        effectiveSince = snapshot.base_seq
      }
    }

    const rows = this.ctx.storage.sql
      .exec<StoredOp>(
        'SELECT seq, op_id, device_id, ciphertext, created_at FROM sync_ops WHERE seq > ? ORDER BY seq ASC LIMIT ?',
        effectiveSince,
        limit + 1,
      )
      .toArray()

    const hasMore = rows.length > limit
    const ops = hasMore ? rows.slice(0, limit) : rows

    return {
      ok: true,
      latest_seq: latestSeq,
      snapshot,
      ops,
      has_more: hasMore,
    }
  }

  async saveSnapshot(input: {
    token: string
    base_seq: number
    ciphertext: string
  }): Promise<{ ok: true; base_seq: number } | VaultRpcError> {
    const dev = await this.authenticate(input.token)
    if (!dev) return { ok: false, status: 401, error: '设备凭证无效或已被移除' }
    if (!input.ciphertext || input.ciphertext.length > MAX_SNAPSHOT_CIPHERTEXT_LEN) {
      return { ok: false, status: 400, error: '快照数据无效或超过大小上限' }
    }
    const baseSeq = Math.max(0, Math.floor(Number(input.base_seq) || 0))
    const latestSeq = this.getMeta()?.latest_seq ?? 0
    if (baseSeq > latestSeq) {
      return { ok: false, status: 400, error: '快照版本号超出服务端当前序列' }
    }

    const now = Date.now()
    this.ctx.storage.sql.exec(
      'INSERT INTO snapshots (base_seq, ciphertext, created_at) VALUES (?, ?, ?)',
      baseSeq,
      input.ciphertext,
      now,
    )
    // 仅保留最新 1 份快照，控制免费存储占用
    this.ctx.storage.sql.exec(
      'DELETE FROM snapshots WHERE id NOT IN (SELECT id FROM snapshots ORDER BY base_seq DESC, id DESC LIMIT 1)',
    )
    return { ok: true, base_seq: baseSeq }
  }

  async listDevices(
    token: string,
  ): Promise<{ ok: true; devices: DeviceRecord[]; latest_seq: number } | VaultRpcError> {
    const dev = await this.authenticate(token)
    if (!dev) return { ok: false, status: 401, error: '设备凭证无效或已被移除' }

    const rows = this.ctx.storage.sql
      .exec<DeviceRow>(
        'SELECT device_id, name, platform, token_hash, created_at, last_seen_at, revoked_at FROM devices WHERE revoked_at IS NULL ORDER BY last_seen_at DESC',
      )
      .toArray()

    const devices: DeviceRecord[] = rows.map((r) => ({
      device_id: r.device_id,
      name: r.name,
      platform: r.platform,
      created_at: r.created_at,
      last_seen_at: r.last_seen_at,
      is_current: r.device_id === dev.device_id,
    }))

    return { ok: true, devices, latest_seq: this.getMeta()?.latest_seq ?? 0 }
  }

  async renameDevice(input: {
    token: string
    target_device_id: string
    name: string
  }): Promise<{ ok: true } | VaultRpcError> {
    const dev = await this.authenticate(input.token)
    if (!dev) return { ok: false, status: 401, error: '设备凭证无效或已被移除' }
    const targetId = input.target_device_id || dev.device_id
    const name = sanitizeDeviceName(input.name, '')
    if (!name) return { ok: false, status: 400, error: '设备名称不能为空' }

    this.ctx.storage.sql.exec(
      'UPDATE devices SET name = ? WHERE device_id = ? AND revoked_at IS NULL',
      name,
      targetId,
    )
    return { ok: true }
  }

  async revokeDevice(input: {
    token: string
    target_device_id: string
  }): Promise<{ ok: true } | VaultRpcError> {
    const dev = await this.authenticate(input.token)
    if (!dev) return { ok: false, status: 401, error: '设备凭证无效或已被移除' }
    if (!input.target_device_id) {
      return { ok: false, status: 400, error: '缺少目标设备 ID' }
    }

    this.ctx.storage.sql.exec(
      'UPDATE devices SET revoked_at = ? WHERE device_id = ? AND revoked_at IS NULL',
      Date.now(),
      input.target_device_id,
    )

    // 主动断开被移除设备的 WebSocket 连接
    for (const ws of this.ctx.getWebSockets(input.target_device_id)) {
      try {
        ws.close(4001, 'Device revoked')
      } catch {
        // 忽略
      }
    }
    return { ok: true }
  }

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get('Upgrade') !== 'websocket') {
      return new Response('Expected WebSocket', { status: 426 })
    }
    const url = new URL(request.url)
    const token = url.searchParams.get('token') || ''
    const dev = await this.authenticate(token)
    if (!dev) {
      return new Response('Unauthorized', { status: 401 })
    }

    const pair = new WebSocketPair()
    const client = pair[0]
    const server = pair[1]
    this.ctx.acceptWebSocket(server, [dev.device_id])
    const latestSeq = this.getMeta()?.latest_seq ?? 0
    server.send(JSON.stringify({ type: 'hello', latest_seq: latestSeq }))
    return new Response(null, { status: 101, webSocket: client })
  }

  webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): void {
    if (message === 'ping') {
      ws.send('pong')
    }
  }

  webSocketClose(): void {
    // WebSocket Hibernation 自动回收
  }
}
