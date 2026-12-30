import { api } from '@/api'
import type { OutputQuestion } from '@/types/quiz'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  answeredCount,
  clearSavedSession,
  getCourseResumeSummary,
  hideQuickAnswer,
  isCurrentRevealed,
  jumpToQuestion,
  listResumeSummaries,
  pickOption,
  progressBarWidth,
  progressLabel,
  quizState,
  readSavedSession,
  resetQuizState,
  revealQuickAnswer,
  saveQuizSession,
  submitCurrentAnswer,
} from '../quiz'
import { sessionState, updatePreferences } from '../session'

function installMemoryLocalStorage() {
  const store = new Map<string, string>()
  const mock: Storage = {
    get length() {
      return store.size
    },
    clear() {
      store.clear()
    },
    getItem(k: string) {
      return store.has(k) ? (store.get(k) as string) : null
    },
    key(i: number) {
      return Array.from(store.keys())[i] ?? null
    },
    removeItem(k: string) {
      store.delete(k)
    },
    setItem(k: string, v: string) {
      store.set(k, v)
    },
  }
  vi.stubGlobal('localStorage', mock)
  return store
}

function makeQuestions(count: number): OutputQuestion[] {
  return Array.from({ length: count }, (_, i) => ({
    quiz_question_id: `quiz_maogai_0_${i}`,
    display_number: i + 1,
    course: 'maogai',
    original_chapter: '0',
    chapter_name: '导论',
    original_question_number: String(i + 1),
    question_type: '单选题',
    question_text: `题目 ${i + 1}`,
    options: { A: '甲', B: '乙' },
    correct_answer: 'A',
  }))
}

describe('preferences defaults and independence', () => {
  it('defaults 2, 3, 4 ON and 1 OFF, and keeps instantSingle independent from autoNext', () => {
    expect(sessionState.preferences.instantSingle).toBe(false)
    expect(sessionState.preferences.autoNext).toBe(true)
    expect(sessionState.preferences.quickHide).toBe(true)
    expect(sessionState.preferences.autoDeleteIncorrect).toBe(true)

    updatePreferences({ instantSingle: false })
    expect(sessionState.preferences.autoNext).toBe(true)
  })
})

describe('quickReview re-hide and progress tracking', () => {
  beforeEach(() => {
    resetQuizState()
    quizState.mode = 'quickReview'
    quizState.questions = makeQuestions(679)
    sessionState.preferences.quickHide = true
  })

  it('re-hides previously revealed question when returning while keeping viewed progress', () => {
    expect(isCurrentRevealed.value).toBe(false)
    expect(answeredCount.value).toBe(0)
    expect(progressLabel.value).toBe('0%')
    expect(progressBarWidth.value).toBe('0%')

    revealQuickAnswer()
    expect(isCurrentRevealed.value).toBe(true)
    expect(answeredCount.value).toBe(1)
    expect(progressLabel.value).toBe('< 1%')
    expect(progressBarWidth.value).toBe('1.5%')

    hideQuickAnswer()
    expect(isCurrentRevealed.value).toBe(false)
    expect(answeredCount.value).toBe(1)

    revealQuickAnswer()
    expect(isCurrentRevealed.value).toBe(true)

    jumpToQuestion(1)
    expect(isCurrentRevealed.value).toBe(false)

    jumpToQuestion(0)
    expect(isCurrentRevealed.value).toBe(false)
    expect(answeredCount.value).toBe(1)
  })
})

describe('autoNext immediate advance', () => {
  beforeEach(() => {
    resetQuizState()
    quizState.mode = 'quizMode'
    quizState.questions = makeQuestions(3)
    sessionState.preferences.autoNext = true
  })

  it('advances immediately to the next question on correct answer without delay', async () => {
    const spy = vi.spyOn(api, 'submitAnswer').mockResolvedValueOnce({
      correct: true,
      correct_answer: 'A',
      message: 'ok',
      auto_deleted: false,
    })

    pickOption('A')
    await submitCurrentAnswer()

    expect(spy).toHaveBeenCalledTimes(1)
    expect(quizState.answers[0]?.correct).toBe(true)
    expect(quizState.index).toBe(1)
    spy.mockRestore()
  })
})

describe('per-course independent progress and v43 migration', () => {
  beforeEach(() => {
    installMemoryLocalStorage()
    sessionState.userId = 'test_user'
    resetQuizState()
  })

  it('keeps sessions independent per course, ignores 0-answered, and migrates legacy v43', () => {
    // 写入旧版单槽进度 v43
    const legacy = {
      course: 'maogai',
      courseName: '毛概',
      chapters: ['all'],
      order: 'sequential',
      questions: makeQuestions(5),
      index: 1,
      answers: {
        0: { selections: ['A'], submitted: true, correct: true, correctAnswer: 'A' },
      },
      results: { answered: 1, correct: 1 },
      savedAt: 1000,
    }
    localStorage.setItem('quizAppSession:v43:test_user', JSON.stringify(legacy))

    // 自动迁移
    expect(getCourseResumeSummary('maogai')?.answered).toBe(1)

    // 在考研政治里开新题但尚未作答 -> 不应出现在恢复列表中
    quizState.mode = 'quizMode'
    quizState.courseKey = 'kaoyan_politics'
    quizState.questions = makeQuestions(33)
    quizState.answers = {}
    saveQuizSession()
    expect(getCourseResumeSummary('kaoyan_politics')).toBeNull()
    expect(listResumeSummaries().map((x) => x.course)).toEqual(['maogai'])

    // 在考研政治作答 1 题 -> 两门题库进度独立并存
    quizState.answers[0] = {
      selections: ['B'],
      submitted: true,
      correct: false,
      correctAnswer: 'A',
    }
    saveQuizSession()
    expect(getCourseResumeSummary('maogai')?.answered).toBe(1)
    expect(getCourseResumeSummary('kaoyan_politics')?.answered).toBe(1)
    expect(listResumeSummaries().length).toBe(2)

    // 清空毛概不影响考研政治
    clearSavedSession('maogai')
    expect(readSavedSession('maogai')).toBeNull()
    expect(getCourseResumeSummary('kaoyan_politics')?.answered).toBe(1)
  })
})
