import { DurableObject } from 'cloudflare:workers'
import { normalizeShareCode, randomShareCode } from './crypto'

const MAX_SHARE_PAYLOAD_BYTES = 2 * 1024 * 1024 // 2 MiB
const DEFAULT_TTL_HOURS = 168 // 7 天

type ShareRow = {
  code: string
  bank_name: string
  question_count: number
  chapter_count: number
  payload_json: string
  created_at: number
  expires_at: number
  downloads: number
}

export interface CreateShareInput {
  meta: {
    course_name: string
    chapter_count?: number
    question_count?: number
    chapter_names?: Record<string, string>
  }
  chapters: Record<string, unknown[]>
  ttl_hours?: number
}

export interface ShareRpcError {
  ok: false
  status: number
  error: string
}

export class ShareHub extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    ctx.blockConcurrencyWhile(async () => {
      this.ctx.storage.sql.exec(`
        CREATE TABLE IF NOT EXISTS shares (
          code TEXT PRIMARY KEY,
          bank_name TEXT NOT NULL,
          question_count INTEGER NOT NULL,
          chapter_count INTEGER NOT NULL,
          payload_json TEXT NOT NULL,
          created_at INTEGER NOT NULL,
          expires_at INTEGER NOT NULL,
          downloads INTEGER NOT NULL DEFAULT 0
        );
      `)
    })
  }

  private async scheduleNextAlarm(): Promise<void> {
    const row = this.ctx.storage.sql
      .exec<{ next_exp: number | null }>('SELECT MIN(expires_at) AS next_exp FROM shares')
      .one()
    const nextExp = row?.next_exp
    if (nextExp && nextExp > 0) {
      await this.ctx.storage.setAlarm(Math.max(nextExp, Date.now() + 1000))
    } else {
      await this.ctx.storage.deleteAlarm()
    }
  }

  async createShare(input: CreateShareInput): Promise<
    | {
        ok: true
        code: string
        formatted_code: string
        bank_name: string
        question_count: number
        chapter_count: number
        expires_at: number
      }
    | ShareRpcError
  > {
    const now = Date.now()
    this.ctx.storage.sql.exec('DELETE FROM shares WHERE expires_at <= ?', now)

    const bankName = String(input?.meta?.course_name || '').trim().slice(0, 80)
    if (!bankName) {
      return { ok: false, status: 400, error: '题库名称不能为空' }
    }
    if (!input.chapters || typeof input.chapters !== 'object') {
      return { ok: false, status: 400, error: '题库章节数据无效' }
    }

    const chapterEntries = Object.entries(input.chapters)
    if (!chapterEntries.length) {
      return { ok: false, status: 400, error: '空题库无法生成分享码' }
    }

    let questionCount = 0
    for (const [, list] of chapterEntries) {
      if (Array.isArray(list)) questionCount += list.length
    }
    if (questionCount === 0) {
      return { ok: false, status: 400, error: '题库中没有可分享的题目' }
    }

    const payload = {
      meta: {
        course_name: bankName,
        chapter_count: chapterEntries.length,
        question_count: questionCount,
        chapter_names: input.meta.chapter_names || {},
      },
      chapters: input.chapters,
    }
    const payloadJson = JSON.stringify(payload)
    if (new TextEncoder().encode(payloadJson).byteLength > MAX_SHARE_PAYLOAD_BYTES) {
      return { ok: false, status: 413, error: '题库体积超过 2 MB 分享限制' }
    }

    let code = ''
    for (let i = 0; i < 16; i++) {
      const candidate = randomShareCode(8)
      const exists = this.ctx.storage.sql
        .exec<{ code: string }>('SELECT code FROM shares WHERE code = ?', candidate)
        .toArray()
      if (!exists.length) {
        code = candidate
        break
      }
    }
    if (!code) {
      return { ok: false, status: 503, error: '生成分享码失败，请重试' }
    }

    const ttlHours = input.ttl_hours === 24 ? 24 : DEFAULT_TTL_HOURS
    const expiresAt = now + ttlHours * 3600 * 1000

    this.ctx.storage.sql.exec(
      `INSERT INTO shares (code, bank_name, question_count, chapter_count, payload_json, created_at, expires_at, downloads)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0)`,
      code,
      bankName,
      questionCount,
      chapterEntries.length,
      payloadJson,
      now,
      expiresAt,
    )

    await this.scheduleNextAlarm()
    return {
      ok: true,
      code,
      formatted_code: `${code.slice(0, 4)}-${code.slice(4)}`,
      bank_name: bankName,
      question_count: questionCount,
      chapter_count: chapterEntries.length,
      expires_at: expiresAt,
    }
  }

  async getShare(rawCode: string): Promise<
    | {
        ok: true
        code: string
        formatted_code: string
        meta: {
          course_name: string
          chapter_count: number
          question_count: number
          chapter_names: Record<string, string>
        }
        chapters: Record<string, unknown[]>
        expires_at: number
        downloads: number
      }
    | ShareRpcError
  > {
    const code = normalizeShareCode(rawCode)
    if (code.length !== 8) {
      return { ok: false, status: 400, error: '分享码需为 8 位字母或数字' }
    }
    const rows = this.ctx.storage.sql
      .exec<ShareRow>('SELECT * FROM shares WHERE code = ?', code)
      .toArray()
    if (!rows.length) {
      return { ok: false, status: 404, error: '分享码不存在或已过期' }
    }
    const row = rows[0]
    if (row.expires_at <= Date.now()) {
      this.ctx.storage.sql.exec('DELETE FROM shares WHERE code = ?', code)
      await this.scheduleNextAlarm()
      return { ok: false, status: 404, error: '分享码已过期' }
    }

    const nextDownloads = row.downloads + 1
    this.ctx.storage.sql.exec(
      'UPDATE shares SET downloads = ? WHERE code = ?',
      nextDownloads,
      code,
    )
    const parsed = JSON.parse(row.payload_json) as {
      meta: {
        course_name: string
        chapter_count: number
        question_count: number
        chapter_names: Record<string, string>
      }
      chapters: Record<string, unknown[]>
    }
    return {
      ok: true,
      code,
      formatted_code: `${code.slice(0, 4)}-${code.slice(4)}`,
      meta: parsed.meta,
      chapters: parsed.chapters,
      expires_at: row.expires_at,
      downloads: nextDownloads,
    }
  }

  async alarm(): Promise<void> {
    this.ctx.storage.sql.exec('DELETE FROM shares WHERE expires_at <= ?', Date.now())
    await this.scheduleNextAlarm()
  }
}
