// 纯函数领域规则：与 Go internal/biz/model/domain.go 及 dto.go 严格同构
import type { BankInfo, IncorrectRecord, OutputQuestion, Question } from '@/types/quiz'

export interface NormalizedBank {
  key: string
  name: string
  category: string
  custom: boolean
  max_chapter: number
  chapter_names: Record<string, string>
  chapters: Record<string, Question[]>
}

export interface ChapterOption {
  key: string
  name: string
  count?: number
}

export function isMultiChoice(type?: string): boolean {
  const text = String(type || '')
  return text.includes('多选') || text.includes('不定项')
}

export function normalizeAnswer(answer?: string): string {
  const seen = new Set<string>()
  const letters: string[] = []
  for (const ch of String(answer || '')
    .toUpperCase()
    .trim()) {
    if (ch === ' ' || ch === '\t' || ch === ',' || ch === '，' || ch === '、') continue
    if (!seen.has(ch)) {
      seen.add(ch)
      letters.push(ch)
    }
  }
  letters.sort()
  return letters.join('')
}

export function isAnswerCorrect(correctAnswer: string, userAnswer: string): boolean {
  const want = normalizeAnswer(correctAnswer)
  const got = normalizeAnswer(userAnswer)
  return want !== '' && got === want
}

export function answerMatchesOptions(answer: string, options: Record<string, string>): boolean {
  if (!answer) return false
  for (const ch of answer) {
    if (!Object.prototype.hasOwnProperty.call(options, ch)) return false
  }
  return true
}

export function parseIndex(value?: string | number): number {
  const n = Number.parseInt(String(value ?? '').trim(), 10)
  return Number.isNaN(n) || n < 0 ? 0 : n
}

export function maxChapterKey(chapters?: Record<string, unknown>): number {
  let max = 0
  for (const key of Object.keys(chapters || {})) {
    const n = parseIndex(key)
    if (n > max) max = n
  }
  return max
}

export function nextChapterKey(chapters?: Record<string, unknown>): string {
  let max = -1
  for (const key of Object.keys(chapters || {})) {
    const n = Number.parseInt(String(key).trim(), 10)
    if (!Number.isNaN(n) && n > max) max = n
  }
  return String(max + 1)
}

export function countChapterQuestions(chapters?: Record<string, Question[]>): number {
  let total = 0
  for (const list of Object.values(chapters || {})) {
    total += Array.isArray(list) ? list.length : 0
  }
  return total
}

export function chapterNamesList(
  chapterNamesMap: Record<string, string> | undefined,
  maxChapter: number,
): string[] | undefined {
  if (!chapterNamesMap || Object.keys(chapterNamesMap).length === 0) return undefined
  const out = new Array<string>(maxChapter + 1).fill('')
  for (let i = 0; i <= maxChapter; i++) {
    const val = String(chapterNamesMap[String(i)] || '').trim()
    if (val) out[i] = val
  }
  return out
}

export function resolveChapterLabel(
  bank: Pick<NormalizedBank, 'custom' | 'max_chapter' | 'chapter_names'> | null | undefined,
  chapterKey: string,
): string {
  const mapped = bank?.chapter_names?.[chapterKey]
  if (mapped && String(mapped).trim()) return String(mapped).trim()
  if (bank && !bank.custom && bank.max_chapter === 0) return '期末综合'
  return `第 ${parseIndex(chapterKey) + 1} 章`
}

export function chaptersOf(course: BankInfo | null | undefined): ChapterOption[] {
  if (!course) return []
  const max = course.max_chapter ?? 0
  const names = course.chapter_names || []
  const list: ChapterOption[] = []
  for (let i = 0; i <= max; i++) {
    const custom = String(names[i] || '').trim()
    let name = custom
    if (!name) {
      name = course.custom
        ? `第 ${i + 1} 章`
        : max === 0
          ? '期末综合'
          : i === 0
            ? '导论'
            : `第 ${i} 章`
    }
    list.push({ key: String(i), name })
  }
  return list
}

export function chapterLabelOf(
  course: BankInfo | null | undefined,
  chapterKey: string,
  fallbackLabel = '',
): string {
  if (fallbackLabel) return fallbackLabel
  const idx = Number(chapterKey)
  if (course?.chapter_names?.[idx]) return course.chapter_names[idx]
  if (!Number.isNaN(idx)) {
    return course?.custom
      ? `第 ${idx + 1} 章`
      : course?.max_chapter === 0
        ? '期末综合'
        : idx === 0
          ? '导论'
          : `第 ${idx} 章`
  }
  return `章节 ${chapterKey}`
}

export function shuffle<T>(items: T[]): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[items[i], items[j]] = [items[j], items[i]]
  }
  return items
}

export function sanitizeCustomKey(value?: string): string {
  let key = String(value || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
  if (!key) key = `import_${Math.floor(Date.now() / 1000)}`
  if (!key.startsWith('custom_')) key = `custom_${key}`
  return key
}

export function normalizeBankObject(raw: any, custom: boolean): NormalizedBank {
  const chapters: Record<string, Question[]> = {}
  const srcChapters = raw.chapters || {}
  for (const [chKey, list] of Object.entries(srcChapters)) {
    chapters[chKey] = (Array.isArray(list) ? list : []).map((q: Question, idx: number) => ({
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

// 修复 P0-1：移除 c === '9' 误判全选历史分支，仅保留 'all' 作为全选标识
export function selectQuestions(
  bank: NormalizedBank | null | undefined,
  chapterChoices: string[],
  orderChoice: string,
): Question[] {
  if (!bank) return []
  const isSelectAll = (chapterChoices || []).some(
    (choice) =>
      String(choice || '')
        .toLowerCase()
        .trim() === 'all',
  )

  const chapterKeys: string[] = []
  if (isSelectAll) {
    for (let i = 0; i <= bank.max_chapter; i++) {
      chapterKeys.push(String(i))
    }
  } else {
    const seen = new Set<string>()
    for (const rawChoice of chapterChoices || []) {
      const choice = String(rawChoice || '').trim()
      if (!/^\d+$/.test(choice) || seen.has(choice)) continue
      if (Object.prototype.hasOwnProperty.call(bank.chapters, choice)) {
        seen.add(choice)
        chapterKeys.push(choice)
      }
    }
  }

  const selected: Question[] = []
  for (const key of chapterKeys) {
    const items = bank.chapters[key]
    if (Array.isArray(items)) selected.push(...items)
  }
  if (!selected.length) return []
  if (orderChoice === 'random' || orderChoice === '1') {
    shuffle(selected)
  }
  return selected
}

export function parseQuizQuestionID(id: string): {
  courseKey: string
  chapterKey: string
  index: number
} {
  if (!String(id || '').startsWith('quiz_')) {
    throw new Error(`无效的题目ID格式: ${id}`)
  }
  const raw = id.slice('quiz_'.length)
  const parts = raw.split('_')
  if (parts.length < 3) {
    throw new Error(`无法从题目ID ${id} 解析课程与章节信息`)
  }
  const courseKey = parts.slice(0, -2).join('_')
  const chapterKey = parts[parts.length - 2]
  const index = Number.parseInt(parts[parts.length - 1], 10)
  if (Number.isNaN(index) || index < 0 || !courseKey || !chapterKey) {
    throw new Error(`题目ID ${id} 中的索引不合法`)
  }
  return { courseKey, chapterKey, index }
}

export function toOutputQuestions(
  questions: Question[],
  bank: NormalizedBank,
  includeAnswer: boolean,
): OutputQuestion[] {
  return questions.map((q, i) => {
    const chKey = q.original_chapter_key ?? '0'
    const origIdx = q.original_index ?? i
    return {
      quiz_question_id: `quiz_${bank.key}_${chKey}_${origIdx}`,
      display_number: i + 1,
      course: bank.key,
      original_chapter: chKey,
      chapter_name: resolveChapterLabel(bank, chKey),
      original_question_number: q.question_number,
      question_type: q.question_type,
      question_text: q.question_text,
      options: q.options,
      ...(includeAnswer ? { correct_answer: q.correct_answer } : {}),
    }
  })
}

export function incorrectToOutputQuestions(
  items: IncorrectRecord[],
  bank: NormalizedBank,
  fallbackCourse: string,
  includeAnswer: boolean,
): OutputQuestion[] {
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

function scalarString(value: unknown): string {
  if (typeof value === 'string') return value
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return ''
}

function normalizeFlexibleOptions(value: unknown): Record<string, string> {
  const options: Record<string, string> = {}
  if (Array.isArray(value)) {
    for (let i = 0; i < Math.min(value.length, 5); i++) {
      const text = scalarString(value[i]).trim()
      if (text) options[String.fromCharCode(65 + i)] = text
    }
  } else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      const key = String(k).toUpperCase().trim()
      const text = scalarString(v).trim()
      if (key && text) options[key] = text
    }
  }
  return options
}

function decodeQuestions(text: string): Question[] {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    throw new Error(`内容不是合法的题库 JSON: ${msg}`)
  }

  let rawItems: unknown[] | null = null
  if (Array.isArray(parsed)) {
    rawItems = parsed
  } else if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>
    for (const key of ['questions', 'data', 'items']) {
      if (Array.isArray(obj[key])) {
        rawItems = obj[key] as unknown[]
        break
      }
    }
  }
  if (!rawItems || !rawItems.length) {
    throw new Error('未找到可解析的题目对象')
  }

  return rawItems
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((raw) => ({
      question_number: scalarString(raw.question_number),
      question_type: scalarString(raw.question_type),
      question_text: scalarString(raw.question_text) || scalarString(raw.question),
      correct_answer: scalarString(raw.correct_answer) || scalarString(raw.answer),
      options: normalizeFlexibleOptions(raw.options),
    }))
}

export function normalizeQuestionList(questions: Question[]): Question[] {
  const cleaned: Question[] = []
  const seen = new Set<string>()
  for (let i = 0; i < (questions || []).length; i++) {
    const raw = questions[i]
    if (!raw) continue
    const questionText = String(raw.question_text || '').trim()
    const correctAnswer = normalizeAnswer(raw.correct_answer)
    if (!questionText || !raw.options || !correctAnswer) continue
    if (seen.has(questionText)) continue
    seen.add(questionText)

    const options: Record<string, string> = {}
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

export function parseQuestionsJSON(text: string): Question[] {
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

export function compactChapters(
  chapters: Record<string, Question[]>,
  chapterNames: Record<string, string> | undefined,
): { compacted: Record<string, Question[]>; compactedNames: Record<string, string> } {
  const keys = Object.keys(chapters).sort((a, b) => parseIndex(a) - parseIndex(b))
  const compacted: Record<string, Question[]> = {}
  const compactedNames: Record<string, string> = {}
  keys.forEach((oldKey, newIdx) => {
    const newKey = String(newIdx)
    compacted[newKey] = chapters[oldKey]
    const rawName = String(chapterNames?.[oldKey] || '').trim()
    if (rawName) compactedNames[newKey] = rawName
  })
  return { compacted, compactedNames }
}
