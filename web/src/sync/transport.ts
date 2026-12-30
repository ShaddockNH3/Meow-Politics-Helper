import type {
  ConnectionTestResult,
  ShareBankCreated,
  ShareBankPreview,
  SyncDeviceInfo,
} from '@/types/sync'

export function normalizeServerUrl(url: string): string {
  return String(url || '')
    .trim()
    .replace(/\/+$/, '')
}

async function fetchJson<T>(
  baseUrl: string,
  path: string,
  opts: { method?: string; body?: unknown; token?: string; timeoutMs?: number } = {},
): Promise<T> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? 12000)
  try {
    const headers: Record<string, string> = {}
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json'
    if (opts.token) headers.Authorization = `Bearer ${opts.token}`
    const res = await fetch(`${normalizeServerUrl(baseUrl)}${path}`, {
      method: opts.method || 'GET',
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      signal: controller.signal,
    })
    const text = await res.text()
    let data: any = null
    if (text) {
      try {
        data = JSON.parse(text)
      } catch {
        data = { error: text }
      }
    }
    if (!res.ok) {
      const err = new Error(data?.error || data?.message || `请求失败（${res.status}）`)
      ;(err as any).status = res.status
      throw err
    }
    return data as T
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error('同步服务响应超时')
    }
    throw err
  } finally {
    clearTimeout(timer)
  }
}

export async function testSyncConnection(serverUrl: string): Promise<ConnectionTestResult> {
  const start = performance.now()
  try {
    const res = await fetchJson<{ ok: boolean }>(serverUrl, '/api/sync/health', {
      timeoutMs: 6000,
    })
    if (!res?.ok) return { ok: false, error: '服务返回异常状态' }
    return { ok: true, latencyMs: Math.max(1, Math.round(performance.now() - start)) }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : '连接失败' }
  }
}

export const syncTransport = {
  createVault: (
    serverUrl: string,
    body: {
      vault_id: string
      auth_proof: string
      device_id: string
      device_name: string
      platform: string
    },
  ) =>
    fetchJson<{
      ok: true
      vault_id: string
      device_id: string
      device_token: string
      latest_seq: number
    }>(serverUrl, '/api/sync/vault/create', { method: 'POST', body }),

  recoverVault: (
    serverUrl: string,
    body: {
      vault_id: string
      auth_proof: string
      device_id: string
      device_name: string
      platform: string
    },
  ) =>
    fetchJson<{
      ok: true
      vault_id: string
      device_id: string
      device_token: string
      latest_seq: number
    }>(serverUrl, '/api/sync/vault/recover', { method: 'POST', body }),

  pairCreate: (
    serverUrl: string,
    token: string,
    body: {
      vault_id: string
      host_device_id: string
      host_device_name: string
      host_platform: string
      eph_pub_a: string
    },
  ) =>
    fetchJson<{ code: string; host_secret: string; expires_at: number }>(
      serverUrl,
      '/api/sync/pair/create',
      { method: 'POST', token, body },
    ),

  pairClaim: (
    serverUrl: string,
    body: {
      code: string
      guest_device_id: string
      guest_device_name: string
      guest_platform: string
      eph_pub_b: string
    },
  ) =>
    fetchJson<{
      ok: true
      code: string
      eph_pub_a: string
      host_device_name: string
      host_platform: string
      guest_secret: string
      expires_at: number
    }>(serverUrl, '/api/sync/pair/claim', { method: 'POST', body }),

  pairStatus: (serverUrl: string, code: string, role: 'host' | 'guest', secret: string) =>
    fetchJson<{
      status: 'waiting' | 'claimed' | 'approved' | 'rejected' | 'expired'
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
    }>(
      serverUrl,
      `/api/sync/pair/status?code=${encodeURIComponent(code)}&role=${role}&secret=${encodeURIComponent(secret)}`,
    ),

  pairApprove: (
    serverUrl: string,
    token: string,
    body: { code: string; host_secret: string; sealed_payload: string },
  ) =>
    fetchJson<{ ok: true }>(serverUrl, '/api/sync/pair/approve', {
      method: 'POST',
      token,
      body,
    }),

  pairReject: (serverUrl: string, body: { code: string; host_secret: string }) =>
    fetchJson<{ ok: true }>(serverUrl, '/api/sync/pair/reject', { method: 'POST', body }),

  pushOps: (
    serverUrl: string,
    token: string,
    body: {
      vault_id: string
      ops: Array<{ op_id: string; device_id: string; ciphertext: string }>
    },
  ) =>
    fetchJson<{ ok: true; latest_seq: number; accepted: number; duplicates: number }>(
      serverUrl,
      '/api/sync/push',
      { method: 'POST', token, body },
    ),

  pullOps: (serverUrl: string, token: string, vaultId: string, since: number, limit = 200) =>
    fetchJson<{
      ok: true
      latest_seq: number
      snapshot: { base_seq: number; ciphertext: string; created_at: number } | null
      ops: Array<{
        seq: number
        op_id: string
        device_id: string
        ciphertext: string
        created_at: number
      }>
      has_more: boolean
    }>(
      serverUrl,
      `/api/sync/pull?vault_id=${encodeURIComponent(vaultId)}&since=${since}&limit=${limit}`,
      { token },
    ),

  saveSnapshot: (
    serverUrl: string,
    token: string,
    body: { vault_id: string; base_seq: number; ciphertext: string },
  ) =>
    fetchJson<{ ok: true; base_seq: number }>(serverUrl, '/api/sync/snapshot', {
      method: 'POST',
      token,
      body,
    }),

  listDevices: (serverUrl: string, token: string, vaultId: string) =>
    fetchJson<{ ok: true; devices: SyncDeviceInfo[]; latest_seq: number }>(
      serverUrl,
      `/api/sync/devices?vault_id=${encodeURIComponent(vaultId)}`,
      { token },
    ),

  renameDevice: (
    serverUrl: string,
    token: string,
    body: { vault_id: string; target_device_id: string; name: string },
  ) =>
    fetchJson<{ ok: true }>(serverUrl, '/api/sync/devices/rename', {
      method: 'POST',
      token,
      body,
    }),

  revokeDevice: (
    serverUrl: string,
    token: string,
    body: { vault_id: string; target_device_id: string },
  ) =>
    fetchJson<{ ok: true }>(serverUrl, '/api/sync/devices/revoke', {
      method: 'POST',
      token,
      body,
    }),

  createShare: (
    serverUrl: string,
    body: {
      meta: { course_name: string; chapter_names?: Record<string, string> }
      chapters: Record<string, unknown[]>
      ttl_hours?: number
    },
  ) =>
    fetchJson<ShareBankCreated>(serverUrl, '/api/share/create', {
      method: 'POST',
      body,
    }),

  getShare: (serverUrl: string, code: string) =>
    fetchJson<ShareBankPreview>(serverUrl, `/api/share/${encodeURIComponent(code)}`),
}

export function buildWsUrl(serverUrl: string, pathAndQuery: string): string {
  const base = normalizeServerUrl(serverUrl) || window.location.origin
  const url = new URL(pathAndQuery, base)
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
  return url.toString()
}
