import { env, SELF } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'

async function reqJson<T>(
  path: string,
  opts: { method?: string; body?: unknown; token?: string; ip?: string } = {},
): Promise<{ status: number; data: T }> {
  const headers: Record<string, string> = {}
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json'
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`
  if (opts.ip) headers['CF-Connecting-IP'] = opts.ip
  const res = await SELF.fetch(`http://example.com${path}`, {
    method: opts.method || 'GET',
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  })
  const data = (await res.json()) as T
  return { status: res.status, data }
}

describe('Cloudflare Sync Hub', () => {
  it('health endpoint responds ok', async () => {
    const res = await reqJson<{ ok: boolean; service: string }>('/api/sync/health')
    expect(res.status).toBe(200)
    expect(res.data.ok).toBe(true)
    expect(res.data.service).toBe('meow-sync')
  })

  it('vault create, idempotent push/pull, snapshot, device rename & revoke', async () => {
    const vaultId = crypto.randomUUID()
    const created = await reqJson<{
      ok: boolean
      vault_id: string
      device_id: string
      device_token: string
      latest_seq: number
    }>('/api/sync/vault/create', {
      method: 'POST',
      body: {
        vault_id: vaultId,
        auth_proof: 'proof-abc-123',
        device_id: 'dev-a',
        device_name: 'MacBook Pro',
        platform: 'local',
      },
    })
    expect(created.status).toBe(200)
    expect(created.data.device_token).toBeTruthy()
    const tokenA = created.data.device_token

    // 重复创建必须返回 409
    const dupCreate = await reqJson('/api/sync/vault/create', {
      method: 'POST',
      body: {
        vault_id: vaultId,
        auth_proof: 'other',
        device_id: 'dev-x',
        device_name: 'X',
        platform: 'web',
      },
    })
    expect(dupCreate.status).toBe(409)

    // 恢复码校验：错误 proof 403，正确 proof 签发新设备 token
    const badRecover = await reqJson('/api/sync/vault/recover', {
      method: 'POST',
      body: {
        vault_id: vaultId,
        auth_proof: 'wrong-proof',
        device_id: 'dev-r',
        device_name: 'Recovered',
        platform: 'web',
      },
    })
    expect(badRecover.status).toBe(403)

    const goodRecover = await reqJson<{ device_token: string }>('/api/sync/vault/recover', {
      method: 'POST',
      body: {
        vault_id: vaultId,
        auth_proof: 'proof-abc-123',
        device_id: 'dev-r',
        device_name: 'Recovered Browser',
        platform: 'web',
      },
    })
    expect(goodRecover.status).toBe(200)
    const tokenR = goodRecover.data.device_token

    // 幂等 pushOps
    const push1 = await reqJson<{ latest_seq: number; accepted: number; duplicates: number }>(
      '/api/sync/push',
      {
        method: 'POST',
        token: tokenA,
        body: {
          vault_id: vaultId,
          ops: [
            { op_id: 'op-1', device_id: 'dev-a', ciphertext: 'cipher-1' },
            { op_id: 'op-2', device_id: 'dev-a', ciphertext: 'cipher-2' },
          ],
        },
      },
    )
    expect(push1.status).toBe(200)
    expect(push1.data.accepted).toBe(2)
    expect(push1.data.duplicates).toBe(0)
    expect(push1.data.latest_seq).toBe(2)

    const pushDup = await reqJson<{ latest_seq: number; accepted: number; duplicates: number }>(
      '/api/sync/push',
      {
        method: 'POST',
        token: tokenA,
        body: {
          vault_id: vaultId,
          ops: [{ op_id: 'op-1', device_id: 'dev-a', ciphertext: 'cipher-1' }],
        },
      },
    )
    expect(pushDup.data.accepted).toBe(0)
    expect(pushDup.data.duplicates).toBe(1)

    // 保存快照后，since=0 应返回 snapshot 且只返回 base_seq 之后的增量 ops
    const snapRes = await reqJson<{ ok: boolean; base_seq: number }>('/api/sync/snapshot', {
      method: 'POST',
      token: tokenA,
      body: { vault_id: vaultId, base_seq: 1, ciphertext: 'snap-1' },
    })
    expect(snapRes.status).toBe(200)

    const pull = await reqJson<{
      latest_seq: number
      snapshot: { base_seq: number; ciphertext: string } | null
      ops: Array<{ seq: number; op_id: string; ciphertext: string }>
    }>(`/api/sync/pull?vault_id=${vaultId}&since=0`, { token: tokenR })
    expect(pull.status).toBe(200)
    expect(pull.data.snapshot?.ciphertext).toBe('snap-1')
    expect(pull.data.ops.length).toBe(1)
    expect(pull.data.ops[0].op_id).toBe('op-2')

    // 重命名设备与吊销设备
    const renameRes = await reqJson('/api/sync/devices/rename', {
      method: 'POST',
      token: tokenA,
      body: { vault_id: vaultId, target_device_id: 'dev-r', name: 'iPhone Safari' },
    })
    expect(renameRes.status).toBe(200)

    const devList = await reqJson<{
      devices: Array<{ device_id: string; name: string; is_current: boolean }>
    }>(`/api/sync/devices?vault_id=${vaultId}`, { token: tokenA })
    expect(devList.data.devices.find((d) => d.device_id === 'dev-r')?.name).toBe('iPhone Safari')

    const revokeRes = await reqJson('/api/sync/devices/revoke', {
      method: 'POST',
      token: tokenA,
      body: { vault_id: vaultId, target_device_id: 'dev-r' },
    })
    expect(revokeRes.status).toBe(200)

    // 被吊销设备立即 401
    const afterRevoke = await reqJson(`/api/sync/pull?vault_id=${vaultId}&since=0`, {
      token: tokenR,
    })
    expect(afterRevoke.status).toBe(401)
  })

  it('pairing flow completes end-to-end and burns code after consumption', async () => {
    const vaultId = crypto.randomUUID()
    const created = await reqJson<{ device_token: string }>('/api/sync/vault/create', {
      method: 'POST',
      body: {
        vault_id: vaultId,
        auth_proof: 'pair-proof',
        device_id: 'host-1',
        device_name: 'Host Mac',
        platform: 'local',
      },
    })
    const hostToken = created.data.device_token

    const pairCreate = await reqJson<{ code: string; host_secret: string; expires_at: number }>(
      '/api/sync/pair/create',
      {
        method: 'POST',
        token: hostToken,
        body: {
          vault_id: vaultId,
          host_device_id: 'host-1',
          host_device_name: 'Host Mac',
          host_platform: 'local',
          eph_pub_a: 'pub-a-raw',
        },
      },
    )
    expect(pairCreate.status).toBe(200)
    expect(pairCreate.data.code).toMatch(/^\d{6}$/)
    const { code, host_secret } = pairCreate.data

    const claimed = await reqJson<{
      ok: boolean
      eph_pub_a: string
      guest_secret: string
    }>('/api/sync/pair/claim', {
      method: 'POST',
      ip: '10.0.0.1',
      body: {
        code,
        guest_device_id: 'guest-1',
        guest_device_name: 'iPhone',
        guest_platform: 'mobile',
        eph_pub_b: 'pub-b-raw',
      },
    })
    expect(claimed.status).toBe(200)
    expect(claimed.data.eph_pub_a).toBe('pub-a-raw')

    // Host 查询状态可见 claimed 与 eph_pub_b
    const hostStatus = await reqJson<{ status: string; eph_pub_b: string }>(
      `/api/sync/pair/status?code=${code}&role=host&secret=${encodeURIComponent(host_secret)}`,
    )
    expect(hostStatus.data.status).toBe('claimed')
    expect(hostStatus.data.eph_pub_b).toBe('pub-b-raw')

    // Host 批准
    const approved = await reqJson<{ ok: boolean }>('/api/sync/pair/approve', {
      method: 'POST',
      token: hostToken,
      body: {
        code,
        host_secret,
        sealed_payload: 'sealed-vault-key',
      },
    })
    expect(approved.status).toBe(200)

    // Guest 首次拉取获得密钥和独立 device_token
    const guestStatus1 = await reqJson<{
      status: string
      vault_id: string
      sealed_payload: string
      guest_token: string
    }>(
      `/api/sync/pair/status?code=${code}&role=guest&secret=${encodeURIComponent(claimed.data.guest_secret)}`,
    )
    expect(guestStatus1.data.status).toBe('approved')
    expect(guestStatus1.data.vault_id).toBe(vaultId)
    expect(guestStatus1.data.sealed_payload).toBe('sealed-vault-key')
    expect(guestStatus1.data.guest_token).toBeTruthy()

    // 用完即焚：第二次拉取应 expired
    const guestStatus2 = await reqJson<{ status: string }>(
      `/api/sync/pair/status?code=${code}&role=guest&secret=${encodeURIComponent(claimed.data.guest_secret)}`,
    )
    expect(guestStatus2.data.status).toBe('expired')

    // Guest 新 token 可直接访问 SyncVault 设备列表
    const devList = await reqJson<{ devices: Array<{ device_id: string }> }>(
      `/api/sync/devices?vault_id=${vaultId}`,
      { token: guestStatus1.data.guest_token },
    )
    expect(devList.status).toBe(200)
    expect(devList.data.devices.length).toBe(2)
  })

  it('pairing rejects after rate limit exceeded', async () => {
    for (let i = 0; i < 10; i++) {
      const r = await reqJson('/api/sync/pair/claim', {
        method: 'POST',
        ip: '192.0.2.99',
        body: {
          code: '000000',
          guest_device_id: 'bot',
          guest_device_name: 'Bot',
          guest_platform: 'web',
          eph_pub_b: 'pub',
        },
      })
      expect(r.status).toBe(404)
    }
    const blocked = await reqJson('/api/sync/pair/claim', {
      method: 'POST',
      ip: '192.0.2.99',
      body: {
        code: '000000',
        guest_device_id: 'bot',
        guest_device_name: 'Bot',
        guest_platform: 'web',
        eph_pub_b: 'pub',
      },
    })
    expect(blocked.status).toBe(429)
  })

  it('share hub creates 8-char code and retrieves with hyphen normalization', async () => {
    const created = await reqJson<{
      ok: boolean
      code: string
      formatted_code: string
      question_count: number
      chapter_count: number
    }>('/api/share/create', {
      method: 'POST',
      body: {
        meta: {
          course_name: '马原期末精选',
          chapter_names: { '0': '绪论' },
        },
        chapters: {
          '0': [
            {
              question_number: '1',
              question_type: '单选题',
              question_text: '测试题干',
              options: { A: '甲', B: '乙' },
              correct_answer: 'A',
            },
          ],
        },
        ttl_hours: 24,
      },
    })
    expect(created.status).toBe(200)
    expect(created.data.code).toHaveLength(8)
    expect(created.data.formatted_code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/)

    const fetched = await reqJson<{
      ok: boolean
      meta: { course_name: string }
      downloads: number
    }>(`/api/share/${created.data.formatted_code.toLowerCase()}`)
    expect(fetched.status).toBe(200)
    expect(fetched.data.meta.course_name).toBe('马原期末精选')
    expect(fetched.data.downloads).toBe(1)

    // 直接通过 DO stub 验证实例独立状态存在
    const hub = env.SHARE_HUB.getByName('global-share-hub')
    const again = await hub.getShare(created.data.code)
    expect(again.ok).toBe(true)
    if ('downloads' in again) expect(again.downloads).toBe(2)
  })
})
