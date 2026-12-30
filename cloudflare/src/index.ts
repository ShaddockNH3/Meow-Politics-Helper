import {
  corsHeaders,
  errorResponse,
  extractBearerToken,
  isValidUuid,
  jsonResponse,
} from './crypto'
import { PairingHub } from './pairing-hub'
import { ShareHub, type CreateShareInput } from './share-hub'
import { SyncVault, type IncomingOp } from './sync-vault'

export { PairingHub, SyncVault, ShareHub }

const PAIRING_HUB_NAME = 'global-pairing-hub'
const SHARE_HUB_NAME = 'global-share-hub'

async function readJsonBody<T>(request: Request): Promise<T | null> {
  try {
    return (await request.json()) as T
  } catch {
    return null
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url)
    const origin = request.headers.get('Origin')

    if (!url.pathname.startsWith('/api/')) {
      return env.ASSETS.fetch(request)
    }

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(origin) })
    }

    try {
      const path = url.pathname

      // 健康检查（供前端/Go 测试连接延迟）
      if (path === '/api/sync/health' && request.method === 'GET') {
        return jsonResponse(
          { ok: true, service: 'meow-sync', ts: Date.now() },
          200,
          origin,
        )
      }

      // 创建同步空间
      if (path === '/api/sync/vault/create' && request.method === 'POST') {
        const body = await readJsonBody<{
          vault_id: string
          auth_proof: string
          device_id: string
          device_name: string
          platform: string
        }>(request)
        if (!body || !isValidUuid(body.vault_id)) {
          return errorResponse('无效的 vault_id', 400, origin)
        }
        const vault = env.SYNC_VAULT.getByName(body.vault_id)
        const res = await vault.createVault(body)
        if (!res.ok) return errorResponse(res.error, res.status, origin)
        return jsonResponse(res, 200, origin)
      }

      // 恢复码恢复设备
      if (path === '/api/sync/vault/recover' && request.method === 'POST') {
        const body = await readJsonBody<{
          vault_id: string
          auth_proof: string
          device_id: string
          device_name: string
          platform: string
        }>(request)
        if (!body || !isValidUuid(body.vault_id)) {
          return errorResponse('无效的 vault_id', 400, origin)
        }
        const vault = env.SYNC_VAULT.getByName(body.vault_id)
        const res = await vault.recoverDevice(body)
        if (!res.ok) return errorResponse(res.error, res.status, origin)
        return jsonResponse(res, 200, origin)
      }

      // 配对：生成 6 位码
      if (path === '/api/sync/pair/create' && request.method === 'POST') {
        const body = await readJsonBody<{
          vault_id: string
          host_device_id: string
          host_device_name: string
          host_platform: string
          eph_pub_a: string
        }>(request)
        if (!body || !isValidUuid(body.vault_id)) {
          return errorResponse('无效的配对请求', 400, origin)
        }
        const hostToken = extractBearerToken(request)
        if (!hostToken) {
          return errorResponse('缺少设备凭证', 401, origin)
        }
        const vault = env.SYNC_VAULT.getByName(body.vault_id)
        const devCheck = await vault.listDevices(hostToken)
        if (!devCheck.ok) return errorResponse(devCheck.error, devCheck.status, origin)

        const hub = env.PAIRING_HUB.getByName(PAIRING_HUB_NAME)
        const res = await hub.createPairing(body)
        if ('ok' in res && !res.ok) return errorResponse(res.error, res.status, origin)
        return jsonResponse(res, 200, origin)
      }

      // 配对：输入 6 位码认领
      if (path === '/api/sync/pair/claim' && request.method === 'POST') {
        const body = await readJsonBody<{
          code: string
          guest_device_id: string
          guest_device_name: string
          guest_platform: string
          eph_pub_b: string
        }>(request)
        if (!body) return errorResponse('无效的请求体', 400, origin)
        const ip = request.headers.get('CF-Connecting-IP') || 'local'
        const hub = env.PAIRING_HUB.getByName(PAIRING_HUB_NAME)
        const res = await hub.claimPairing({ ...body, ip })
        if (!res.ok) return errorResponse(res.error, res.status, origin)
        return jsonResponse(res, 200, origin)
      }

      // 配对：轮询状态
      if (path === '/api/sync/pair/status' && request.method === 'GET') {
        const code = url.searchParams.get('code') || ''
        const role = url.searchParams.get('role') === 'guest' ? 'guest' : 'host'
        const secret = url.searchParams.get('secret') || ''
        const hub = env.PAIRING_HUB.getByName(PAIRING_HUB_NAME)
        const res = await hub.getStatus(code, role, secret)
        if ('ok' in res && !res.ok) return errorResponse(res.error, res.status, origin)
        return jsonResponse(res, 200, origin)
      }

      // 配对：Host 批准并下发新设备 Token 与密封 vault_key
      if (path === '/api/sync/pair/approve' && request.method === 'POST') {
        const body = await readJsonBody<{
          code: string
          host_secret: string
          sealed_payload: string
        }>(request)
        const hostToken = extractBearerToken(request)
        if (!hostToken) return errorResponse('缺少设备凭证', 401, origin)
        if (!body || !body.code || !body.host_secret || !body.sealed_payload) {
          return errorResponse('批准参数不完整', 400, origin)
        }
        const hub = env.PAIRING_HUB.getByName(PAIRING_HUB_NAME)
        const metaRes = await hub.getClaimedMeta(body.code, body.host_secret)
        if (!metaRes.ok) return errorResponse(metaRes.error, metaRes.status, origin)

        const vault = env.SYNC_VAULT.getByName(metaRes.vault_id)
        const issued = await vault.issueDeviceForPairing({
          host_token: hostToken,
          guest_device_id: metaRes.guest_device_id,
          guest_device_name: metaRes.guest_device_name,
          guest_platform: metaRes.guest_platform,
        })
        if (!issued.ok) return errorResponse(issued.error, issued.status, origin)

        const approved = await hub.approvePairing({
          code: body.code,
          host_secret: body.host_secret,
          sealed_payload: body.sealed_payload,
          guest_token: issued.device_token,
        })
        if (!approved.ok) return errorResponse(approved.error, approved.status, origin)
        return jsonResponse({ ok: true }, 200, origin)
      }

      // 配对：Host 拒绝
      if (path === '/api/sync/pair/reject' && request.method === 'POST') {
        const body = await readJsonBody<{ code: string; host_secret: string }>(request)
        if (!body || !body.code || !body.host_secret) {
          return errorResponse('参数不完整', 400, origin)
        }
        const hub = env.PAIRING_HUB.getByName(PAIRING_HUB_NAME)
        const res = await hub.rejectPairing(body.code, body.host_secret)
        if (!res.ok) return errorResponse(res.error, res.status, origin)
        return jsonResponse(res, 200, origin)
      }

      // 配对 WebSocket 监听
      if (path === '/api/sync/pair/ws' && request.method === 'GET') {
        const hub = env.PAIRING_HUB.getByName(PAIRING_HUB_NAME)
        return hub.fetch(request)
      }

      // 推送加密 Op
      if (path === '/api/sync/push' && request.method === 'POST') {
        const token = extractBearerToken(request)
        const body = await readJsonBody<{ vault_id: string; ops: IncomingOp[] }>(request)
        if (!body || !isValidUuid(body.vault_id)) {
          return errorResponse('无效的同步空间 ID', 400, origin)
        }
        const vault = env.SYNC_VAULT.getByName(body.vault_id)
        const res = await vault.pushOps({ token, ops: body.ops })
        if (!res.ok) return errorResponse(res.error, res.status, origin)
        return jsonResponse(res, 200, origin)
      }

      // 拉取增量 Op（或冷启动快照 + 增量）
      if (path === '/api/sync/pull' && request.method === 'GET') {
        const token = extractBearerToken(request)
        const vaultId = url.searchParams.get('vault_id') || ''
        if (!isValidUuid(vaultId)) {
          return errorResponse('无效的同步空间 ID', 400, origin)
        }
        const since = Number(url.searchParams.get('since') || '0')
        const limit = Number(url.searchParams.get('limit') || '200')
        const vault = env.SYNC_VAULT.getByName(vaultId)
        const res = await vault.pullOps({ token, since, limit })
        if (!res.ok) return errorResponse(res.error, res.status, origin)
        return jsonResponse(res, 200, origin)
      }

      // 上传最新加密快照
      if (path === '/api/sync/snapshot' && request.method === 'POST') {
        const token = extractBearerToken(request)
        const body = await readJsonBody<{
          vault_id: string
          base_seq: number
          ciphertext: string
        }>(request)
        if (!body || !isValidUuid(body.vault_id)) {
          return errorResponse('无效的同步空间 ID', 400, origin)
        }
        const vault = env.SYNC_VAULT.getByName(body.vault_id)
        const res = await vault.saveSnapshot({
          token,
          base_seq: body.base_seq,
          ciphertext: body.ciphertext,
        })
        if (!res.ok) return errorResponse(res.error, res.status, origin)
        return jsonResponse(res, 200, origin)
      }

      // 设备列表
      if (path === '/api/sync/devices' && request.method === 'GET') {
        const token = extractBearerToken(request)
        const vaultId = url.searchParams.get('vault_id') || ''
        if (!isValidUuid(vaultId)) {
          return errorResponse('无效的同步空间 ID', 400, origin)
        }
        const vault = env.SYNC_VAULT.getByName(vaultId)
        const res = await vault.listDevices(token)
        if (!res.ok) return errorResponse(res.error, res.status, origin)
        return jsonResponse(res, 200, origin)
      }

      // 重命名设备
      if (path === '/api/sync/devices/rename' && request.method === 'POST') {
        const token = extractBearerToken(request)
        const body = await readJsonBody<{
          vault_id: string
          target_device_id: string
          name: string
        }>(request)
        if (!body || !isValidUuid(body.vault_id)) {
          return errorResponse('无效的同步空间 ID', 400, origin)
        }
        const vault = env.SYNC_VAULT.getByName(body.vault_id)
        const res = await vault.renameDevice({
          token,
          target_device_id: body.target_device_id,
          name: body.name,
        })
        if (!res.ok) return errorResponse(res.error, res.status, origin)
        return jsonResponse(res, 200, origin)
      }

      // 移除设备
      if (path === '/api/sync/devices/revoke' && request.method === 'POST') {
        const token = extractBearerToken(request)
        const body = await readJsonBody<{
          vault_id: string
          target_device_id: string
        }>(request)
        if (!body || !isValidUuid(body.vault_id)) {
          return errorResponse('无效的同步空间 ID', 400, origin)
        }
        const vault = env.SYNC_VAULT.getByName(body.vault_id)
        const res = await vault.revokeDevice({
          token,
          target_device_id: body.target_device_id,
        })
        if (!res.ok) return errorResponse(res.error, res.status, origin)
        return jsonResponse(res, 200, origin)
      }

      // 实时同步 WebSocket
      if (path === '/api/sync/ws' && request.method === 'GET') {
        const vaultId = url.searchParams.get('vault_id') || ''
        if (!isValidUuid(vaultId)) {
          return errorResponse('无效的同步空间 ID', 400, origin)
        }
        const vault = env.SYNC_VAULT.getByName(vaultId)
        return vault.fetch(request)
      }

      // 自定义题库 8 位只读分享码：创建
      if (path === '/api/share/create' && request.method === 'POST') {
        const body = await readJsonBody<CreateShareInput>(request)
        if (!body) return errorResponse('无效的分享请求', 400, origin)
        const hub = env.SHARE_HUB.getByName(SHARE_HUB_NAME)
        const res = await hub.createShare(body)
        if (!res.ok) return errorResponse(res.error, res.status, origin)
        return jsonResponse(res, 200, origin)
      }

      // 自定义题库 8 位只读分享码：查询
      if (path.startsWith('/api/share/') && request.method === 'GET') {
        const code = decodeURIComponent(path.slice('/api/share/'.length))
        const hub = env.SHARE_HUB.getByName(SHARE_HUB_NAME)
        const res = await hub.getShare(code)
        if (!res.ok) return errorResponse(res.error, res.status, origin)
        return jsonResponse(res, 200, origin)
      }

      return errorResponse('接口不存在', 404, origin)
    } catch (err) {
      const msg = err instanceof Error ? err.message : '边缘服务内部错误'
      console.error(JSON.stringify({ event: 'worker_error', path: url.pathname, error: msg }))
      return errorResponse('同步服务暂时不可用', 500, origin)
    }
  },
}
