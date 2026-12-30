import { api } from '@/api'
import { chapterLabelOf, chaptersOf, isMultiChoice } from '@/api/local/domain'
import { emitLocalMutation } from '@/sync/bus'
import type {
  AnswerRecord,
  OrderChoice,
  OutputQuestion,
  QuizMode,
  ResumeSummary,
  SavedQuizSession,
  SavedQuizSessionsMap,
} from '@/types/quiz'
import { computed, reactive, watch } from 'vue'
import type { Router } from 'vue-router'
import { coursesState, refreshCourses } from './courses'
import { sessionState, showToast } from './session'

// 新版按题库分槽保存进度，并兼容迁移历史单槽键 quizAppSession:v43:*
const sessionsMapKey = (id: string) => `quizAppSessions:v52:${id}`
const legacySessionKey = (id: string) => `quizAppSession:v43:${id}`

export const coursePromptState = reactive({
  open: false,
  courseKey: '',
  summary: null as ResumeSummary | null,
})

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

export const hasActiveQuizProgress = computed(
  () => quizState.mode === 'quizMode' && Object.keys(quizState.answers).length > 0,
)

export const sessionExternalVersion = reactive({ count: 0 })

function isValidSession(s: unknown): s is SavedQuizSession {
  const x = s as SavedQuizSession | null
  return Boolean(
    x &&
      typeof x.course === 'string' &&
      x.course &&
      Array.isArray(x.questions) &&
      x.questions.length,
  )
}

function mirrorLatestToLegacy(userId: string, map: SavedQuizSessionsMap): void {
  try {
    let latest: SavedQuizSession | null = null
    for (const s of Object.values(map)) {
      if (isValidSession(s) && (!latest || (s.savedAt || 0) > (latest.savedAt || 0))) {
        latest = s
      }
    }
    if (!latest) localStorage.removeItem(legacySessionKey(userId))
    else localStorage.setItem(legacySessionKey(userId), JSON.stringify(latest))
  } catch {
    /* ignore */
  }
}

export function readAllSavedSessions(): SavedQuizSessionsMap {
  if (!sessionState.userId) return {}
  const userId = sessionState.userId
  let map: SavedQuizSessionsMap = {}
  let changed = false
  try {
    const raw = localStorage.getItem(sessionsMapKey(userId))
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, unknown>
      if (parsed && typeof parsed === 'object') {
        for (const [k, v] of Object.entries(parsed)) {
          if (isValidSession(v)) map[k] = v
        }
      }
    }
  } catch {
    map = {}
  }

  // 平滑迁移旧版单槽进度 quizAppSession:v43:*
  try {
    const legacyRaw = localStorage.getItem(legacySessionKey(userId))
    if (legacyRaw) {
      const legacy = JSON.parse(legacyRaw) as unknown
      if (isValidSession(legacy)) {
        const cur = map[legacy.course]
        if (!cur || (legacy.savedAt || 0) > (cur.savedAt || 0)) {
          map[legacy.course] = legacy
          changed = true
        }
      }
    }
  } catch {
    /* ignore */
  }

  if (changed) {
    writeAllSavedSessions(map)
  }
  return map
}

function writeAllSavedSessions(map: SavedQuizSessionsMap): void {
  if (!sessionState.userId) return
  try {
    localStorage.setItem(sessionsMapKey(sessionState.userId), JSON.stringify(map))
    mirrorLatestToLegacy(sessionState.userId, map)
  } catch {
    /* ignore quota errors */
  }
}

const lastLocalSavedAtByCourse: Record<string, number> = {}
const notifiedDivergentSession: Record<string, number> = {}

export function applyRemoteSessionsSnapshot(sessions: SavedQuizSessionsMap): void {
  if (!sessionState.userId) return
  const map = readAllSavedSessions()
  for (const [courseKey, sess] of Object.entries(sessions || {})) {
    if (!courseKey) continue
    if (!sess) {
      delete map[courseKey]
    } else if (isValidSession(sess)) {
      map[courseKey] = sess
    }
  }
  writeAllSavedSessions(map)

  // 若当前正在刷同一门题库：同题序则无感并入远端新增已答记录；异题序且更新则仅轻提示不打断
  const active = map[quizState.courseKey]
  if (quizState.mode === 'quizMode' && active) {
    const sameOrder =
      active.questions.length === quizState.questions.length &&
      active.questions.every(
        (q, i) => q.quiz_question_id === quizState.questions[i]?.quiz_question_id,
      )
    if (sameOrder) {
      let added = false
      for (const [idxStr, rec] of Object.entries(active.answers || {})) {
        const idx = Number(idxStr)
        if (!quizState.answers[idx]) {
          quizState.answers[idx] = rec
          added = true
        }
      }
      if (added) {
        const totalAns = Object.keys(quizState.answers).length
        const totalOk = Object.values(quizState.answers).filter((a) => a.correct).length
        quizState.results = { answered: totalAns, correct: totalOk }
      }
    } else if (
      (active.savedAt || 0) > (lastLocalSavedAtByCourse[quizState.courseKey] || 0) &&
      notifiedDivergentSession[quizState.courseKey] !== active.savedAt
    ) {
      notifiedDivergentSession[quizState.courseKey] = active.savedAt
      showToast(`检测到${active.deviceName || '其他设备'}开启了该题库新一轮练习`, 'neutral', 3500)
    }
  }
  sessionExternalVersion.count += 1
}

export function applyRemoteSessionSnapshot(
  session: SavedQuizSession | null,
  courseKey?: string,
): void {
  if (!sessionState.userId) return
  const map = readAllSavedSessions()
  const target = courseKey || session?.course || ''
  if (session && isValidSession(session)) {
    map[session.course] = session
  } else if (target) {
    delete map[target]
  }
  writeAllSavedSessions(map)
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
  const map = readAllSavedSessions()
  map[quizState.courseKey] = payload
  lastLocalSavedAtByCourse[quizState.courseKey] = savedAt
  writeAllSavedSessions(map)
  sessionExternalVersion.count += 1
  emitLocalMutation(sessionState.userId, 'session', 'session_update', {
    course: quizState.courseKey,
    session: payload,
    saved_at: savedAt,
    device_name: '',
  })
}

export function readSavedSession(courseKey?: string): SavedQuizSession | null {
  const map = readAllSavedSessions()
  if (courseKey) return map[courseKey] || null
  let latest: SavedQuizSession | null = null
  for (const s of Object.values(map)) {
    if (!latest || (s.savedAt || 0) > (latest.savedAt || 0)) latest = s
  }
  return latest
}

function buildChapterLabel(courseKey: string, chapters?: string[]): string {
  const courseObj = coursesState.courses.find((c) => c.key === courseKey)
  const allChapters = chaptersOf(courseObj)
  if (
    !chapters?.length ||
    chapters.includes('all') ||
    (allChapters.length > 0 && chapters.length === allChapters.length)
  ) {
    return '全部章节'
  }
  if (chapters.length === 1) {
    return chapterLabelOf(courseObj, chapters[0])
  }
  return `已选 ${chapters.length} 章`
}

// 仅在至少已答 1 题时返回未完成进度摘要（已答 0 题绝不打扰用户）
export function getCourseResumeSummary(courseKey: string): ResumeSummary | null {
  if (!courseKey) return null
  const saved = readSavedSession(courseKey)
  if (!saved) return null
  const answered = Object.keys(saved.answers || {}).length
  if (answered === 0) return null
  const found = coursesState.courses.find((c) => c.key === saved.course)
  if (coursesState.courses.length > 0 && !found) {
    clearSavedSession(saved.course)
    return null
  }
  return {
    course: saved.course,
    courseName: found?.name || saved.courseName || saved.course,
    answered,
    total: saved.questions.length,
    savedAt: saved.savedAt || Date.now(),
    deviceName: saved.deviceName,
    chapterLabel: buildChapterLabel(saved.course, saved.chapters),
    chapters: saved.chapters ? [...saved.chapters] : ['all'],
    order: saved.order || 'sequential',
  }
}

export function listResumeSummaries(): ResumeSummary[] {
  const map = readAllSavedSessions()
  const list: ResumeSummary[] = []
  for (const courseKey of Object.keys(map)) {
    const summary = getCourseResumeSummary(courseKey)
    if (summary) list.push(summary)
  }
  list.sort((a, b) => b.savedAt - a.savedAt)
  return list
}

export function getResumeSummary(): ResumeSummary | null {
  return listResumeSummaries()[0] || null
}

export function clearSavedSession(courseKey?: string): void {
  if (!sessionState.userId) return
  const target = courseKey || quizState.courseKey
  if (!target) return
  const map = readAllSavedSessions()
  if (target in map) {
    delete map[target]
    writeAllSavedSessions(map)
  } else {
    mirrorLatestToLegacy(sessionState.userId, map)
  }
  sessionExternalVersion.count += 1
  emitLocalMutation(sessionState.userId, 'session', 'session_update', {
    course: target,
    session: null,
    saved_at: Date.now(),
    device_name: '',
  })
}

export function clearAllSavedSessions(): void {
  if (!sessionState.userId) return
  const map = readAllSavedSessions()
  const keys = Object.keys(map)
  try {
    localStorage.removeItem(sessionsMapKey(sessionState.userId))
    localStorage.removeItem(legacySessionKey(sessionState.userId))
  } catch {
    /* ignore */
  }
  sessionExternalVersion.count += 1
  const now = Date.now()
  for (const course of keys) {
    emitLocalMutation(sessionState.userId, 'session', 'session_update', {
      course,
      session: null,
      saved_at: now,
      device_name: '',
    })
  }
}

export function resumeSavedSession(courseKey?: string): boolean {
  const saved = readSavedSession(courseKey)
  if (!saved) return false
  if (
    coursesState.courses.length > 0 &&
    !coursesState.courses.some((c) => c.key === saved.course)
  ) {
    clearSavedSession(saved.course)
    return false
  }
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

// 方案 A：切换至已有作答进度的题库时弹出「继续上次进度 / 重新开始」确认框
export async function openCourseWithPrompt(courseKey: string, router: Router): Promise<void> {
  if (
    router.currentRoute.value.name === 'quiz' &&
    quizState.mode === 'quizMode' &&
    quizState.courseKey === courseKey &&
    quizState.questions.length > 0
  ) {
    return
  }
  const summary = getCourseResumeSummary(courseKey)
  if (summary) {
    coursePromptState.courseKey = courseKey
    coursePromptState.summary = summary
    coursePromptState.open = true
    return
  }
  const ok = await startCourseSession(courseKey, { mode: 'quizMode' })
  if (ok) void router.push({ name: 'quiz', params: { course: courseKey } })
}

export async function startCourseSession(
  courseKey: string,
  opts: {
    mode?: Exclude<QuizMode, 'incorrectReview'>
    chapters?: string[]
    order?: OrderChoice
  } = {},
): Promise<boolean> {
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
      answeredAt: Date.now(),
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
      jumpToQuestion(quizState.index + 1)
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
  if (quizState.mode === 'quizMode') clearSavedSession()
}

export function resetQuizState(): void {
  quizState.questions = []
  quizState.index = 0
  quizState.answers = {}
  quizState.draftSelections = []
  quizState.flagged = {}
  quizState.quickShown = {}
  quizState.quickViewed = {}
  quizState.results = { answered: 0, correct: 0 }
}
