import { api } from '@/api'
import { isMultiChoice } from '@/api/local/domain'
import { emitLocalMutation } from '@/sync/bus'
import type {
  AnswerRecord,
  OrderChoice,
  OutputQuestion,
  QuizMode,
  ResumeSummary,
  SavedQuizSession,
} from '@/types/quiz'
import { computed, reactive, watch } from 'vue'
import { coursesState, refreshCourses } from './courses'
import { sessionState, showToast } from './session'

// 保留历史兼容键前缀 quizAppSession:v43:*，平滑继承旧会话
const sessionKey = (id: string) => `quizAppSession:v43:${id}`

export const quizState = reactive({
  mode: 'quizMode' as QuizMode,
  courseKey: '',
  selectedChapters: [] as string[],
  order: 'sequential' as OrderChoice,

  questions: [] as OutputQuestion[],
  index: 0,
  answers: {} as Record<number, AnswerRecord>,
  draftSelections: [] as string[],
  flagged: {} as Record<number, boolean>,
  quickShown: {} as Record<number, boolean>,
  quickViewed: {} as Record<number, boolean>,
  submitting: false,
  loading: false,
  results: { answered: 0, correct: 0 },
  paletteFilter: 'all' as 'all' | 'wrong' | 'todo',
})

let autoNextTimer: ReturnType<typeof setTimeout> | null = null

export function clearAutoNextTimer(): void {
  if (autoNextTimer) {
    clearTimeout(autoNextTimer)
    autoNextTimer = null
  }
}

export const currentQuestion = computed(() => quizState.questions[quizState.index] || null)
export const currentAnswer = computed(() => quizState.answers[quizState.index] || null)
export const totalCount = computed(() => quizState.questions.length)
export const isLastQuestion = computed(
  () => quizState.questions.length > 0 && quizState.index >= quizState.questions.length - 1,
)

export const answeredCount = computed(() =>
  quizState.mode === 'quickReview'
    ? Object.keys(quizState.quickViewed).length
    : Object.keys(quizState.answers).length,
)

export const correctCount = computed(
  () => Object.values(quizState.answers).filter((a) => a.correct).length,
)

export const wrongCount = computed(() =>
  Math.max(0, Object.keys(quizState.answers).length - correctCount.value),
)

// 修复 P0-3：进度条使用真实已作答/已翻阅占比，而非 (index + 1) / total
export const progressPercent = computed(() => {
  if (!quizState.questions.length) return 0
  return Math.round((answeredCount.value / quizState.questions.length) * 100)
})

export const progressLabel = computed(() => {
  if (answeredCount.value > 0 && progressPercent.value === 0) return '< 1%'
  return `${progressPercent.value}%`
})

export const progressBarWidth = computed(() => {
  if (answeredCount.value === 0) return '0%'
  return `${Math.max(progressPercent.value, 1.5)}%`
})

export const accuracyPercent = computed(() => {
  const answered = Object.keys(quizState.answers).length
  if (!answered) return null
  return Math.round((correctCount.value / answered) * 100)
})

export const isCurrentRevealed = computed(() => {
  if (quizState.mode === 'quickReview') {
    return Boolean(quizState.quickShown[quizState.index] ?? !sessionState.preferences.quickHide)
  }
  return Boolean(quizState.answers[quizState.index]?.submitted)
})

watch(
  () => sessionState.preferences.quickHide,
  (hide) => {
    quizState.quickShown = {}
    if (!hide && quizState.mode === 'quickReview' && quizState.questions[quizState.index]) {
      quizState.quickViewed[quizState.index] = true
    }
  },
)

export const sessionExternalVersion = reactive({ count: 0 })

export function applyRemoteSessionSnapshot(session: SavedQuizSession | null): void {
  if (!sessionState.userId) return
  try {
    if (!session) localStorage.removeItem(sessionKey(sessionState.userId))
    else localStorage.setItem(sessionKey(sessionState.userId), JSON.stringify(session))
  } catch {
    /* ignore */
  }
  sessionExternalVersion.count += 1
}

export function saveQuizSession(): void {
  if (quizState.mode !== 'quizMode' || !quizState.questions.length || !sessionState.userId) return
  const courseObj = coursesState.courses.find((c) => c.key === quizState.courseKey)
  const savedAt = Date.now()
  const payload: SavedQuizSession = {
    course: quizState.courseKey,
    courseName: courseObj?.name || quizState.courseKey,
    chapters: [...quizState.selectedChapters],
    order: quizState.order,
    questions: quizState.questions,
    index: quizState.index,
    answers: quizState.answers,
    flagged: quizState.flagged,
    results: quizState.results,
    savedAt,
  }
  try {
    localStorage.setItem(sessionKey(sessionState.userId), JSON.stringify(payload))
  } catch {
    /* ignore quota errors */
  }
  emitLocalMutation(sessionState.userId, 'session', 'session_update', {
    session: payload,
    saved_at: savedAt,
    device_name: '',
  })
}

export function readSavedSession(): SavedQuizSession | null {
  if (!sessionState.userId) return null
  try {
    const raw = localStorage.getItem(sessionKey(sessionState.userId))
    if (!raw) return null
    const parsed = JSON.parse(raw) as SavedQuizSession
    if (!parsed || !Array.isArray(parsed.questions) || !parsed.questions.length) return null
    return parsed
  } catch {
    return null
  }
}

// 修复 P2-1：返回课程名、已答进度与保存时间，并校验自定义题库是否仍存在
export function getResumeSummary(): ResumeSummary | null {
  const saved = readSavedSession()
  if (!saved) return null
  const found = coursesState.courses.find((c) => c.key === saved.course)
  if (coursesState.courses.length > 0 && !found) {
    clearSavedSession()
    return null
  }
  return {
    course: saved.course,
    courseName: found?.name || saved.courseName || saved.course,
    answered: Object.keys(saved.answers || {}).length,
    total: saved.questions.length,
    savedAt: saved.savedAt || Date.now(),
    deviceName: saved.deviceName,
  }
}

export function clearSavedSession(): void {
  if (!sessionState.userId) return
  try {
    localStorage.removeItem(sessionKey(sessionState.userId))
  } catch {
    /* ignore */
  }
  emitLocalMutation(sessionState.userId, 'session', 'session_update', {
    session: null,
    saved_at: Date.now(),
    device_name: '',
  })
}

export function resumeSavedSession(): boolean {
  const saved = readSavedSession()
  if (!saved) return false
  if (
    coursesState.courses.length > 0 &&
    !coursesState.courses.some((c) => c.key === saved.course)
  ) {
    clearSavedSession()
    return false
  }
  clearAutoNextTimer()
  quizState.mode = 'quizMode'
  quizState.courseKey = saved.course
  coursesState.selectedCourse = saved.course
  quizState.selectedChapters = saved.chapters?.length ? [...saved.chapters] : ['all']
  quizState.order = saved.order || 'sequential'
  quizState.questions = saved.questions
  quizState.answers = saved.answers || {}
  quizState.flagged = saved.flagged || {}
  quizState.quickShown = {}
  quizState.quickViewed = {}
  quizState.results = saved.results || { answered: 0, correct: 0 }
  const idx = Math.min(Math.max(saved.index || 0, 0), saved.questions.length - 1)
  quizState.index = idx
  quizState.draftSelections = quizState.answers[idx]?.selections
    ? [...quizState.answers[idx].selections]
    : []
  quizState.paletteFilter = 'all'
  return true
}

export async function startCourseSession(
  courseKey: string,
  opts: {
    mode?: Exclude<QuizMode, 'incorrectReview'>
    chapters?: string[]
    order?: OrderChoice
  } = {},
): Promise<boolean> {
  clearAutoNextTimer()
  const mode = opts.mode || 'quizMode'
  const chapters = opts.chapters?.length ? [...opts.chapters] : ['all']
  const order = opts.order || quizState.order || 'sequential'

  quizState.loading = true
  try {
    const payload = {
      user_id: sessionState.userId,
      course: courseKey,
      chapter_choice: chapters,
      order_choice: order,
    }
    const resp =
      mode === 'quickReview' ? await api.reviewStart(payload) : await api.quizStart(payload)
    const questions = resp.questions || []
    if (!questions.length) {
      showToast(resp.message || '所选范围暂无题目', 'danger')
      return false
    }
    quizState.mode = mode
    quizState.courseKey = courseKey
    coursesState.selectedCourse = courseKey
    quizState.selectedChapters = chapters
    quizState.order = order
    quizState.questions = questions
    quizState.index = 0
    quizState.answers = {}
    quizState.draftSelections = []
    quizState.flagged = {}
    quizState.quickShown = {}
    quizState.quickViewed = {}
    quizState.results = { answered: 0, correct: 0 }
    quizState.paletteFilter = 'all'
    if (mode === 'quickReview' && !sessionState.preferences.quickHide) {
      quizState.quickViewed[0] = true
    }
    if (mode === 'quizMode') saveQuizSession()
    return true
  } catch (err) {
    showToast(err instanceof Error ? err.message : '加载题目失败', 'danger')
    return false
  } finally {
    quizState.loading = false
  }
}

export async function startIncorrectSession(courseKey: string): Promise<boolean> {
  clearAutoNextTimer()
  quizState.loading = true
  try {
    const resp = await api.incorrectStart(sessionState.userId, courseKey)
    const questions = resp.questions || []
    if (!questions.length) {
      showToast('该题库暂无错题', 'neutral')
      return false
    }
    quizState.mode = 'incorrectReview'
    quizState.courseKey = courseKey
    coursesState.selectedCourse = courseKey
    quizState.selectedChapters = ['all']
    quizState.questions = questions
    quizState.index = 0
    quizState.answers = {}
    quizState.draftSelections = []
    quizState.flagged = {}
    quizState.quickShown = {}
    quizState.quickViewed = {}
    quizState.results = { answered: 0, correct: 0 }
    quizState.paletteFilter = 'all'
    return true
  } catch (err) {
    showToast(err instanceof Error ? err.message : '加载错题失败', 'danger')
    return false
  } finally {
    quizState.loading = false
  }
}

// 修复 P0-2：结果页可直接重练本轮答错题目，不依赖刷新前缓存计数
export function startRoundWrongQuestions(): boolean {
  const wrongList = quizState.questions
    .map((q, idx) => ({ q, ans: quizState.answers[idx] }))
    .filter(({ ans }) => ans?.submitted && !ans.correct)
    .map(({ q }, i) => ({ ...q, display_number: i + 1 }))
  if (!wrongList.length) {
    showToast('本轮没有错题', 'neutral')
    return false
  }
  clearAutoNextTimer()
  quizState.mode = 'incorrectReview'
  quizState.questions = wrongList
  quizState.index = 0
  quizState.answers = {}
  quizState.draftSelections = []
  quizState.flagged = {}
  quizState.quickShown = {}
  quizState.quickViewed = {}
  quizState.results = { answered: 0, correct: 0 }
  quizState.paletteFilter = 'all'
  return true
}

export function pickOption(key: string): void {
  if (quizState.mode === 'quickReview' || quizState.submitting) return
  if (currentAnswer.value?.submitted) return
  const q = currentQuestion.value
  if (!q) return

  if (isMultiChoice(q.question_type)) {
    const i = quizState.draftSelections.indexOf(key)
    if (i >= 0) quizState.draftSelections.splice(i, 1)
    else quizState.draftSelections.push(key)
    quizState.draftSelections.sort()
  } else {
    quizState.draftSelections = [key]
    if (sessionState.preferences.instantSingle) {
      void submitCurrentAnswer()
    }
  }
}

export async function submitCurrentAnswer(): Promise<void> {
  const q = currentQuestion.value
  if (!q || quizState.submitting || currentAnswer.value?.submitted) return
  if (!quizState.draftSelections.length) {
    showToast('请先选择答案', 'neutral')
    return
  }

  const userAnswer = [...quizState.draftSelections].sort().join('')
  quizState.submitting = true
  try {
    const resp =
      quizState.mode === 'incorrectReview'
        ? await api.incorrectSubmit({
            user_id: sessionState.userId,
            course: q.course || quizState.courseKey,
            quiz_question_id: q.quiz_question_id,
            original_chapter: q.original_chapter,
            original_question_number: q.original_question_number,
            user_answer: userAnswer,
            auto_delete: sessionState.preferences.autoDeleteIncorrect,
          })
        : await api.submitAnswer({
            user_id: sessionState.userId,
            quiz_question_id: q.quiz_question_id,
            user_answer: userAnswer,
          })

    const correct = Boolean(resp.correct)
    const correctAnswer = resp.correct_answer || q.correct_answer || ''

    quizState.answers[quizState.index] = {
      selections: [...quizState.draftSelections],
      submitted: true,
      correct,
      correctAnswer,
      autoDeleted: Boolean(resp.auto_deleted),
    }

    const totalAns = Object.keys(quizState.answers).length
    const totalOk = Object.values(quizState.answers).filter((a) => a.correct).length
    quizState.results = { answered: totalAns, correct: totalOk }

    if (quizState.mode === 'quizMode') {
      saveQuizSession()
    }
    if (!correct || resp.auto_deleted) {
      void refreshCourses()
    }
    if (resp.auto_deleted) {
      showToast('已答对并移出错题本', 'success')
    }

    if (
      correct &&
      sessionState.preferences.autoNext &&
      quizState.index < quizState.questions.length - 1
    ) {
      clearAutoNextTimer()
      const currentIdx = quizState.index
      autoNextTimer = setTimeout(() => {
        if (quizState.index === currentIdx && quizState.index < quizState.questions.length - 1) {
          jumpToQuestion(quizState.index + 1)
        }
      }, 350)
    }
  } catch (err) {
    showToast(err instanceof Error ? err.message : '提交答案失败', 'danger')
  } finally {
    quizState.submitting = false
  }
}

export async function markCurrentIncorrectMastered(): Promise<void> {
  const q = currentQuestion.value
  if (!q) return
  try {
    await api.deleteIncorrect({
      user_id: sessionState.userId,
      course: q.course || quizState.courseKey,
      original_chapter: q.original_chapter,
      original_question_number: q.original_question_number,
    })
    await refreshCourses()
    showToast('已移出错题本', 'success')
  } catch (err) {
    showToast(err instanceof Error ? err.message : '移出错题失败', 'danger')
  }
}

export function revealQuickAnswer(): void {
  if (quizState.mode !== 'quickReview') return
  quizState.quickShown[quizState.index] = true
  quizState.quickViewed[quizState.index] = true
}

export function hideQuickAnswer(): void {
  if (quizState.mode !== 'quickReview') return
  delete quizState.quickShown[quizState.index]
}

export function toggleFlag(index = quizState.index): void {
  quizState.flagged[index] = !quizState.flagged[index]
  if (quizState.mode === 'quizMode') saveQuizSession()
}

export function jumpToQuestion(targetIndex: number): void {
  if (targetIndex < 0 || targetIndex >= quizState.questions.length) return
  clearAutoNextTimer()
  quizState.index = targetIndex
  const existing = quizState.answers[targetIndex]
  quizState.draftSelections = existing?.selections ? [...existing.selections] : []
  if (quizState.mode === 'quickReview') {
    if (sessionState.preferences.quickHide) {
      delete quizState.quickShown[targetIndex]
    } else {
      quizState.quickViewed[targetIndex] = true
    }
  }
  if (quizState.mode === 'quizMode') saveQuizSession()
}

export function finishQuizSession(): void {
  clearAutoNextTimer()
  if (quizState.mode === 'quizMode') clearSavedSession()
}

export function resetQuizState(): void {
  clearAutoNextTimer()
  quizState.questions = []
  quizState.index = 0
  quizState.answers = {}
  quizState.draftSelections = []
  quizState.flagged = {}
  quizState.quickShown = {}
  quizState.quickViewed = {}
  quizState.results = { answered: 0, correct: 0 }
}
