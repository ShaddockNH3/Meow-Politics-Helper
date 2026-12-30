// 跨端共享 E2EE 密码学实现（与 internal/biz/sync/crypto.go 严格字节级互通）
// 规范：P-256 ECDH + HKDF-SHA256 + AES-256-GCM + SAS 4位核验短码 + HMAC AuthProof + MEOW1 恢复码

const enc = new TextEncoder()
const dec = new TextDecoder()

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
}

export function base64UrlEncode(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i])
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function base64UrlDecode(str: string): Uint8Array {
  const clean = String(str || '')
    .trim()
    .replace(/-/g, '+')
    .replace(/_/g, '/')
  const padded = clean + '='.repeat((4 - (clean.length % 4)) % 4)
  const binary = atob(padded)
  const out = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i)
  }
  return out
}

export function randomBytes(len: number): Uint8Array {
  const out = new Uint8Array(len)
  crypto.getRandomValues(out)
  return out
}

export function generateVaultId(): string {
  return crypto.randomUUID()
}

export function generateVaultKey(): string {
  return base64UrlEncode(randomBytes(32))
}

export function generateOpId(): string {
  const ts = Date.now().toString(36).padStart(9, '0')
  const rand = base64UrlEncode(randomBytes(9))
  return `${ts}-${rand}`
}

export function uuidToBytes(uuid: string): Uint8Array {
  const hex = uuid.replace(/-/g, '').toLowerCase()
  if (!/^[0-9a-f]{32}$/.test(hex)) {
    throw new Error('无效的同步空间 ID')
  }
  const out = new Uint8Array(16)
  for (let i = 0; i < 16; i++) {
    out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16)
  }
  return out
}

export function bytesToUuid(bytes: Uint8Array): string {
  if (bytes.length !== 16) throw new Error('无效的 UUID 字节长度')
  let hex = ''
  for (let i = 0; i < 16; i++) {
    hex += bytes[i].toString(16).padStart(2, '0')
  }
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

export interface EphemeralKeyPair {
  privateKey: CryptoKey
  publicKeyRaw: Uint8Array
  publicKeyB64: string
}

export async function generateEphemeralECDH(): Promise<EphemeralKeyPair> {
  const pair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, [
    'deriveBits',
  ])
  const raw = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey))
  return {
    privateKey: pair.privateKey,
    publicKeyRaw: raw,
    publicKeyB64: base64UrlEncode(raw),
  }
}

export async function derivePairKeyBytes(
  myPrivateKey: CryptoKey,
  peerPublicKeyB64: string,
  pairCode: string,
): Promise<Uint8Array> {
  const peerRaw = base64UrlDecode(peerPublicKeyB64)
  const peerPub = await crypto.subtle.importKey(
    'raw',
    toArrayBuffer(peerRaw),
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    [],
  )
  const sharedBits = await crypto.subtle.deriveBits(
    { name: 'ECDH', public: peerPub },
    myPrivateKey,
    256,
  )
  const hkdfKey = await crypto.subtle.importKey('raw', sharedBits, 'HKDF', false, ['deriveBits'])
  const derived = await crypto.subtle.deriveBits(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: toArrayBuffer(enc.encode(`meow-pair:${pairCode}`)),
      info: toArrayBuffer(enc.encode('meow-pair-v1')),
    },
    hkdfKey,
    256,
  )
  return new Uint8Array(derived)
}

export async function computeSasCode(
  ephPubAB64: string,
  ephPubBB64: string,
  pairCode: string,
): Promise<string> {
  const pubA = base64UrlDecode(ephPubAB64)
  const pubB = base64UrlDecode(ephPubBB64)
  const codeBytes = enc.encode(pairCode)
  const buf = new Uint8Array(pubA.length + pubB.length + codeBytes.length)
  buf.set(pubA, 0)
  buf.set(pubB, pubA.length)
  buf.set(codeBytes, pubA.length + pubB.length)
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', toArrayBuffer(buf)))
  const value = ((digest[0] << 8) | digest[1]) % 10000
  return String(value).padStart(4, '0')
}

export async function aesGcmEncrypt(
  keyBytes: Uint8Array,
  plaintext: string,
  aad: string,
  fixedIv?: Uint8Array,
): Promise<string> {
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    toArrayBuffer(keyBytes),
    { name: 'AES-GCM' },
    false,
    ['encrypt'],
  )
  const iv = fixedIv ? fixedIv : randomBytes(12)
  const cipherBuf = await crypto.subtle.encrypt(
    {
      name: 'AES-GCM',
      iv: toArrayBuffer(iv),
      additionalData: toArrayBuffer(enc.encode(aad)),
      tagLength: 128,
    },
    cryptoKey,
    toArrayBuffer(enc.encode(plaintext)),
  )
  const cipher = new Uint8Array(cipherBuf)
  const packed = new Uint8Array(iv.length + cipher.length)
  packed.set(iv, 0)
  packed.set(cipher, iv.length)
  return base64UrlEncode(packed)
}

export async function aesGcmDecrypt(
  keyBytes: Uint8Array,
  packedB64: string,
  aad: string,
): Promise<string> {
  const packed = base64UrlDecode(packedB64)
  if (packed.length < 12 + 16) {
    throw new Error('密文数据损坏或长度不足')
  }
  const iv = packed.slice(0, 12)
  const ciphertext = packed.slice(12)
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    toArrayBuffer(keyBytes),
    { name: 'AES-GCM' },
    false,
    ['decrypt'],
  )
  const plainBuf = await crypto.subtle.decrypt(
    {
      name: 'AES-GCM',
      iv: toArrayBuffer(iv),
      additionalData: toArrayBuffer(enc.encode(aad)),
      tagLength: 128,
    },
    cryptoKey,
    toArrayBuffer(ciphertext),
  )
  return dec.decode(plainBuf)
}

export async function computeAuthProof(vaultId: string, vaultKeyB64: string): Promise<string> {
  const keyBytes = base64UrlDecode(vaultKeyB64)
  const hmacKey = await crypto.subtle.importKey(
    'raw',
    toArrayBuffer(keyBytes),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const sig = await crypto.subtle.sign(
    'HMAC',
    hmacKey,
    toArrayBuffer(enc.encode(`meow-vault-auth-v1:${vaultId}`)),
  )
  return base64UrlEncode(new Uint8Array(sig))
}

export async function encodeRecoveryCode(vaultId: string, vaultKeyB64: string): Promise<string> {
  const uuidBytes = uuidToBytes(vaultId)
  const keyBytes = base64UrlDecode(vaultKeyB64)
  if (keyBytes.length !== 32) throw new Error('同步密钥长度无效')
  const body = new Uint8Array(48)
  body.set(uuidBytes, 0)
  body.set(keyBytes, 16)
  const checksum = new Uint8Array(await crypto.subtle.digest('SHA-256', toArrayBuffer(body)))
  const packed = new Uint8Array(50)
  packed.set(body, 0)
  packed[48] = checksum[0]
  packed[49] = checksum[1]
  return `MEOW1-${base64UrlEncode(packed)}`
}

export async function decodeRecoveryCode(
  code: string,
): Promise<{ vaultId: string; vaultKey: string }> {
  const trimmed = String(code || '')
    .trim()
    .replace(/\s+/g, '')
  if (!trimmed.startsWith('MEOW1-')) {
    throw new Error('恢复码格式不正确（应以 MEOW1- 开头）')
  }
  let packed: Uint8Array
  try {
    packed = base64UrlDecode(trimmed.slice(6))
  } catch {
    throw new Error('恢复码包含无效字符')
  }
  if (packed.length !== 50) {
    throw new Error('恢复码长度不正确')
  }
  const body = packed.slice(0, 48)
  const checksum = new Uint8Array(await crypto.subtle.digest('SHA-256', toArrayBuffer(body)))
  if (packed[48] !== checksum[0] || packed[49] !== checksum[1]) {
    throw new Error('恢复码校验失败，请检查是否抄写完整')
  }
  return {
    vaultId: bytesToUuid(body.slice(0, 16)),
    vaultKey: base64UrlEncode(body.slice(16, 48)),
  }
}

export async function sealPairPayload(
  pairKeyBytes: Uint8Array,
  pairCode: string,
  payload: { vault_id: string; vault_key: string },
): Promise<string> {
  return aesGcmEncrypt(pairKeyBytes, JSON.stringify(payload), `pair:${pairCode}`)
}

export async function unsealPairPayload(
  pairKeyBytes: Uint8Array,
  pairCode: string,
  sealedB64: string,
): Promise<{ vault_id: string; vault_key: string }> {
  const json = await aesGcmDecrypt(pairKeyBytes, sealedB64, `pair:${pairCode}`)
  return JSON.parse(json) as { vault_id: string; vault_key: string }
}

export async function encryptVaultData(
  vaultId: string,
  vaultKeyB64: string,
  payload: unknown,
): Promise<string> {
  const keyBytes = base64UrlDecode(vaultKeyB64)
  return aesGcmEncrypt(keyBytes, JSON.stringify(payload), `vault:${vaultId}`)
}

export async function decryptVaultData<T>(
  vaultId: string,
  vaultKeyB64: string,
  ciphertextB64: string,
): Promise<T> {
  const keyBytes = base64UrlDecode(vaultKeyB64)
  const json = await aesGcmDecrypt(keyBytes, ciphertextB64, `vault:${vaultId}`)
  return JSON.parse(json) as T
}
