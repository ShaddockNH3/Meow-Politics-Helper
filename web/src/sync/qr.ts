// 从扫码内容中提取 6 位配对码（支持直达链接 ?pair=123456 与纯数字 123456 / 123 456）
export function extractPairCodeFromQr(raw: string): string | null {
  const text = String(raw || '').trim()
  if (!text) return null

  const queryMatch = text.match(/[?&#]pair=(\d{6})(?:[&#]|$)/i)
  if (queryMatch) return queryMatch[1]

  const compact = text.replace(/[\s-]/g, '')
  if (/^\d{6}$/.test(compact)) return compact

  return null
}
