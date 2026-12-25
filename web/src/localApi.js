// 纯前端静态模式适配器（GitHub Pages 部署使用）：
// 与 api.js 暴露完全一致的接口签名，内置题库按需 fetch 静态 JSON，
// 自定义题库、错题本与答题统计均保存在当前浏览器的 localStorage 中。
import { DEFAULT_PROMPT } from './prompt'

export const APP_VERSION = '4.3.0'
export const LOCAL_USER_ID = 'local'

const STORAGE_PREFIX = 'meowStatic:v1:'
const CUSTOM_BANKS_KEY = (userId) => `${STORAGE_PREFIX}${userId}:custom_banks`
const STATS_KEY = (userId) => `${STORAGE_PREFIX}${userId}:stats`
const INCORRECT_KEY = (userId, course) => `${STORAGE_PREFIX}${userId}:incorrect:${course}`
const INCORRECT_INDEX_KEY = (userId) => `${STORAGE_PREFIX}${userId}:incorrect_courses`

let builtinIndexCache = null
const builtinBankCache = new Map()
const reviewSessionCache = new Map()

function readJSON(key, fallback) {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return fallback
    return JSON.parse(raw)
  } catch {
    return fallback
  }
}

function writeJSON(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch (err) {
    throw new Error(`浏览器本地存储空间不足或不可用：${err?.message || '写入失败'}`)
  }
}

function removeKey(key) {
  try {
    localStorage.removeItem(key)
  } catch {
    /* ignore */
  }
}

function banksBaseURL() {
  const base = import.meta.env.BASE_URL || './'
  return `${base.endsWith('/') ? base : `${base}/`}banks/`
}

async function fetchBuiltinIndex() {
  if (builtinIndexCache) return builtinIndexCache
  const res = await fetch(`${banksBaseURL()}index.json`)
  if (!res.ok) {
    throw new Error(`加载内置题库索引失败（${res.status}）`)
  }
  const data = await res.json()
  builtinIndexCache = Array.isArray(data) ? data : []
  return builtinIndexCache
}

async function fetchBuiltinBank(key) {
  if (builtinBankCache.has(key)) return builtinBankCache.get(key)
  const res = await fetch(`${banksBaseURL()}${encodeURIComponent(key)}.json`)
  if (!res.ok) {
    throw new Error(`加载内置题库 ${key} 失败（${res.status}）`)
  }
  const raw = await res.json()
  const bank = normalizeBankObject(raw, false)
  builtinBankCache.set(key, bank)
  return bank
}

function normalizeBankObject(raw, custom) {
  const chapters = {}
  const srcChapters = raw.chapters || {}
  for (const [chKey, list] of Object.entries(srcChapters)) {
    chapters[chKey] = (Array.isArray(list) ? list : []).map((q, idx) => ({
      ...q,
      original_chapter_key: chKey,
      original_index: idx,
    }))
  }
  return {
    key: raw.key,
    name: raw.name,
    category: custom ? '自定义' : raw.category || '内置',
    custom,
    max_chapter: Number.isInteger(raw.max_chapter) ? raw.max_chapter : maxChapterKey(chapters),
    chapter_names: raw.chapter_names || {},
    chapters,
  }
}

function normalizeAnswer(answer) {
  const seen = new Set()
  const letters = []
  for (const ch of String(answer || '').toUpperCase().trim()) {
    if (ch === ' ' || ch === '\t' || ch === ',' || ch === '，' || ch === '、') continue
    if (!seen.has(ch)) {
      seen.add(ch)
      letters.push(ch)
    }
  }
  letters.sort()
  return letters.join('')
}

function isAnswerCorrect(correctAnswer, userAnswer) {
  const want = normalizeAnswer(correctAnswer)
  const got = normalizeAnswer(userAnswer)
  return want !== '' && got === want
}

function answerMatchesOptions(answer, options) {
  if (!answer) return false
  for (const ch of answer) {
    if (!Object.prototype.hasOwnProperty.call(options, ch)) return false
  }
  return true
}

function parseIndex(value) {
  const n = Number.parseInt(String(value || '').trim(), 10)
  return Number.isNaN(n) || n < 0 ? 0 : n
}

function maxChapterKey(chapters) {
  let max = 0
  for (const key of Object.keys(chapters || {})) {
    const n = parseIndex(key)
    if (n > max) max = n
  }
  return max
}

function nextChapterKey(chapters) {
  let max = -1
  for (const key of Object.keys(chapters || {})) {
    const n = Number.parseInt(String(key).trim(), 10)
    if (!Number.isNaN(n) && n > max) max = n
  }
  return String(max + 1)
}

function countChapterQuestions(chapters) {
  let total = 0
  for (const list of Object.values(chapters || {})) {
    total += Array.isArray(list) ? list.length : 0
  }
  return total
}

function chapterNamesList(chapterNamesMap, maxChapter) {
  const entries = Object.keys(chapterNamesMap || {})
  if (!entries.length) return undefined
  const out = new Array(maxChapter + 1).fill('')
  for (let i = 0; i <= maxChapter; i++) {
    const val = String(chapterNamesMap[String(i)] || '').trim()
    if (val) out[i] = val
  }
  return out
}

function resolveChapterLabel(bank, chapterKey) {
  const mapped = bank?.chapter_names?.[chapterKey]
  if (mapped && String(mapped).trim()) return String(mapped).trim()
  if (bank && !bank.custom && bank.max_chapter === 0) return '期末综合'
  return `第 ${parseIndex(chapterKey) + 1} 章`
}

function shuffle(items) {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[items[i], items[j]] = [items[j], items[i]]
  }
  return items
}

function sanitizeCustomKey(value) {
  let key = String(value || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
  if (!key) key = `import_${Math.floor(Date.now() / 1000)}`
  if (!key.startsWith('custom_')) key = `custom_${key}`
  return key
}

function scalarString(value) {
  if (typeof value === 'string') return value
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return ''
}

function normalizeFlexibleOptions(value) {
  const options = {}
  if (Array.isArray(value)) {
    for (let i = 0; i < Math.min(value.length, 5); i++) {
      const text = scalarString(value[i]).trim()
      if (text) options[String.fromCharCode(65 + i)] = text
    }
  } else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      const key = String(k).toUpperCase().trim()
      const text = scalarString(v).trim()
      if (key && text) options[key] = text
    }
  }
  return options
}

function decodeQuestions(text) {
  let parsed
  try {
    parsed = JSON.parse(text)
  } catch (err) {
    throw new Error(`内容不是合法的题库 JSON: ${err.message}`)
  }

  let rawItems = null
  if (Array.isArray(parsed)) {
    rawItems = parsed
  } else if (parsed && typeof parsed === 'object') {
    for (const key of ['questions', 'data', 'items']) {
      if (Array.isArray(parsed[key])) {
        rawItems = parsed[key]
        break
      }
    }
  }
  if (!rawItems || !rawItems.length) {
    throw new Error('未找到可解析的题目对象')
  }

  return rawItems
    .filter((item) => item && typeof item === 'object')
    .map((raw) => ({
      question_number: scalarString(raw.question_number),
      question_type: scalarString(raw.question_type),
      question_text: scalarString(raw.question_text) || scalarString(raw.question),
      correct_answer: scalarString(raw.correct_answer) || scalarString(raw.answer),
      options: normalizeFlexibleOptions(raw.options),
    }))
}

function parseQuestionsJSON(text) {
  let cleaned = String(text || '').trim()
  cleaned = cleaned
    .replace(/^```(?:json|JSON)?/, '')
    .replace(/```$/, '')
    .trim()

  const start = cleaned.indexOf('[')
  const end = cleaned.lastIndexOf(']')
  if (start >= 0 && end > start && !cleaned.startsWith('{')) {
    cleaned = cleaned.slice(start, end + 1)
  }
  return normalizeQuestionList(decodeQuestions(cleaned))
}

function normalizeQuestionList(questions) {
  const cleaned = []
  const seen = new Set()
  for (let i = 0; i < (questions || []).length; i++) {
    const raw = questions[i] || {}
    const questionText = String(raw.question_text || '').trim()
    const correctAnswer = normalizeAnswer(raw.correct_answer)
    if (!questionText || !raw.options || !correctAnswer) continue
    if (seen.has(questionText)) continue
    seen.add(questionText)

    const options = {}
    for (const [k, v] of Object.entries(raw.options || {})) {
      const key = String(k).toUpperCase().trim()
      const val = String(v || '').trim()
      if (key && val) options[key] = val
    }
    if (Object.keys(options).length < 2 || !answerMatchesOptions(correctAnswer, options)) continue

    let questionNumber = String(raw.question_number || '').trim()
    if (!questionNumber) questionNumber = `IMPORT-${String(i + 1).padStart(3, '0')}`

    const rawType = String(raw.question_type || '')
    let questionType = '单选题'
    if (rawType.includes('不定项')) questionType = '不定项'
    else if (rawType.includes('多选') || correctAnswer.length > 1) questionType = '多选题'

    cleaned.push({
      question_number: questionNumber,
      question_type: questionType,
      question_text: questionText,
      options,
      correct_answer: correctAnswer,
    })
  }
  if (!cleaned.length) {
    throw new Error('没有可用题目：请检查题干、至少两个非空选项以及合法答案字段')
  }
  return cleaned
}

function compactChapters(chapters, names) {
  const keys = Object.keys(chapters).sort((a, b) => parseIndex(a) - parseIndex(b))
  const compacted = {}
  const compactedNames = {}
  keys.forEach((oldKey, idx) => {
    const newKey = String(idx)
    compacted[newKey] = chapters[oldKey]
    const label = String(names?.[oldKey] || '').trim()
    if (label) compactedNames[newKey] = label
  })
  return { compacted, compactedNames }
}

function loadCustomBanksMap(userId) {
  const data = readJSON(CUSTOM_BANKS_KEY(userId), {})
  return data && typeof data === 'object' ? data : {}
}

function saveCustomBanksMap(userId, map) {
  writeJSON(CUSTOM_BANKS_KEY(userId), map)
}

function getIncorrectBook(userId, course) {
  const book = readJSON(INCORRECT_KEY(userId, course), [])
  return Array.isArray(book) ? book : []
}

function setIncorrectBook(userId, course, book) {
  writeJSON(INCORRECT_KEY(userId, course), book)
  const courses = new Set(readJSON(INCORRECT_INDEX_KEY(userId), []))
  if (book.length) courses.add(course)
  else courses.delete(course)
  writeJSON(INCORRECT_INDEX_KEY(userId), [...courses])
}

async function getBankForUser(userId, courseKey) {
  const index = await fetchBuiltinIndex()
  if (index.some((item) => item.key === courseKey)) {
    return fetchBuiltinBank(courseKey)
  }
  if (!String(courseKey || '').startsWith('custom_')) {
    return null
  }
  const map = loadCustomBanksMap(userId)
  const payload = map[courseKey]
  if (!payload) return null
  return normalizeBankObject(
    {
      key: courseKey,
      name: payload.meta?.course_name || '自定义题库',
      category: '自定义',
      max_chapter: maxChapterKey(payload.chapters || {}),
      chapter_names: payload.meta?.chapter_names || {},
      chapters: payload.chapters || {},
    },
    true,
  )
}

function selectQuestions(bank, chapterChoices, orderChoice) {
  const choices = Array.isArray(chapterChoices) ? chapterChoices : []
  const selectAll = choices.some((c) => {
    const t = String(c).toLowerCase().trim()
    return t === 'all' || t === '9'
  })

  let chapterKeys = []
  if (selectAll) {
    for (let i = 0; i <= bank.max_chapter; i++) chapterKeys.push(String(i))
  } else {
    const seen = new Set()
    for (const c of choices) {
      const key = String(c).trim()
      if (!/^\d+$/.test(key) || seen.has(key)) continue
      if (Object.prototype.hasOwnProperty.call(bank.chapters, key)) {
        seen.add(key)
        chapterKeys.push(key)
      }
    }
  }

  const selected = []
  for (const key of chapterKeys) {
    const list = bank.chapters[key] || []
    for (const q of list) selected.push(q)
  }
  if (orderChoice === 'random' || orderChoice === '1') {
    shuffle(selected)
  }
  return selected
}

function toOutputQuestions(questions, bank, includeAnswer) {
  return questions.map((q, i) => ({
    quiz_question_id: `quiz_${bank.key}_${q.original_chapter_key}_${q.original_index}`,
    display_number: i + 1,
    course: bank.key,
    original_chapter: q.original_chapter_key,
    chapter_name: resolveChapterLabel(bank, q.original_chapter_key),
    original_question_number: q.question_number,
    question_type: q.question_type,
    question_text: q.question_text,
    options: q.options,
    ...(includeAnswer ? { correct_answer: q.correct_answer } : {}),
  }))
}

function incorrectToOutputQuestions(items, bank, fallbackCourse, includeAnswer) {
  return items.map((item, i) => {
    const courseKey = item.course || fallbackCourse
    return {
      quiz_question_id: `incorrect_${courseKey}_${item.original_chapter}_${item.question_number}_${i}`,
      display_number: i + 1,
      course: courseKey,
      original_chapter: item.original_chapter,
      chapter_name: resolveChapterLabel(bank, item.original_chapter),
      original_question_number: item.question_number,
      question_type: item.question_type,
      question_text: item.question_text,
      options: item.options,
      ...(includeAnswer ? { correct_answer: item.correct_answer } : {}),
    }
  })
}

function parseQuizQuestionID(id) {
  if (!String(id || '').startsWith('quiz_')) {
    throw new Error(`无效的题目ID格式: ${id}`)
  }
  const parts = String(id).slice('quiz_'.length).split('_')
  if (parts.length < 3) {
    throw new Error(`无法从题目ID ${id} 解析课程与章节信息`)
  }
  const courseKey = parts.slice(0, -2).join('_')
  const chapterKey = parts[parts.length - 2]
  const index = Number.parseInt(parts[parts.length - 1], 10)
  if (!courseKey || !chapterKey || Number.isNaN(index) || index < 0) {
    throw new Error(`题目ID ${id} 中的索引不合法`)
  }
  return { courseKey, chapterKey, index }
}

function recordAnswer(userId, courseKey, question, userAnswer, correct) {
  const stats = readJSON(STATS_KEY(userId), {})
  const statKey = `${courseKey}_${question.original_chapter_key}_${question.question_number}`
  const prev = stats[statKey] || {
    course_key: courseKey,
    original_chapter_key: question.original_chapter_key,
    original_question_number: question.question_number,
    correct_count: 0,
    error_count: 0,
  }
  if (correct) prev.correct_count += 1
  else prev.error_count += 1
  prev.last_answered = new Date().toISOString()
  stats[statKey] = prev
  writeJSON(STATS_KEY(userId), stats)

  if (!correct) {
    const book = getIncorrectBook(userId, courseKey)
    const exists = book.some(
      (item) =>
        item.question_text === question.question_text &&
        item.original_chapter === question.original_chapter_key,
    )
    if (!exists) {
      book.push({
        course: courseKey,
        question_number: question.question_number,
        question_type: question.question_type,
        question_text: question.question_text,
        options: question.options,
        correct_answer: question.correct_answer,
        original_chapter: question.original_chapter_key,
        user_answer: normalizeAnswer(userAnswer),
        timestamp: new Date().toISOString(),
      })
      setIncorrectBook(userId, courseKey, book)
    }
  }
}

function deleteIncorrectItem(userId, courseKey, chapterKey, questionNumber) {
  const book = getIncorrectBook(userId, courseKey)
  if (!book.length) return false
  const idx = book.findIndex(
    (item) => item.original_chapter === chapterKey && item.question_number === questionNumber,
  )
  if (idx < 0) return false
  book.splice(idx, 1)
  setIncorrectBook(userId, courseKey, book)
  return true
}

function pruneIncorrectForCourse(userId, courseKey, chapters) {
  const book = getIncorrectBook(userId, courseKey)
  if (!book.length) return
  const existing = new Set()
  for (const [chKey, list] of Object.entries(chapters || {})) {
    for (const q of list || []) {
      existing.add(`${chKey}\0${q.question_number}`)
    }
  }
  const filtered = book.filter((item) =>
    existing.has(`${item.original_chapter}\0${item.question_number}`),
  )
  if (filtered.length !== book.length) {
    setIncorrectBook(userId, courseKey, filtered)
  }
}

const uid = (id) => id || LOCAL_USER_ID

export const localApi = {
  async systemInfo() {
    const pageURL =
      typeof window !== 'undefined' ? window.location.href.split('#')[0] : ''
    return {
      version: APP_VERSION,
      port: '',
      local_url: pageURL,
      lan_urls: [],
      lan_url_count: 0,
      hint: '当前为纯前端静态网页版，直接分享上方网址即可在手机或任意设备上打开刷题，进度自动保存在各自浏览器中。',
      default_prompt: DEFAULT_PROMPT,
    }
  },

  async networkInfo() {
    return localApi.systemInfo()
  },

  async initSession(userId) {
    const id = uid(userId)
    return {
      user_id: id,
      message: '本地浏览器会话已就绪',
      is_new_user: false,
    }
  },

  async clearData(userId) {
    const id = uid(userId)
    removeKey(STATS_KEY(id))
    const courses = readJSON(INCORRECT_INDEX_KEY(id), [])
    for (const course of courses) {
      removeKey(INCORRECT_KEY(id, course))
    }
    removeKey(INCORRECT_INDEX_KEY(id))
    reviewSessionCache.delete(id)
    return { message: '本地错题本与答题统计已清空' }
  },

  async courses(userId) {
    const id = uid(userId)
    const builtin = await fetchBuiltinIndex()
    const customMap = loadCustomBanksMap(id)

    const builtinList = builtin.map((item) => ({
      ...item,
      incorrect_count: getIncorrectBook(id, item.key).length,
    }))

    const customList = Object.entries(customMap)
      .map(([key, payload]) => {
        const chapters = payload?.chapters || {}
        const maxCh = maxChapterKey(chapters)
        return {
          key,
          name: payload?.meta?.course_name || '自定义题库',
          category: '自定义',
          max_chapter: maxCh,
          chapter_names: chapterNamesList(payload?.meta?.chapter_names, maxCh),
          custom: true,
          question_count: countChapterQuestions(chapters),
          incorrect_count: getIncorrectBook(id, key).length,
        }
      })
      .sort((a, b) => a.name.localeCompare(b.name, 'zh-CN') || a.key.localeCompare(b.key))

    return { courses: [...builtinList, ...customList] }
  },

  async courseDetail(userId, course) {
    const id = uid(userId)
    if (!String(course || '').startsWith('custom_')) {
      throw new Error('只能查看或编辑自定义题库')
    }
    const map = loadCustomBanksMap(id)
    const payload = map[course]
    if (!payload) {
      throw new Error('自定义题库不存在')
    }
    return {
      meta: { ...payload.meta, course_key: course },
      chapters: payload.chapters || {},
    }
  },

  async importJSON(payload) {
    const id = uid(payload.user_id)
    const questions = parseQuestionsJSON(payload.json_text)
    const now = new Date().toISOString()
    const customMap = loadCustomBanksMap(id)
    const builtinIndex = await fetchBuiltinIndex()

    let meta
    let chapters = {}
    let courseKey
    let chapterKey

    if (payload.target_mode === 'existing') {
      courseKey = String(payload.target_course || '').trim()
      const existing = customMap[courseKey]
      if (!existing) throw new Error('请选择一个已有的自定义题库')
      meta = { ...existing.meta, chapter_names: { ...(existing.meta?.chapter_names || {}) } }
      chapters = { ...(existing.chapters || {}) }
      chapterKey =
        !String(payload.chapter_key || '').trim() ||
        String(payload.chapter_key).trim().toLowerCase() === 'auto'
          ? nextChapterKey(chapters)
          : String(parseIndex(payload.chapter_key))
      if (Object.prototype.hasOwnProperty.call(chapters, chapterKey)) {
        throw new Error(`章节 ${chapterKey} 已存在，请换一个章节号或留空自动分配新章节`)
      }
    } else {
      const courseName = String(payload.course_name || '').trim() || '自定义题库'
      courseKey = String(payload.course_key || '').trim()
        ? sanitizeCustomKey(payload.course_key)
        : sanitizeCustomKey(courseName)
      const exists =
        Boolean(customMap[courseKey]) || builtinIndex.some((item) => item.key === courseKey)
      if (exists && !String(payload.course_key || '').trim()) {
        courseKey = `${courseKey}_${Math.floor(Date.now() / 1000) % 10000}`
      }
      meta = {
        course_key: courseKey,
        course_name: courseName,
        created_at: now,
        chapter_names: {},
      }
      chapterKey =
        !String(payload.chapter_key || '').trim() ||
        String(payload.chapter_key).trim().toLowerCase() === 'auto'
          ? nextChapterKey(chapters)
          : String(parseIndex(payload.chapter_key))
    }

    const chapterName =
      String(payload.chapter_name || '').trim() || `第 ${parseIndex(chapterKey) + 1} 章`
    chapters[chapterKey] = questions
    meta.chapter_names[chapterKey] = chapterName
    meta.chapter_count = Object.keys(chapters).length
    meta.question_count = countChapterQuestions(chapters)
    meta.updated_at = now
    if (!meta.created_at) meta.created_at = now

    customMap[courseKey] = { meta, chapters }
    saveCustomBanksMap(id, customMap)

    return {
      message: 'JSON 题库已导入到浏览器本地存储',
      course: meta,
      chapter_key: chapterKey,
      questions: questions.length,
    }
  },

  async saveCourse(payload) {
    const id = uid(payload.user_id)
    const courseKey = String(payload.course || '').trim()
    if (!courseKey.startsWith('custom_')) throw new Error('内置题库不支持编辑')
    const courseName = String(payload.course_name || '').trim()
    if (!courseName) throw new Error('题库名称不能为空')

    const rawChapters =
      payload.chapters && Object.keys(payload.chapters).length
        ? payload.chapters
        : payload.questions?.length
          ? { 0: payload.questions }
          : null
    if (!rawChapters) throw new Error('题库至少需要保留一个章节')

    const cleanedChapters = {}
    for (const [key, list] of Object.entries(rawChapters)) {
      try {
        cleanedChapters[String(parseIndex(key))] = normalizeQuestionList(list)
      } catch (err) {
        throw new Error(`章节 ${parseIndex(key) + 1} 校验未通过：${err.message}`)
      }
    }

    const { compacted, compactedNames } = compactChapters(cleanedChapters, payload.chapter_names)
    for (const key of Object.keys(compacted)) {
      if (!compactedNames[key]) compactedNames[key] = `第 ${parseIndex(key) + 1} 章`
    }

    const customMap = loadCustomBanksMap(id)
    const now = new Date().toISOString()
    const meta = {
      course_key: courseKey,
      course_name: courseName,
      chapter_names: compactedNames,
      chapter_count: Object.keys(compacted).length,
      question_count: countChapterQuestions(compacted),
      created_at: customMap[courseKey]?.meta?.created_at || now,
      updated_at: now,
    }

    customMap[courseKey] = { meta, chapters: compacted }
    saveCustomBanksMap(id, customMap)
    pruneIncorrectForCourse(id, courseKey, compacted)

    return {
      message: '题库已保存',
      course: meta,
      questions: meta.question_count,
    }
  },

  async deleteCourse(payload) {
    const id = uid(payload.user_id)
    const courseKey = String(payload.course || '').trim()
    if (!courseKey.startsWith('custom_')) throw new Error('内置题库不能删除')
    const customMap = loadCustomBanksMap(id)
    delete customMap[courseKey]
    saveCustomBanksMap(id, customMap)
    setIncorrectBook(id, courseKey, [])
    return { message: '自定义题库及关联错题记录已清理' }
  },

  async reviewStart(payload) {
    const id = uid(payload.user_id)
    const bank = await getBankForUser(id, payload.course)
    if (!bank) throw new Error(`未知的题库: ${payload.course}`)
    const selected = selectQuestions(bank, payload.chapter_choice, payload.order_choice)
    const questions = toOutputQuestions(selected, bank, true)
    reviewSessionCache.set(id, { questions, index: 0 })
    return {
      message: '速刷模式开始',
      total_questions: questions.length,
      questions,
    }
  },

  async reviewNext(userId) {
    const id = uid(userId)
    const session = reviewSessionCache.get(id)
    if (!session) throw new Error('没有活跃的速刷会话')
    if (session.index >= session.questions.length) {
      return { message: '速刷完成！', quiz_completed: true, question: null }
    }
    const question = session.questions[session.index]
    session.index += 1
    return { quiz_completed: false, question }
  },

  async quizStart(payload) {
    const id = uid(payload.user_id)
    const bank = await getBankForUser(id, payload.course)
    if (!bank) throw new Error(`未知的题库: ${payload.course}`)
    const selected = selectQuestions(bank, payload.chapter_choice, payload.order_choice)
    const questions = toOutputQuestions(selected, bank, false)
    return {
      message: '答题模式开始',
      total_questions: questions.length,
      questions,
    }
  },

  async submitAnswer(payload) {
    const id = uid(payload.user_id)
    const { courseKey, chapterKey, index } = parseQuizQuestionID(payload.quiz_question_id)
    const bank = await getBankForUser(id, courseKey)
    const question = bank?.chapters?.[chapterKey]?.[index]
    if (!question) {
      throw new Error('找不到对应的原始题目（题库可能已被修改或删除）')
    }
    const correct = isAnswerCorrect(question.correct_answer, payload.user_answer)
    recordAnswer(id, courseKey, question, payload.user_answer, correct)
    return {
      message: '答案已记录',
      correct,
      correct_answer: question.correct_answer,
    }
  },

  async incorrectStart(userId, course) {
    const id = uid(userId)
    const bank = await getBankForUser(id, course)
    if (!bank) throw new Error(`未知的题库: ${course}`)
    const book = [...getIncorrectBook(id, course)]
    if (!book.length) {
      return {
        message: '错题簿是空的哦！太棒啦！',
        total_questions: 0,
        questions: [],
      }
    }
    shuffle(book)
    const questions = incorrectToOutputQuestions(book, bank, course, false)
    return {
      message: '错题回顾模式开始',
      total_questions: questions.length,
      questions,
    }
  },

  async incorrectSubmit(payload) {
    const id = uid(payload.user_id)
    let courseKey = String(payload.course || '').trim()
    let chapterKey = String(payload.original_chapter || '').trim()
    let qNumber = String(payload.original_question_number || '').trim()

    if (
      (!courseKey || !chapterKey || !qNumber) &&
      String(payload.quiz_question_id || '').startsWith('incorrect_')
    ) {
      const parts = String(payload.quiz_question_id).slice('incorrect_'.length).split('_')
      if (parts.length >= 4) {
        if (!courseKey) courseKey = parts.slice(0, -3).join('_')
        if (!chapterKey) chapterKey = parts[parts.length - 3]
        if (!qNumber) qNumber = parts[parts.length - 2]
      }
    }
    if (!courseKey) courseKey = 'maogai'

    const book = getIncorrectBook(id, courseKey)
    const foundItem = book.find(
      (item) => item.original_chapter === chapterKey && item.question_number === qNumber,
    )

    let correctAnswer = foundItem?.correct_answer || ''
    if (!correctAnswer) {
      const bank = await getBankForUser(id, courseKey)
      const fallback = (bank?.chapters?.[chapterKey] || []).find(
        (q) => q.question_number === qNumber,
      )
      correctAnswer = fallback?.correct_answer || ''
    }
    if (!correctAnswer) {
      throw new Error('未找到该错题记录')
    }

    const correct = isAnswerCorrect(correctAnswer, payload.user_answer)
    let autoDeleted = false
    if (correct && payload.auto_delete && foundItem) {
      autoDeleted = deleteIncorrectItem(id, courseKey, chapterKey, qNumber)
    }

    return {
      message: '错题回顾判分完成',
      correct,
      correct_answer: correctAnswer,
      auto_deleted: autoDeleted,
    }
  },

  async deleteIncorrect(payload) {
    const id = uid(payload.user_id)
    const courseKey = String(payload.course || '').trim() || 'maogai'
    const bank = await getBankForUser(id, courseKey)
    if (!bank) throw new Error(`未知的题库: ${courseKey}`)
    const deleted = deleteIncorrectItem(
      id,
      courseKey,
      payload.original_chapter,
      payload.original_question_number,
    )
    return { message: deleted ? '已从错题本移除' : '未找到对应错题', deleted }
  },
}
