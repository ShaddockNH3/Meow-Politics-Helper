import { DurableObject } from 'cloudflare:workers'
import {
  isValidPairCode,
  randomDigits,
  randomToken,
  sanitizeDeviceName,
  sanitizePlatform,
  timingSafeEqualStr,
} from './crypto'

const PAIRING_TTL_MS = 5 * 60 * 1000
const CLAIMED_CLEANUP_MS = 30 * 1000
const RATE_WINDOW_MS = 60 * 1000
const MAX_ATTEMPTS_PER_IP = 10
const MAX_FAILS_PER_CODE = 5

export type PairingStatus = 'waiting' | 'claimed' | 'approved' | 'rejected' | 'expired'

type PairingRow = {
  code: string
  vault_id: string
  host_device_id: string
  host_device_name: string
  host_platform: string
  host_eph_pub: string
  host_secret: string
  guest_device_id: string | null
  guest_device_name: string | null
  guest_platform: string | null
  guest_eph_pub: string | null
  guest_secret: string | null
  sealed_payload: string | null
  guest_token: string | null
  status: PairingStatus
  fail_count: number
  created_at: number
  expires_at: number
  consumed: number
}

export interface CreatePairingInput {
  vault_id: string
  host_device_id: string
  host_device_name: string
  host_platform: string
  eph_pub_a: string
}

export interface CreatePairingResult {
  code: string
  host_secret: string
  expires_at: number
}

export interface ClaimPairingInput {
  code: string
  ip: string
  guest_device_id: string
  guest_device_name: string
  guest_platform: string
  eph_pub_b: string
}

export interface ClaimPairingResult {
  ok: true
  code: string
  eph_pub_a: string
  host_device_name: string
  host_platform: string
  guest_secret: string
  expires_at: number
}

export interface ApprovePairingInput {
  code: string
  host_secret: string
  sealed_payload: string
  guest_token: string
}

export interface PairingStatusResult {
  status: PairingStatus
  expires_at?: number
  host_device_name?: string
  host_platform?: string
  eph_pub_a?: string
  guest_device_id?: string
  guest_device_name?: string
  guest_platform?: string
  eph_pub_b?: string
  vault_id?: string
  sealed_payload?: string
  guest_token?: string
}

export interface RpcError {
  ok: false
  status: number
  error: string
}

export class PairingHub extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS pairings (
          code TEXT PRIMARY KEY,
          vault_id TEXT NOT NULL,
          host_device_id TEXT NOT NULL,
          host_device_name TEXT NOT NULL,
          host_platform TEXT NOT NULL,
          host_eph_pub TEXT NOT NULL,
          host_secret TEXT NOT NULL,
          guest_device_id TEXT,
          guest_device_name TEXT,
          guest_platform TEXT,
          guest_eph_pub TEXT,
          guest_secret TEXT,
          sealed_payload TEXT,
          guest_token TEXT,
          status TEXT NOT NULL,
          fail_count INTEGER NOT NULL DEFAULT 0,
          created_at INTEGER NOT NULL,
          expires_at INTEGER NOT NULL,
          consumed INTEGER NOT NULL DEFAULT 0
        );
        CREATE TABLE IF NOT EXISTS rate_limits (
          ip TEXT PRIMARY KEY,
          attempts INTEGER NOT NULL,
          window_start INTEGER NOT NULL
        );
      `)
    })
  }

  private async scheduleNextAlarm(): Promise<void> {
    const row = this.ctx.storage.sql
      .exec<{ next_exp: number | null }>('SELECT MIN(expires_at) AS next_exp FROM pairings')
      .one()
    const nextExp = row?.next_exp
    if (nextExp && nextExp > 0) {
      await this.ctx.storage.setAlarm(Math.max(nextExp, Date.now() + 1000))
    } else {
      await this.ctx.storage.deleteAlarm()
    }
  }

  private notifySockets(code: string, role: 'host' | 'guest', payload: unknown): void {
    const tag = `${code}:${role}`
    const sockets = this.ctx.getWebSockets(tag)
    const msg = JSON.stringify(payload)
    for (const ws of sockets) {
      try {
        ws.send(msg)
      } catch {
        // 连接已关闭时忽略
      }
    }
  }

  private checkAndBumpRateLimit(ip: string): boolean {
    const now = Date.now()
    const key = (ip || 'unknown').slice(0, 64)
    const rows = this.ctx.storage.sql
      .exec<{ attempts: number; window_start: number }>(
        'SELECT attempts, window_start FROM rate_limits WHERE ip = ?',
        key,
      )
      .toArray()
    if (!rows.length || now - rows[0].window_start > RATE_WINDOW_MS) {
      this.ctx.storage.sql.exec(
        'INSERT OR REPLACE INTO rate_limits (ip, attempts, window_start) VALUES (?, 1, ?)',
        key,
        now,
      )
      return true
    }
    if (rows[0].attempts >= MAX_ATTEMPTS_PER_IP) {
      return false
    }
    this.ctx.storage.sql.exec(
      'UPDATE rate_limits SET attempts = attempts + 1 WHERE ip = ?',
      key,
    )
    return true
  }

  private getRow(code: string): PairingRow | null {
    const rows = this.ctx.storage.sql
      .exec<PairingRow>('SELECT * FROM pairings WHERE code = ?', code)
      .toArray()
    return rows.length ? rows[0] : null
  }

  async createPairing(input: CreatePairingInput): Promise<CreatePairingResult | RpcError> {
    const now = Date.now()
    // 顺带清理已过期记录
    this.ctx.storage.sql.exec('DELETE FROM pairings WHERE expires_at <= ?', now)

    if (!input.vault_id || !input.host_device_id || !input.eph_pub_a) {
      return { ok: false, status: 400, error: '配对请求参数不完整' }
    }

    let code = ''
    for (let i = 0; i < 16; i++) {
      const candidate = randomDigits(6)
      if (!this.getRow(candidate)) {
        code = candidate
        break
      }
    }
    if (!code) {
      return { ok: false, status: 503, error: '当前配对请求繁忙，请稍后再试' }
    }

    const hostSecret = randomToken(24)
    const expiresAt = now + PAIRING_TTL_MS

    this.ctx.storage.sql.exec(
      `INSERT INTO pairings (
        code, vault_id, host_device_id, host_device_name, host_platform,
        host_eph_pub, host_secret, status, fail_count, created_at, expires_at, consumed
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'waiting', 0, ?, ?, 0)`,
      code,
      input.vault_id,
      input.host_device_id,
      sanitizeDeviceName(input.host_device_name, '发起设备'),
      sanitizePlatform(input.host_platform),
      input.eph_pub_a,
      hostSecret,
      now,
      expiresAt,
    )

    await this.scheduleNextAlarm()
    return { code, host_secret: hostSecret, expires_at: expiresAt }
  }

  async claimPairing(input: ClaimPairingInput): Promise<ClaimPairingResult | RpcError> {
    if (!this.checkAndBumpRateLimit(input.ip)) {
      return { ok: false, status: 429, error: '尝试次数过多，请 1 分钟后再试' }
    }
    const code = String(input.code || '').trim()
    if (!isValidPairCode(code)) {
      return { ok: false, status: 400, error: '配对码需为 6 位数字' }
    }
    if (!input.guest_device_id || !input.eph_pub_b) {
      return { ok: false, status: 400, error: '配对请求缺少必要密钥参数' }
    }

    const now = Date.now()
    const row = this.getRow(code)
    if (!row || row.expires_at <= now || row.status === 'expired') {
      if (row) {
        this.ctx.storage.sql.exec('DELETE FROM pairings WHERE code = ?', code)
      }
      return { ok: false, status: 404, error: '配对码不存在或已过期' }
    }
    if (row.fail_count >= MAX_FAILS_PER_CODE) {
      this.ctx.storage.sql.exec('DELETE FROM pairings WHERE code = ?', code)
      return { ok: false, status: 410, error: '配对码已失效，请重新生成' }
    }
    if (row.status !== 'waiting') {
      const nextFails = row.fail_count + 1
      if (nextFails >= MAX_FAILS_PER_CODE) {
        this.ctx.storage.sql.exec('DELETE FROM pairings WHERE code = ?', code)
        return { ok: false, status: 410, error: '配对码已失效，请重新生成' }
      }
      this.ctx.storage.sql.exec('UPDATE pairings SET fail_count = ? WHERE code = ?', nextFails, code)
      return { ok: false, status: 409, error: '该配对码正在等待其他设备确认' }
    }

    const guestSecret = randomToken(24)
    const guestName = sanitizeDeviceName(input.guest_device_name, '新设备')
    const guestPlatform = sanitizePlatform(input.guest_platform)

    this.ctx.storage.sql.exec(
      `UPDATE pairings SET
        guest_device_id = ?,
        guest_device_name = ?,
        guest_platform = ?,
        guest_eph_pub = ?,
        guest_secret = ?,
        status = 'claimed'
      WHERE code = ?`,
      input.guest_device_id,
      guestName,
      guestPlatform,
      input.eph_pub_b,
      guestSecret,
      code,
    )

    this.notifySockets(code, 'host', {
      type: 'pairing_update',
      status: 'claimed',
      guest_device_id: input.guest_device_id,
      guest_device_name: guestName,
      guest_platform: guestPlatform,
      eph_pub_b: input.eph_pub_b,
      expires_at: row.expires_at,
    })

    return {
      ok: true,
      code,
      eph_pub_a: row.host_eph_pub,
      host_device_name: row.host_device_name,
      host_platform: row.host_platform,
      guest_secret: guestSecret,
      expires_at: row.expires_at,
    }
  }

  async getStatus(
    codeRaw: string,
    role: 'host' | 'guest',
    secret: string,
  ): Promise<PairingStatusResult | RpcError> {
    const code = String(codeRaw || '').trim()
    if (!isValidPairCode(code)) {
      return { ok: false, status: 400, error: '配对码需为 6 位数字' }
    }
    const row = this.getRow(code)
    if (!row || row.expires_at <= Date.now()) {
      if (row) {
        this.ctx.storage.sql.exec('DELETE FROM pairings WHERE code = ?', code)
      }
      return { status: 'expired' }
    }

    if (role === 'host') {
      if (!secret || !timingSafeEqualStr(secret, row.host_secret)) {
        return { ok: false, status: 403, error: '无权查看该配对会话' }
      }
      return {
        status: row.status,
        expires_at: row.expires_at,
        guest_device_id: row.guest_device_id ?? undefined,
        guest_device_name: row.guest_device_name ?? undefined,
        guest_platform: row.guest_platform ?? undefined,
        eph_pub_b: row.guest_eph_pub ?? undefined,
      }
    }

    if (!row.guest_secret || !secret || !timingSafeEqualStr(secret, row.guest_secret)) {
      return { ok: false, status: 403, error: '无权查看该配对会话' }
    }

    if (row.status === 'approved') {
      const payload: PairingStatusResult = {
        status: 'approved',
        expires_at: row.expires_at,
        vault_id: row.vault_id,
        host_device_name: row.host_device_name,
        host_platform: row.host_platform,
        eph_pub_a: row.host_eph_pub,
        sealed_payload: row.sealed_payload ?? undefined,
        guest_token: row.guest_token ?? undefined,
      }
      // 用完即焚：guest 首次拿到密文后立即删除记录
      this.ctx.storage.sql.exec('DELETE FROM pairings WHERE code = ?', code)
      await this.scheduleNextAlarm()
      return payload
    }

    if (row.status === 'rejected') {
      this.ctx.storage.sql.exec('DELETE FROM pairings WHERE code = ?', code)
      await this.scheduleNextAlarm()
      return { status: 'rejected' }
    }

    return {
      status: row.status,
      expires_at: row.expires_at,
      host_device_name: row.host_device_name,
      host_platform: row.host_platform,
      eph_pub_a: row.host_eph_pub,
    }
  }

  async approvePairing(input: ApprovePairingInput): Promise<{ ok: true } | RpcError> {
    const code = String(input.code || '').trim()
    if (!isValidPairCode(code)) {
      return { ok: false, status: 400, error: '配对码需为 6 位数字' }
    }
    const row = this.getRow(code)
    if (!row || row.expires_at <= Date.now()) {
      return { ok: false, status: 404, error: '配对码不存在或已过期' }
    }
    if (!input.host_secret || !timingSafeEqualStr(input.host_secret, row.host_secret)) {
      return { ok: false, status: 403, error: '配对授权凭证无效' }
    }
    if (row.status !== 'claimed') {
      return { ok: false, status: 409, error: '当前配对状态不允许授权' }
    }
    if (!input.sealed_payload || !input.guest_token) {
      return { ok: false, status: 400, error: '缺少加密密钥载荷或设备凭证' }
    }

    const soonExpire = Math.min(row.expires_at, Date.now() + CLAIMED_CLEANUP_MS)
    this.ctx.storage.sql.exec(
      `UPDATE pairings SET
        sealed_payload = ?,
        guest_token = ?,
        status = 'approved',
        expires_at = ?
      WHERE code = ?`,
      input.sealed_payload,
      input.guest_token,
      soonExpire,
      code,
    )

    this.notifySockets(code, 'guest', {
      type: 'pairing_update',
      status: 'approved',
    })
    await this.scheduleNextAlarm()
    return { ok: true }
  }

  async rejectPairing(codeRaw: string, hostSecret: string): Promise<{ ok: true } | RpcError> {
    const code = String(codeRaw || '').trim()
    const row = this.getRow(code)
    if (!row) {
      return { ok: true }
    }
    if (!hostSecret || !timingSafeEqualStr(hostSecret, row.host_secret)) {
      return { ok: false, status: 403, error: '配对授权凭证无效' }
    }

    this.ctx.storage.sql.exec('UPDATE pairings SET status = ? WHERE code = ?', 'rejected', code)
    this.notifySockets(code, 'guest', {
      type: 'pairing_update',
      status: 'rejected',
    })
    await this.scheduleNextAlarm()
    return { ok: true }
  }

  async getClaimedMeta(
    codeRaw: string,
    hostSecret: string,
  ): Promise<
    | {
        ok: true
        vault_id: string
        guest_device_id: string
        guest_device_name: string
        guest_platform: string
      }
    | RpcError
  > {
    const code = String(codeRaw || '').trim()
    const row = this.getRow(code)
    if (!row || row.expires_at <= Date.now()) {
      return { ok: false, status: 404, error: '配对码不存在或已过期' }
    }
    if (!hostSecret || !timingSafeEqualStr(hostSecret, row.host_secret)) {
      return { ok: false, status: 403, error: '配对授权凭证无效' }
    }
    if (row.status !== 'claimed' || !row.guest_device_id) {
      return { ok: false, status: 409, error: '尚无待确认的配对设备' }
    }
    return {
      ok: true,
      vault_id: row.vault_id,
      guest_device_id: row.guest_device_id,
      guest_device_name: row.guest_device_name || '新设备',
      guest_platform: row.guest_platform || 'web',
    }
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url)
    if (request.headers.get('Upgrade') !== 'websocket') {
      return new Response('Expected WebSocket', { status: 426 })
    }
    const code = url.searchParams.get('code') || ''
    const role = url.searchParams.get('role') === 'guest' ? 'guest' : 'host'
    const secret = url.searchParams.get('secret') || ''

    const row = this.getRow(code)
    if (!row || row.expires_at <= Date.now()) {
      return new Response('Pairing expired', { status: 404 })
    }
    const expected = role === 'host' ? row.host_secret : row.guest_secret || ''
    if (!expected || !secret || !timingSafeEqualStr(secret, expected)) {
      return new Response('Forbidden', { status: 403 })
    }

    const pair = new WebSocketPair()
    const client = pair[0]
    const server = pair[1]
    this.ctx.acceptWebSocket(server, [`${code}:${role}`])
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

  async alarm(): Promise<void> {
    const now = Date.now()
    this.ctx.storage.sql.exec('DELETE FROM pairings WHERE expires_at <= ?', now)
    this.ctx.storage.sql.exec(
      'DELETE FROM rate_limits WHERE window_start <= ?',
      now - RATE_WINDOW_MS * 2,
    )
    await this.scheduleNextAlarm()
  }
}
