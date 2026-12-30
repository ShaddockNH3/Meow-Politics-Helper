export function base64UrlEncode(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i])
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input)
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', data))
  let hex = ''
  for (let i = 0; i < digest.length; i++) {
    hex += digest[i].toString(16).padStart(2, '0')
  }
  return hex
}

export function randomToken(byteLength = 32): string {
  const bytes = new Uint8Array(byteLength)
  crypto.getRandomValues(bytes)
  return base64UrlEncode(bytes)
}

// 拒绝采样，避免取模偏差
export function randomDigits(length = 6): string {
  const buf = new Uint8Array(1)
  let out = ''
  while (out.length < length) {
    crypto.getRandomValues(buf)
    if (buf[0] < 250) {
      out += String(buf[0] % 10)
    }
  }
  return out
}

const SHARE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789' // 31 字符，剔除易混淆 0/O/1/I/L

export function randomShareCode(length = 8): string {
  const buf = new Uint8Array(1)
  const maxValid = Math.floor(256 / SHARE_ALPHABET.length) * SHARE_ALPHABET.length
  let out = ''
  while (out.length < length) {
    crypto.getRandomValues(buf)
    if (buf[0] < maxValid) {
      out += SHARE_ALPHABET[buf[0] % SHARE_ALPHABET.length]
    }
  }
  return out
}

export function normalizeShareCode(raw: string): string {
  return String(raw || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
}

export function timingSafeEqualStr(a: string, b: string): boolean {
  const enc = new TextEncoder()
  const ba = enc.encode(a)
  const bb = enc.encode(b)
  if (ba.byteLength !== bb.byteLength) return false
  return crypto.subtle.timingSafeEqual(ba, bb)
}

export function corsHeaders(origin?: string | null): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': origin || '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': '86400',
  }
}

export function jsonResponse(
  data: unknown,
  status = 200,
  origin?: string | null,
): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...corsHeaders(origin),
    },
  })
}

export function errorResponse(
  message: string,
  status = 400,
  origin?: string | null,
): Response {
  return jsonResponse({ error: message }, status, origin)
}

export function sanitizeDeviceName(raw: unknown, fallback = '未知设备'): string {
  const trimmed = String(raw || '')
    .replace(/[\r\n\t]/g, ' ')
    .trim()
  if (!trimmed) return fallback
  return trimmed.slice(0, 60)
}

export function sanitizePlatform(raw: unknown): string {
  const val = String(raw || '').trim().toLowerCase()
  if (val === 'local' || val === 'desktop' || val === 'mobile' || val === 'web') {
    return val
  }
  return 'web'
}

export function isValidUuid(id: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)
}

export function isValidPairCode(code: string): boolean {
  return /^\d{6}$/.test(code)
}

export function extractBearerToken(request: Request): string {
  const auth = request.headers.get('Authorization') || ''
  if (auth.startsWith('Bearer ')) {
    return auth.slice(7).trim()
  }
  const url = new URL(request.url)
  const queryToken = url.searchParams.get('token')
  return queryToken ? queryToken.trim() : ''
}
