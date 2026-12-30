import { api } from '@/api'
import type { OutputQuestion } from '@/types/quiz'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  answeredCount,
  hideQuickAnswer,
  isCurrentRevealed,
  jumpToQuestion,
  pickOption,
  progressBarWidth,
  progressLabel,
  quizState,
  resetQuizState,
  revealQuickAnswer,
  submitCurrentAnswer,
} from '../quiz'
import { sessionState, updatePreferences } from '../session'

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
