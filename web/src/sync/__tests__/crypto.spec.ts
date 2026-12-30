import { describe, expect, it } from 'vitest'
import {
  aesGcmDecrypt,
  aesGcmEncrypt,
  base64UrlDecode,
  base64UrlEncode,
  computeAuthProof,
  computeSasCode,
  decodeRecoveryCode,
  derivePairKeyBytes,
  encodeRecoveryCode,
  generateEphemeralECDH,
  generateVaultId,
  generateVaultKey,
  sealPairPayload,
  unsealPairPayload,
} from '../crypto'

// 与 internal/biz/sync/crypto_test.go 共享的固定跨端互通测试向量
const FIXED_VAULT_ID = '550e8400-e29b-41d4-a716-446655440000'
const FIXED_KEY_B64 = 'AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8'
const FIXED_IV = new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11])
const FIXED_PLAIN = '{"hello":"meow-sync"}'
const FIXED_AAD = 'vault:550e8400-e29b-41d4-a716-446655440000'

describe('sync crypto interop', () => {
  it('produces deterministic auth proof and AES-256-GCM ciphertext matching Go vectors', async () => {
    const proof = await computeAuthProof(FIXED_VAULT_ID, FIXED_KEY_B64)
    expect(proof).toBe('h6D-ee2GB9Zma1BIIEemY8A-zQbkjWjoWRUjB4fvmGI')
    // 确认 base64url 无 padding
    expect(proof).not.toContain('=')

    const keyBytes = base64UrlDecode(FIXED_KEY_B64)
    const cipher = await aesGcmEncrypt(keyBytes, FIXED_PLAIN, FIXED_AAD, FIXED_IV)
    expect(cipher).toBe('AAECAwQFBgcICQoLPCC-fqmJrTm3Y_ru3p5VHvq45BaNIWL5H4kiQqhGHjG1xdwQPA')
    const plain = await aesGcmDecrypt(keyBytes, cipher, FIXED_AAD)
    expect(plain).toBe(FIXED_PLAIN)

    // 输出确定性向量供 Go 对照核验
    const recovery = await encodeRecoveryCode(FIXED_VAULT_ID, FIXED_KEY_B64)
    expect(recovery).toBe(
      'MEOW1-VQ6EAOKbQdSnFkRmVUQAAAABAgMEBQYHCAkKCwwNDg8QERITFBUWFxgZGhscHR4f0vs',
    )
    const decoded = await decodeRecoveryCode(recovery)
    expect(decoded.vaultId).toBe(FIXED_VAULT_ID)
    expect(decoded.vaultKey).toBe(FIXED_KEY_B64)

    // 篡改任一字符校验失败
    const tampered = `${recovery.slice(0, -1)}${recovery.endsWith('A') ? 'B' : 'A'}`
    await expect(decodeRecoveryCode(tampered)).rejects.toThrow()
  })

  it('completes P-256 ECDH + HKDF + SAS + sealed vault key handshake', async () => {
    const host = await generateEphemeralECDH()
    const guest = await generateEphemeralECDH()
    const pairCode = '482916'

    const sasHost = await computeSasCode(host.publicKeyB64, guest.publicKeyB64, pairCode)
    const sasGuest = await computeSasCode(host.publicKeyB64, guest.publicKeyB64, pairCode)
    expect(sasHost).toMatch(/^\d{4}$/)
    expect(sasHost).toBe(sasGuest)

    const hostPairKey = await derivePairKeyBytes(host.privateKey, guest.publicKeyB64, pairCode)
    const guestPairKey = await derivePairKeyBytes(guest.privateKey, host.publicKeyB64, pairCode)
    expect(base64UrlEncode(hostPairKey)).toBe(base64UrlEncode(guestPairKey))

    const vaultId = generateVaultId()
    const vaultKey = generateVaultKey()
    const sealed = await sealPairPayload(hostPairKey, pairCode, {
      vault_id: vaultId,
      vault_key: vaultKey,
    })
    const unsealed = await unsealPairPayload(guestPairKey, pairCode, sealed)
    expect(unsealed.vault_id).toBe(vaultId)
    expect(unsealed.vault_key).toBe(vaultKey)
  })
})
