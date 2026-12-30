import type { SavedQuizSession } from '@/types/quiz'
import { DEFAULT_SYNC_SCOPES } from '@/types/sync'
import type { SyncSnapshotPayload } from '@/types/sync'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  type PreMergeLocalData,
  applyRemoteOps,
  buildReconcileOpsAfterPull,
  emptyMetaState,
} from '../merger'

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
})
