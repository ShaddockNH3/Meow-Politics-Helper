import { emitLocalMutation } from '@/sync/bus'
import type {
  DeleteIncorrectPayload,
  IncorrectListItem,
  ListIncorrectResponse,
  MessageResponse,
  Question,
  StartModePayload,
  StartQuestionsResponse,
  SubmitAnswerPayload,
  SubmitAnswerResponse,
  SubmitIncorrectPayload,
} from '@/types/quiz'
import { fetchBuiltinIndex, getBankForUser } from './banks'
import {
  incorrectToOutputQuestions,
  isAnswerCorrect,
  normalizeAnswer,
  parseQuizQuestionID,
  resolveChapterLabel,
  selectQuestions,
  shuffle,
  toOutputQuestions,
} from './domain'
import {
  getIncorrectBook,
  loadCustomBanksMap,
  loadStatsMap,
  normalizeUserId,
  saveStatsMap,
  setIncorrectBook,
} from './storage'

function recordAnswer(
  userId: string,
  courseKey: string,
  q: Question,
  userAnswer: string,
  correct: boolean,
): void {
  const chKey = q.original_chapter_key ?? '0'
  const stats = loadStatsMap(userId)
  const statKey = `${courseKey}_${chKey}_${q.question_number}`
  const legacyKey = `${chKey}_${q.question_number}`
  const entry = stats[statKey] ||
    (stats[legacyKey] && !stats[legacyKey].course_key ? stats[legacyKey] : null) || {
      course_key: courseKey,
      original_chapter_key: chKey,
      original_question_number: q.question_number,
      correct_count: 0,
      error_count: 0,
      last_answered: '',
    }
  if (stats[legacyKey] && !stats[legacyKey].course_key) {
    delete stats[legacyKey]
  }
  entry.course_key = courseKey
  entry.original_chapter_key = chKey
  entry.original_question_number = q.question_number
  if (correct) entry.correct_count += 1
  else entry.error_count += 1
  const nowIso = new Date().toISOString()
  entry.last_answered = nowIso
  stats[statKey] = entry
  saveStatsMap(userId, stats)

  emitLocalMutation(userId, 'stats', 'stat_delta', {
    course: courseKey,
    chapter: chKey,
    question_number: q.question_number,
    correct_delta: correct ? 1 : 0,
    error_delta: correct ? 0 : 1,
    last_answered: nowIso,
  })

  if (!correct) {
    const book = getIncorrectBook(userId, courseKey)
    const exists = book.some(
      (item) => item.question_text === q.question_text && item.original_chapter === chKey,
    )
    if (!exists) {
      const rec = {
        course: courseKey,
        question_number: q.question_number,
        question_type: q.question_type,
        question_text: q.question_text,
        options: q.options,
        correct_answer: q.correct_answer,
        original_chapter: chKey,
        user_answer: normalizeAnswer(userAnswer),
        timestamp: nowIso,
      }
      book.push(rec)
      setIncorrectBook(userId, courseKey, book)
      emitLocalMutation(userId, 'incorrect', 'incorrect_upsert', {
        course: courseKey,
        record: rec,
        updated_at: Date.now(),
      })
    }
  }
}

export function deleteIncorrectItem(
  userId: string,
  courseKey: string,
  chapterKey: string,
  questionNumber: string,
): boolean {
  const book = getIncorrectBook(userId, courseKey)
  if (!book.length) return false
  let removed = false
  const next = book.filter((item) => {
    if (
      !removed &&
      item.original_chapter === chapterKey &&
      item.question_number === questionNumber
    ) {
      removed = true
      return false
    }
    return true
  })
  if (removed) {
    setIncorrectBook(userId, courseKey, next)
    emitLocalMutation(userId, 'incorrect', 'incorrect_delete', {
      course: courseKey,
      original_chapter: chapterKey,
      question_number: questionNumber,
      deleted_at: Date.now(),
    })
  }
  return removed
}

export async function reviewStart(payload: StartModePayload): Promise<StartQuestionsResponse> {
  const id = normalizeUserId(payload.user_id)
  const bank = await getBankForUser(id, payload.course)
  if (!bank) throw new Error(`未知的题库: ${payload.course}`)
  const selected = selectQuestions(bank, payload.chapter_choice, payload.order_choice)
  const questions = toOutputQuestions(selected, bank, true)
  return {
    message: '速刷模式开始',
    total_questions: questions.length,
    questions,
  }
}

export async function quizStart(payload: StartModePayload): Promise<StartQuestionsResponse> {
  const id = normalizeUserId(payload.user_id)
  const bank = await getBankForUser(id, payload.course)
  if (!bank) throw new Error(`未知的题库: ${payload.course}`)
  const selected = selectQuestions(bank, payload.chapter_choice, payload.order_choice)
  const questions = toOutputQuestions(selected, bank, false)
  return {
    message: '答题模式开始',
    total_questions: questions.length,
    questions,
  }
}

export async function submitAnswer(payload: SubmitAnswerPayload): Promise<SubmitAnswerResponse> {
  const id = normalizeUserId(payload.user_id)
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
}

export async function listIncorrect(
  userId: string,
  course?: string,
): Promise<ListIncorrectResponse> {
  const id = normalizeUserId(userId)
  const filter = String(course || '').trim()
  const collected: { ts: number; item: IncorrectListItem }[] = []

  const bankEntries: Array<{ key: string; name: string }> = []
  if (filter) {
    const bank = await getBankForUser(id, filter)
    if (!bank) throw new Error(`未知的题库: ${filter}`)
    bankEntries.push({ key: bank.key, name: bank.name })
  } else {
    const builtin = await fetchBuiltinIndex()
    for (const item of builtin) {
      bankEntries.push({ key: item.key, name: item.name })
    }
    const customMap = loadCustomBanksMap(id)
    for (const [key, payload] of Object.entries(customMap)) {
      bankEntries.push({ key, name: payload?.meta?.course_name || '自定义题库' })
    }
  }

  for (const entry of bankEntries) {
    const book = getIncorrectBook(id, entry.key)
    if (!book.length) continue
    const bank = await getBankForUser(id, entry.key)
    for (const rec of book) {
      const ts = rec.timestamp ? Date.parse(rec.timestamp) || 0 : 0
      collected.push({
        ts,
        item: {
          course: rec.course || entry.key,
          course_name: entry.name,
          original_chapter: rec.original_chapter,
          chapter_name: resolveChapterLabel(bank, rec.original_chapter),
          question_number: rec.question_number,
          question_type: rec.question_type,
          question_text: rec.question_text,
          options: rec.options,
          correct_answer: rec.correct_answer,
          user_answer: rec.user_answer,
          timestamp: rec.timestamp,
        },
      })
    }
  }

  collected.sort((a, b) => b.ts - a.ts)
  const items = collected.map((x) => x.item)
  return { items, total: items.length }
}

export async function incorrectStart(
  userId: string,
  course: string,
): Promise<StartQuestionsResponse> {
  const id = normalizeUserId(userId)
  const bank = await getBankForUser(id, course)
  if (!bank) throw new Error(`未知的题库: ${course}`)
  const book = [...getIncorrectBook(id, course)]
  if (!book.length) {
    return {
      message: '当前课程暂无错题',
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
}

export async function incorrectSubmit(
  payload: SubmitIncorrectPayload,
): Promise<SubmitAnswerResponse> {
  const id = normalizeUserId(payload.user_id)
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
    const fallback = (bank?.chapters?.[chapterKey] || []).find((q) => q.question_number === qNumber)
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
}

export async function deleteIncorrect(payload: DeleteIncorrectPayload): Promise<MessageResponse> {
  const id = normalizeUserId(payload.user_id)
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
}
