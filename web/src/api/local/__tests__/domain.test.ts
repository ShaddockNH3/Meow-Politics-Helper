import { DEFAULT_PROMPT } from '@/constants/prompt'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  type NormalizedBank,
  isAnswerCorrect,
  normalizeAnswer,
  parseQuestionsJSON,
  selectQuestions,
} from '../domain'
import { deleteIncorrect, listIncorrect } from '../quiz'
import { setIncorrectBook } from '../storage'

// 轻量内存版 localStorage，用于纯 Node Vitest 测试
function installMemoryStorage() {
  const map = new Map<string, string>()
  const storage = {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, String(v))
    },
    removeItem: (k: string) => {
      map.delete(k)
    },
    clear: () => map.clear(),
  }
  vi.stubGlobal('localStorage', storage)
  return storage
}

describe('domain pure helpers', () => {
  it('normalizes answers regardless of case, order, spaces or commas', () => {
    expect(normalizeAnswer(' c, a  b ')).toBe('ABC')
    expect(normalizeAnswer('aaB')).toBe('AB')
    expect(isAnswerCorrect('AC', 'ca')).toBe(true)
    expect(isAnswerCorrect('AC', 'A')).toBe(false)
    expect(isAnswerCorrect('AC', '')).toBe(false)
  })

  it('selects ONLY chapter 9 on an 18-chapter bank (regression P0-1)', () => {
    const chapters: Record<string, any[]> = {}
    for (let i = 0; i < 18; i++) {
      chapters[String(i)] = [
        {
          question_number: '1',
          question_type: '单选题',
          question_text: `CH-${i}`,
          options: { A: '甲', B: '乙' },
          correct_answer: 'A',
          original_chapter_key: String(i),
          original_index: 0,
        },
      ]
    }
    const bank: NormalizedBank = {
      key: 'xigai_test',
      name: '18章测试',
      category: '习概',
      custom: false,
      max_chapter: 17,
      chapter_names: { '9': '第九章' },
      chapters,
    }
    const only9 = selectQuestions(bank, ['9'], 'sequential')
    expect(only9).toHaveLength(1)
    expect(only9[0].question_text).toBe('CH-9')

    const all = selectQuestions(bank, ['all'], 'sequential')
    expect(all).toHaveLength(18)
  })

  it('parses flexible JSON and keeps 不定项 type (regression P2-2)', () => {
    const raw =
      '```json\n[{"question_number":"1","question_type":"不定项选择题","question_text":"题干","options":{"A":"甲","B":"乙","C":"丙"},"correct_answer":"ca"}]\n```'
    const list = parseQuestionsJSON(raw)
    expect(list).toHaveLength(1)
    expect(list[0].question_type).toBe('不定项')
    expect(list[0].correct_answer).toBe('AC')
  })

  it('keeps DEFAULT_PROMPT aligned with Go backend supported types', () => {
    expect(DEFAULT_PROMPT).toContain('"单选题"')
    expect(DEFAULT_PROMPT).toContain('"多选题"')
    expect(DEFAULT_PROMPT).toContain('"不定项"')
  })
})

describe('localApi incorrect list & delete flow', () => {
  beforeEach(() => {
    installMemoryStorage()
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.endsWith('index.json')) {
          return new Response(
            JSON.stringify([
              {
                key: 'maogai',
                name: '2025上毛概康老师',
                category: '毛概',
                max_chapter: 0,
                chapter_names: ['导论'],
                custom: false,
                question_count: 1,
                incorrect_count: 0,
              },
            ]),
            { status: 200 },
          )
        }
        return new Response(
          JSON.stringify({
            key: 'maogai',
            name: '2025上毛概康老师',
            category: '毛概',
            max_chapter: 0,
            chapter_names: { '0': '导论' },
            chapters: {
              '0': [
                {
                  question_number: '1',
                  question_type: '单选题',
                  question_text: '示例题',
                  options: { A: '对', B: '错' },
                  correct_answer: 'A',
                },
              ],
            },
          }),
          { status: 200 },
        )
      }),
    )
  })

  it('lists and deletes incorrect questions accurately', async () => {
    setIncorrectBook('local', 'maogai', [
      {
        course: 'maogai',
        question_number: '1',
        question_type: '单选题',
        question_text: '示例题',
        options: { A: '对', B: '错' },
        correct_answer: 'A',
        original_chapter: '0',
        user_answer: 'B',
        timestamp: '2026-12-30T00:00:00.000Z',
      },
    ])

    const listed = await listIncorrect('local', 'maogai')
    expect(listed.total).toBe(1)
    expect(listed.items[0].chapter_name).toBe('导论')
    expect(listed.items[0].user_answer).toBe('B')

    const res = await deleteIncorrect({
      user_id: 'local',
      course: 'maogai',
      original_chapter: '0',
      original_question_number: '1',
    })
    expect(res.deleted).toBe(true)

    const after = await listIncorrect('local')
    expect(after.total).toBe(0)
  })
})
