import { loadCustomBanksMap, saveCustomBanksMap } from '@/api/local/storage'
import type { SavedQuizSession } from '@/types/quiz'
import { DEFAULT_SYNC_SCOPES } from '@/types/sync'
import type { SyncSnapshotPayload } from '@/types/sync'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  type PreMergeLocalData,
  applyRemoteOps,
  buildReconcileOpsAfterPull,
  emptyMetaState,
  mergeCourseSessions,
} from '../merger'
import { extractPairCodeFromQr } from '../qr'

function installMemoryLocalStorage() {
  const store = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    get length() {
      return store.size
    },
    clear: () => store.clear(),
    getItem: (k: string) => store.get(k) ?? null,
    key: (i: number) => Array.from(store.keys())[i] ?? null,
    removeItem: (k: string) => store.delete(k),
    setItem: (k: string, v: string) => store.set(k, v),
  })
}

function makeSession(course: string, savedAt: number, answered = 1) {
  const answers: Record<
    number,
    { selections: string[]; submitted: boolean; correct: boolean; correctAnswer: string }
  > = {}
  for (let i = 0; i < answered; i++) {
    answers[i] = { selections: ['A'], submitted: true, correct: true, correctAnswer: 'A' }
  }
  return {
    course,
    courseName: course,
    questions: [
      {
        quiz_question_id: `q_${course}_0_0`,
        display_number: 1,
        course,
        original_chapter: '0',
        original_question_number: '1',
        question_type: '单选题',
        question_text: '测试题',
        options: { A: '1', B: '2' },
      },
    ],
    index: 0,
    answers,
    results: { answered, correct: answered },
    savedAt,
  }
}

describe('sync merger per-course session and guest reconcile', () => {
  beforeEach(() => {
    installMemoryLocalStorage()
  })

  it('merges session_update ops independently per course without overwriting other courses', () => {
    const meta = emptyMetaState()
    const maogai = makeSession('maogai', 2000, 1)
    const kaoyan = makeSession('kaoyan_politics', 3000, 1)

    applyRemoteOps(
      'local',
      [
        {
          v: 1,
          op_id: 'op-1',
          ts: 2000,
          device_id: 'd1',
          device_name: 'Mac',
          domain: 'session',
          action: 'session_update',
          data: { course: 'maogai', session: maogai, saved_at: 2000, device_name: 'Mac' },
        },
        {
          v: 1,
          op_id: 'op-2',
          ts: 3000,
          device_id: 'd2',
          device_name: 'iPhone',
          domain: 'session',
          action: 'session_update',
          data: {
            course: 'kaoyan_politics',
            session: kaoyan,
            saved_at: 3000,
            device_name: 'iPhone',
          },
        },
      ],
      DEFAULT_SYNC_SCOPES,
      meta,
    )

    const saved = JSON.parse(localStorage.getItem('quizAppSessions:v52:local') || '{}')
    expect(Object.keys(saved).sort()).toEqual(['kaoyan_politics', 'maogai'])
    expect(saved.maogai.savedAt).toBe(2000)
    expect(saved.kaoyan_politics.savedAt).toBe(3000)
  })

  it('emits only missing local history and positive stat deltas during guest reconciliation', () => {
    const meta = emptyMetaState()
    const preLocal: PreMergeLocalData = {
      stats: {
        maogai_0_1: {
          course_key: 'maogai',
          original_chapter_key: '0',
          original_question_number: '1',
          correct_count: 5,
          error_count: 1,
          last_answered: '2026-12-30T08:00:00Z',
        },
      },
      incorrectBooks: {
        maogai: [
          {
            question_number: '2',
            question_type: '单选题',
            question_text: 'Guest 错题',
            options: { A: '1', B: '2' },
            correct_answer: 'A',
            original_chapter: '0',
            timestamp: '2026-12-30T08:00:00Z',
          },
        ],
      },
      customBanks: {
        custom_guest: {
          meta: {
            course_key: 'custom_guest',
            course_name: 'Guest 题库',
            chapter_count: 1,
            question_count: 1,
            updated_at: '2026-12-30T08:00:00Z',
          },
          chapters: {
            '0': [
              {
                question_number: '1',
                question_type: '单选题',
                question_text: '题',
                options: { A: 'a', B: 'b' },
                correct_answer: 'A',
              },
            ],
          },
        },
      },
      sessions: {
        kaoyan_politics: makeSession('kaoyan_politics', 5000, 1) as unknown as SavedQuizSession,
      },
    }

    const remoteSnap = {
      v: 1,
      generated_at: 4000,
      stats: {
        maogai_0_1: {
          course_key: 'maogai',
          original_chapter_key: '0',
          original_question_number: '1',
          correct_count: 3,
          error_count: 2,
          last_answered: '2026-12-30T07:00:00Z',
        },
      },
      applied_stat_ops: [],
      incorrect_books: {},
      incorrect_timestamps: {},
      incorrect_tombstones: {},
      custom_banks: {},
      bank_tombstones: {},
      session: null,
      sessions: {},
      prefs: null,
      shortcuts: null,
    } as unknown as SyncSnapshotPayload

    const drafts = buildReconcileOpsAfterPull(preLocal, remoteSnap, DEFAULT_SYNC_SCOPES, meta)
    expect(drafts.some((d) => d.domain === 'custom_bank')).toBe(true)
    expect(drafts.some((d) => d.domain === 'incorrect')).toBe(true)
    expect(drafts.some((d) => d.domain === 'session')).toBe(true)
    const statOp = drafts.find((d) => d.domain === 'stats')
    expect(statOp?.data).toMatchObject({ correct_delta: 2, error_delta: 0 })
  })

  it('union-merges concurrent answers on the same question sequence', () => {
    const baseQs = [0, 1, 2, 3].map((i) => ({
      quiz_question_id: `q_maogai_0_${i}`,
      display_number: i + 1,
      course: 'maogai',
      original_chapter: '0',
      original_question_number: String(i + 1),
      question_type: '单选题',
      question_text: `题 ${i + 1}`,
      options: { A: '1', B: '2' },
    }))
    const localSess = {
      course: 'maogai',
      questions: baseQs,
      index: 1,
      answers: {
        0: { selections: ['A'], submitted: true, correct: true, correctAnswer: 'A' },
        1: { selections: ['B'], submitted: true, correct: false, correctAnswer: 'A' },
      },
      results: { answered: 2, correct: 1 },
      savedAt: 1000,
    } as unknown as SavedQuizSession
    const remoteSess = {
      course: 'maogai',
      questions: baseQs,
      index: 3,
      answers: {
        2: { selections: ['A'], submitted: true, correct: true, correctAnswer: 'A' },
        3: { selections: ['A'], submitted: true, correct: true, correctAnswer: 'A' },
      },
      results: { answered: 2, correct: 2 },
      savedAt: 2000,
    } as unknown as SavedQuizSession

    const merged = mergeCourseSessions(localSess, remoteSess)
    expect(Object.keys(merged.answers).sort()).toEqual(['0', '1', '2', '3'])
    expect(merged.results).toEqual({ answered: 4, correct: 3 })
  })

  it('resolves same-question conflicts by per-question answeredAt rather than session savedAt', () => {
    const baseQs = [0, 1].map((i) => ({
      quiz_question_id: `q_kaoyan_0_${i}`,
      display_number: i + 1,
      course: 'kaoyan_politics',
      original_chapter: '0',
      original_question_number: String(i + 1),
      question_type: '单选题',
      question_text: `题 ${i + 1}`,
      options: { A: '1', B: '2' },
    }))
    // 本地 Q0 在 t=2000 选 A（对）；远端 Q0 在 t=1000 选 B（错），Q1 在 t=3000 作答导致整份 savedAt=3000 更大
    const localSess = {
      course: 'kaoyan_politics',
      questions: baseQs,
      index: 0,
      answers: {
        0: {
          selections: ['A'],
          submitted: true,
          correct: true,
          correctAnswer: 'A',
          answeredAt: 2000,
        },
      },
      results: { answered: 1, correct: 1 },
      savedAt: 2000,
    } as unknown as SavedQuizSession
    const remoteSess = {
      course: 'kaoyan_politics',
      questions: baseQs,
      index: 1,
      answers: {
        0: {
          selections: ['B'],
          submitted: true,
          correct: false,
          correctAnswer: 'A',
          answeredAt: 1000,
        },
        1: {
          selections: ['A'],
          submitted: true,
          correct: true,
          correctAnswer: 'A',
          answeredAt: 3000,
        },
      },
      results: { answered: 2, correct: 1 },
      savedAt: 3000,
    } as unknown as SavedQuizSession

    const merged = mergeCourseSessions(localSess, remoteSess)
    expect(merged.answers[0]?.selections).toEqual(['A'])
    expect(merged.answers[0]?.answeredAt).toBe(2000)
    expect(merged.answers[1]?.answeredAt).toBe(3000)
    expect(merged.results).toEqual({ answered: 2, correct: 2 })
  })

  it('reports conflict copy name when custom bank concurrent edits diverge', () => {
    const meta = emptyMetaState()
    const localBanks = {
      custom_demo: {
        meta: {
          course_key: 'custom_demo',
          course_name: '我的练习',
          chapter_count: 1,
          question_count: 1,
          updated_at: '2026-12-30T08:00:00.000Z',
        },
        chapters: {
          '0': [
            {
              question_number: '1',
              question_type: '单选题',
              question_text: '本地改动',
              options: { A: '1', B: '2' },
              correct_answer: 'A',
            },
          ],
        },
      },
    }
    saveCustomBanksMap('local', localBanks)

    const res = applyRemoteOps(
      'local',
      [
        {
          v: 1,
          op_id: 'op-bank-1',
          ts: 999999,
          device_id: 'd2',
          device_name: 'iPhone',
          domain: 'custom_bank',
          action: 'bank_upsert',
          data: {
            course_key: 'custom_demo',
            meta: {
              course_key: 'custom_demo',
              course_name: '我的练习',
              chapter_count: 1,
              question_count: 1,
              updated_at: '2026-12-30T08:05:00.000Z',
            },
            chapters: {
              '0': [
                {
                  question_number: '1',
                  question_type: '单选题',
                  question_text: '远端改动',
                  options: { A: '1', B: '2' },
                  correct_answer: 'B',
                },
              ],
            },
            updated_at: Date.parse('2026-12-30T08:05:00.000Z'),
            base_updated_at: Date.parse('2026-12-30T07:00:00.000Z'),
          },
        },
      ],
      DEFAULT_SYNC_SCOPES,
      meta,
    )

    expect(res.conflictCopies).toEqual(['我的练习（冲突副本）'])
    const stored = loadCustomBanksMap('local')
    expect(Object.keys(stored).length).toBe(2)
  })
})

describe('extractPairCodeFromQr', () => {
  it('extracts 6-digit pair codes from URLs and plain text', () => {
    expect(extractPairCodeFromQr('https://pol-quiz.attilio.cc/#/settings?pair=123456')).toBe(
      '123456',
    )
    expect(extractPairCodeFromQr('654321')).toBe('654321')
    expect(extractPairCodeFromQr('654 321')).toBe('654321')
    expect(extractPairCodeFromQr('https://example.com/not-a-pair')).toBeNull()
    expect(extractPairCodeFromQr('12345')).toBeNull()
  })
})
