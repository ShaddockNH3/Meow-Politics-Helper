import { reactive, computed } from 'vue'
import { api } from '../api'

export const MODES = [
  {
    key: 'quickReview',
    name: '速刷模式',
    desc: '题干与标准答案同屏展示，考前冲刺高效过题',
    icon: 'zap',
    tagType: 'warning',
  },
  {
    key: 'quizMode',
    name: '答题模式',
    desc: '沉浸式闭卷自测，服务端判分并自动沉淀错题本',
    icon: 'pen',
    tagType: 'primary',
  },
  {
    key: 'incorrectReview',
    name: '错题回顾',
    desc: '专攻薄弱错题，支持答对后自动移出错题本',
    icon: 'rotate',
    tagType: 'error',
  },
]

const VALID_VIEWS = new Set([
  'home',
  'setup',
  'quiz',
  'result',
  'import',
  'banks',
  'bankEditor',
  'network',
  'guide',
  'shortcuts',
  'settings',
])

export function isMultiChoice(type) {
  const text = String(type || '')
  return text.includes('多选') || text.includes('不定项')
}

const USER_KEY = 'quizAppUserId'
const THEME_KEY = 'quizAppTheme'
const autoDeleteKey = (id) => `quizAppAutoDeleteIncorrect:${id}`
const sessionKey = (id) => `quizAppSession:v43:${id}`

function initialDark() {
  try {
    const saved = localStorage.getItem(THEME_KEY)
    if (saved === 'dark') return true
    if (saved === 'light') return false
    return window.matchMedia?.('(prefers-color-scheme: dark)')?.matches || false
  } catch {
    return false
  }
}

export const state = reactive({
  darkMode: initialDark(),
  userId: localStorage.getItem(USER_KEY) || '',
  view: 'home',
  stack: [],

  courses: [],
  selectedCourse: '',
  mode: '',
  selectedChapters: [],
  order: 'sequential',
  autoDeleteIncorrect: true,

  questions: [],
  index: 0,
  // answers: { [questionIndex]: { selections: string[], submitted: bool, correct: bool|null, correctAnswer: string, autoDeleted?: bool } }
  answers: {},
  draftSelections: [],
  submittingAnswer: false,
  results: { answered: 0, correct: 0 },

  loading: false,
  loadingText: '',
  error: '',

  networkInfo: null,
  bankDraft: '',
  canResume: false,
})

function syncThemeMeta(dark) {
  const meta = document.querySelector('meta[name="theme-color"]')
  if (meta) meta.setAttribute('content', dark ? '#171412' : '#D97736')
}
syncThemeMeta(state.darkMode)

export function toggleDarkMode() {
  state.darkMode = !state.darkMode
  syncThemeMeta(state.darkMode)
  try {
    localStorage.setItem(THEME_KEY, state.darkMode ? 'dark' : 'light')
  } catch {
    /* ignore */
  }
}

export const currentCourse = computed(
  () => state.courses.find((c) => c.key === state.selectedCourse) || null,
)
export const currentQuestion = computed(() => state.questions[state.index] || null)
export const currentAnswerRecord = computed(() => state.answers[state.index] || null)
export const totalQuestions = computed(() => state.questions.length)
export const modeInfo = computed(() => MODES.find((m) => m.key === state.mode) || null)
export const isLastQuestion = computed(() => state.index >= state.questions.length - 1)
export const progressPercent = computed(() =>
  state.questions.length ? Math.round(((state.index + 1) / state.questions.length) * 100) : 0,
)
export const accuracy = computed(() =>
  state.results.answered ? Math.round((state.results.correct / state.results.answered) * 100) : 0,
)

export function chaptersOf(course) {
  if (!course) return []
  const max = course.max_chapter ?? 0
  const names = course.chapter_names || []
  const list = []
  for (let i = 0; i <= max; i++) {
    const custom = String(names[i] || '').trim()
    let name = custom
    if (!name) {
      name = course.custom ? `第 ${i + 1} 章` : max === 0 ? '期末综合' : i === 0 ? '导论' : `第 ${i} 章`
    }
    list.push({ key: String(i), name })
  }
  return list
}

export function chapterLabelOf(course, chapterKey, fallbackLabel = '') {
  if (fallbackLabel) return fallbackLabel
  const idx = Number(chapterKey)
  if (course?.chapter_names?.[idx]) return course.chapter_names[idx]
  if (!Number.isNaN(idx)) {
    return course?.custom ? `第 ${idx + 1} 章` : idx === 0 ? '导论' : `第 ${idx} 章`
  }
  return `章节 ${chapterKey}`
}

export const chapters = computed(() => chaptersOf(currentCourse.value))

// ==================== 轻量 Hash 路由同步 ====================
let suppressHashSync = false

function updateHash(view) {
  if (typeof window === 'undefined') return
  const target = `#/${view}`
  if (window.location.hash !== target) {
    suppressHashSync = true
    window.history.pushState(null, '', target)
    setTimeout(() => {
      suppressHashSync = false
    }, 0)
  }
}

export function setView(view, { push = true, syncHash = true } = {}) {
  const next = VALID_VIEWS.has(view) ? view : 'home'
  if (push && state.view !== next) {
    state.stack.push(state.view)
  }
  state.error = ''
  state.view = next
  if (syncHash) updateHash(next)
}

export function goBack() {
  state.error = ''
  const prev = state.stack.pop() || 'home'
  setView(prev, { push: false })
}

export function initRouterSync() {
  if (typeof window === 'undefined') return
  const applyFromHash = () => {
    if (suppressHashSync || !state.userId) return
    const raw = window.location.hash.replace(/^#\/?/, '').trim()
    if (!raw || !VALID_VIEWS.has(raw)) return
    if (raw === 'quiz' && !state.questions.length) {
      if (!resumeQuiz()) setView('home', { push: false })
      return
    }
    if ((raw === 'result' && !state.questions.length) || (raw === 'bankEditor' && !state.bankDraft)) {
      setView('home', { push: false })
      return
    }
    if (raw !== state.view) {
      setView(raw, { push: false, syncHash: false })
    }
  }
  window.addEventListener('popstate', applyFromHash)
  applyFromHash()
}

export function setError(message) {
  state.error = message || ''
}

function loadAutoDelete() {
  try {
    const stored = localStorage.getItem(autoDeleteKey(state.userId))
    return stored === null ? true : stored === '1'
  } catch {
    return true
  }
}

export function toggleAutoDelete(val) {
  state.autoDeleteIncorrect = typeof val === 'boolean' ? val : !state.autoDeleteIncorrect
  try {
    const key = autoDeleteKey(state.userId)
    if (state.autoDeleteIncorrect) localStorage.setItem(key, '1')
    else localStorage.setItem(key, '0')
  } catch {
    /* ignore */
  }
}

async function withLoading(text, fn) {
  state.loading = true
  state.loadingText = text
  state.error = ''
  try {
    return await fn()
  } finally {
    state.loading = false
    state.loadingText = ''
  }
}

export async function login(userId) {
  const id = String(userId || '').trim()
  if (!id) throw new Error('请输入用户 ID')
  if (!/^[A-Za-z0-9_-]{1,50}$/.test(id)) {
    throw new Error('用户 ID 需为 1–50 位字母、数字、下划线或短横线')
  }
  await withLoading('正在唤醒喵喵学习空间…', async () => {
    await api.initSession(id)
    state.userId = id
    localStorage.setItem(USER_KEY, id)
    state.autoDeleteIncorrect = loadAutoDelete()
    await refreshCourses()
  })
  setView('home', { push: false })
}

export function logout() {
  state.userId = ''
  state.courses = []
  state.selectedCourse = ''
  state.questions = []
  state.answers = {}
  state.draftSelections = []
  state.stack = []
  localStorage.removeItem(USER_KEY)
  state.view = 'home'
  updateHash('home')
}

export async function refreshCourses() {
  if (!state.userId) return
  const data = await api.courses(state.userId)
  state.courses = data.courses || []
  if (!state.courses.some((c) => c.key === state.selectedCourse)) {
    const preferred = state.courses.find((c) => c.key === 'maogai')
    state.selectedCourse = preferred?.key || state.courses[0]?.key || ''
  }
  detectResume()
}

function readSession() {
  if (!state.userId) return null
  const raw = localStorage.getItem(sessionKey(state.userId))
  if (!raw) return null
  try {
    return JSON.parse(raw)
  } catch {
    return null
  }
}

export function detectResume() {
  const saved = readSession()
  state.canResume = Boolean(saved && saved.questions?.length)
  return saved
}

export function resumeQuiz() {
  const saved = readSession()
  if (!saved || !saved.questions?.length) {
    state.canResume = false
    return false
  }
  state.mode = 'quizMode'
  state.selectedCourse = saved.course || state.selectedCourse
  state.questions = saved.questions
  state.answers = saved.answers || {}
  state.results = saved.results || { answered: 0, correct: 0 }
  const targetIdx = Math.min(Math.max(saved.index || 0, 0), saved.questions.length - 1)
  state.index = targetIdx
  state.draftSelections = state.answers[targetIdx]?.selections ? [...state.answers[targetIdx].selections] : []
  setView('quiz')
  return true
}

function saveSession() {
  if (state.mode !== 'quizMode' || !state.questions.length) return
  try {
    localStorage.setItem(
      sessionKey(state.userId),
      JSON.stringify({
        course: state.selectedCourse,
        questions: state.questions,
        index: state.index,
        answers: state.answers,
        results: state.results,
        savedAt: Date.now(),
      }),
    )
    state.canResume = true
  } catch {
    /* ignore quota errors */
  }
}

export function clearSession() {
  localStorage.removeItem(sessionKey(state.userId))
  state.canResume = false
}

export function selectCourse(key) {
  state.selectedCourse = key
  state.selectedChapters = []
}

export function chooseMode(mode) {
  state.mode = mode
  state.selectedChapters = []
  state.order = 'sequential'
  if (mode === 'incorrectReview') {
    state.autoDeleteIncorrect = loadAutoDelete()
  }
  setView('setup')
}

export function selectAllChapters() {
  const all = chapters.value.map((c) => c.key)
  state.selectedChapters = state.selectedChapters.length === all.length ? [] : all
}

export async function startMode() {
  if (!state.selectedCourse) throw new Error('请先选择一门课程题库')
  if (state.mode !== 'incorrectReview' && state.selectedChapters.length === 0) {
    throw new Error('请至少选择一个章节')
  }
  const payload = {
    user_id: state.userId,
    course: state.selectedCourse,
    chapter_choice: state.selectedChapters.length ? state.selectedChapters : ['all'],
    order_choice: state.order,
  }

  await withLoading('猫猫正在为你整理题目…', async () => {
    let data
    if (state.mode === 'incorrectReview') {
      data = await api.incorrectStart(state.userId, state.selectedCourse)
    } else if (state.mode === 'quickReview') {
      data = await api.reviewStart(payload)
    } else {
      data = await api.quizStart(payload)
    }
    const questions = data.questions || []
    if (!questions.length) {
      throw new Error(data.message || '所选范围暂无可用题目')
    }
    state.questions = questions
    state.index = 0
    state.answers = {}
    state.draftSelections = []
    state.results = { answered: 0, correct: 0 }
    if (state.mode === 'quizMode') saveSession()
    setView('quiz')
  })
}

export function pickOption(key) {
  if (state.mode === 'quickReview' || state.submittingAnswer) return
  if (currentAnswerRecord.value?.submitted) return
  const question = currentQuestion.value
  if (!question) return

  if (isMultiChoice(question.question_type)) {
    const i = state.draftSelections.indexOf(key)
    if (i >= 0) state.draftSelections.splice(i, 1)
    else state.draftSelections.push(key)
    state.draftSelections.sort()
  } else {
    state.draftSelections = [key]
  }
}

export async function submitAnswer() {
  const question = currentQuestion.value
  if (!question || state.submittingAnswer) return
  if (currentAnswerRecord.value?.submitted) return
  if (!state.draftSelections.length) throw new Error('请先选择至少一个选项')

  const userAnswer = [...state.draftSelections].sort().join('')
  state.submittingAnswer = true
  try {
    let resp
    if (state.mode === 'quizMode') {
      resp = await api.submitAnswer({
        user_id: state.userId,
        quiz_question_id: question.quiz_question_id,
        user_answer: userAnswer,
      })
    } else if (state.mode === 'incorrectReview') {
      resp = await api.incorrectSubmit({
        user_id: state.userId,
        course: question.course || state.selectedCourse,
        quiz_question_id: question.quiz_question_id,
        original_chapter: question.original_chapter,
        original_question_number: question.original_question_number,
        user_answer: userAnswer,
        auto_delete: state.autoDeleteIncorrect,
      })
    }

    const correct = Boolean(resp?.correct)
    const correctAnswer = resp?.correct_answer || question.correct_answer || ''

    state.answers[state.index] = {
      selections: [...state.draftSelections],
      submitted: true,
      correct,
      correctAnswer,
      autoDeleted: Boolean(resp?.auto_deleted),
    }
    state.results.answered += 1
    if (correct) state.results.correct += 1

    if (state.mode === 'quizMode') {
      saveSession()
    }
  } finally {
    state.submittingAnswer = false
  }
}

function moveToQuestion(targetIndex) {
  if (targetIndex < 0 || targetIndex >= state.questions.length) return
  state.index = targetIndex
  const existing = state.answers[targetIndex]
  state.draftSelections = existing?.selections ? [...existing.selections] : []
  if (state.mode === 'quizMode') saveSession()
}

export function nextQuestion() {
  if (state.index < state.questions.length - 1) {
    moveToQuestion(state.index + 1)
  } else {
    finish()
  }
}

export function prevQuestion() {
  if (state.index > 0) {
    moveToQuestion(state.index - 1)
  }
}

export function jumpToQuestion(index) {
  moveToQuestion(index)
}

export function finish() {
  if (state.mode === 'quizMode') clearSession()
  setView('result')
}

export async function loadNetworkInfo() {
  state.networkInfo = await api.systemInfo()
}

export async function clearUserData() {
  await api.clearData(state.userId)
  clearSession()
  state.results = { answered: 0, correct: 0 }
  await refreshCourses()
}

export function resetForHome() {
  state.stack = []
  state.questions = []
  state.answers = {}
  state.draftSelections = []
  state.index = 0
  setView('home', { push: false })
}

export function builtinCourseList() {
  return state.courses.filter((c) => !c.custom)
}

export function customCourseList() {
  return state.courses.filter((c) => c.custom)
}
