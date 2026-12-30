import { emitLocalMutation } from '@/sync/bus'
import type {
  BankMeta,
  DeleteCoursePayload,
  ImportJSONPayload,
  ImportJSONResponse,
  MessageResponse,
  Question,
  SaveCoursePayload,
  SaveCourseResponse,
} from '@/types/quiz'
import { fetchBuiltinIndex } from './banks'
import {
  compactChapters,
  countChapterQuestions,
  nextChapterKey,
  normalizeQuestionList,
  parseIndex,
  parseQuestionsJSON,
  sanitizeCustomKey,
} from './domain'
import {
  getIncorrectBook,
  loadCustomBanksMap,
  normalizeUserId,
  saveCustomBanksMap,
  setIncorrectBook,
} from './storage'

function pruneIncorrectForCourse(
  userId: string,
  courseKey: string,
  chapters: Record<string, Question[]>,
): void {
  const book = getIncorrectBook(userId, courseKey)
  if (!book.length) return
  const existing = new Set<string>()
  for (const [chKey, list] of Object.entries(chapters)) {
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

export async function importJSON(payload: ImportJSONPayload): Promise<ImportJSONResponse> {
  const id = normalizeUserId(payload.user_id)
  const questions = parseQuestionsJSON(payload.json_text)
  const now = new Date().toISOString()
  const customMap = loadCustomBanksMap(id)
  const builtinIndex = await fetchBuiltinIndex()

  let meta: BankMeta
  let chapters: Record<string, Question[]> = {}
  let courseKey: string
  let chapterKey: string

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
      chapter_count: 0,
      question_count: 0,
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
  meta.chapter_names = meta.chapter_names || {}
  meta.chapter_names[chapterKey] = chapterName
  meta.chapter_count = Object.keys(chapters).length
  meta.question_count = countChapterQuestions(chapters)
  meta.updated_at = now
  if (!meta.created_at) meta.created_at = now

  customMap[courseKey] = { meta, chapters }
  saveCustomBanksMap(id, customMap)
  emitLocalMutation(id, 'custom_bank', 'bank_upsert', {
    course_key: courseKey,
    meta,
    chapters,
    updated_at: Date.parse(meta.updated_at || now) || Date.now(),
  })

  return {
    message: '题库已导入',
    course: meta,
    chapter_key: chapterKey,
    questions: questions.length,
  }
}

export async function saveCourse(payload: SaveCoursePayload): Promise<SaveCourseResponse> {
  const id = normalizeUserId(payload.user_id)
  const courseKey = String(payload.course || '').trim()
  if (!courseKey.startsWith('custom_')) throw new Error('内置题库不支持编辑')
  const courseName = String(payload.course_name || '').trim()
  if (!courseName) throw new Error('题库名称不能为空')

  if (!payload.chapters || !Object.keys(payload.chapters).length) {
    throw new Error('题库至少需要保留一个章节')
  }

  const cleanedChapters: Record<string, Question[]> = {}
  for (const [key, list] of Object.entries(payload.chapters)) {
    try {
      cleanedChapters[String(parseIndex(key))] = normalizeQuestionList(list)
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      throw new Error(`章节 ${parseIndex(key) + 1} 校验未通过：${msg}`)
    }
  }

  const { compacted, compactedNames } = compactChapters(cleanedChapters, payload.chapter_names)
  for (const key of Object.keys(compacted)) {
    if (!compactedNames[key]) compactedNames[key] = `第 ${parseIndex(key) + 1} 章`
  }

  const customMap = loadCustomBanksMap(id)
  const prevUpdatedAt = Date.parse(customMap[courseKey]?.meta?.updated_at || '') || 0
  const now = new Date().toISOString()
  const meta: BankMeta = {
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
  emitLocalMutation(id, 'custom_bank', 'bank_upsert', {
    course_key: courseKey,
    meta,
    chapters: compacted,
    updated_at: Date.parse(now) || Date.now(),
    base_updated_at: prevUpdatedAt || undefined,
  })

  return {
    message: '题库已保存',
    course: meta,
    questions: meta.question_count,
  }
}

export async function deleteCourse(payload: DeleteCoursePayload): Promise<MessageResponse> {
  const id = normalizeUserId(payload.user_id)
  const courseKey = String(payload.course || '').trim()
  if (!courseKey.startsWith('custom_')) throw new Error('内置题库不能删除')
  const customMap = loadCustomBanksMap(id)
  delete customMap[courseKey]
  saveCustomBanksMap(id, customMap)
  setIncorrectBook(id, courseKey, [])
  emitLocalMutation(id, 'custom_bank', 'bank_delete', {
    course_key: courseKey,
    deleted_at: Date.now(),
  })
  return { message: '自定义题库及关联错题记录已移除' }
}
