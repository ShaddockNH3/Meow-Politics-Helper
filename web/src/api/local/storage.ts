import type { BankMeta, IncorrectRecord, Question, QuestionStat } from '@/types/quiz'

export const APP_VERSION = '5.0.0'
export const LOCAL_USER_ID = 'local'

const STORAGE_PREFIX = 'meowStatic:v1:'
const CUSTOM_BANKS_KEY = (userId: string) => `${STORAGE_PREFIX}${userId}:custom_banks`
const STATS_KEY = (userId: string) => `${STORAGE_PREFIX}${userId}:stats`
const INCORRECT_KEY = (userId: string, course: string) =>
  `${STORAGE_PREFIX}${userId}:incorrect:${course}`
const INCORRECT_INDEX_KEY = (userId: string) => `${STORAGE_PREFIX}${userId}:incorrect_courses`

export interface StoredCustomBank {
  meta: BankMeta
  chapters: Record<string, Question[]>
}

export function normalizeUserId(userId?: string): string {
  const id = String(userId || '').trim() || LOCAL_USER_ID
  return id
}

export function readJSON<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return fallback
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

export function writeJSON(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch (err) {
    const msg = err instanceof Error ? err.message : '写入失败'
    throw new Error(`浏览器存储空间不足或不可用：${msg}`)
  }
}

export function removeStorageKey(key: string): void {
  try {
    localStorage.removeItem(key)
  } catch {
    /* ignore */
  }
}

export function loadCustomBanksMap(userId: string): Record<string, StoredCustomBank> {
  return readJSON<Record<string, StoredCustomBank>>(CUSTOM_BANKS_KEY(userId), {})
}

export function saveCustomBanksMap(userId: string, map: Record<string, StoredCustomBank>): void {
  writeJSON(CUSTOM_BANKS_KEY(userId), map)
}

export function loadIncorrectCoursesIndex(userId: string): string[] {
  return readJSON<string[]>(INCORRECT_INDEX_KEY(userId), [])
}

export function getIncorrectBook(userId: string, course: string): IncorrectRecord[] {
  return readJSON<IncorrectRecord[]>(INCORRECT_KEY(userId, course), [])
}

export function setIncorrectBook(userId: string, course: string, items: IncorrectRecord[]): void {
  const courses = new Set(loadIncorrectCoursesIndex(userId))
  if (items.length > 0) {
    writeJSON(INCORRECT_KEY(userId, course), items)
    courses.add(course)
  } else {
    removeStorageKey(INCORRECT_KEY(userId, course))
    courses.delete(course)
  }
  writeJSON(INCORRECT_INDEX_KEY(userId), Array.from(courses))
}

export function loadStatsMap(userId: string): Record<string, QuestionStat> {
  return readJSON<Record<string, QuestionStat>>(STATS_KEY(userId), {})
}

export function saveStatsMap(userId: string, stats: Record<string, QuestionStat>): void {
  writeJSON(STATS_KEY(userId), stats)
}

export function clearUserLocalData(userId: string): void {
  removeStorageKey(STATS_KEY(userId))
  const indexed = loadIncorrectCoursesIndex(userId)
  for (const course of indexed) {
    removeStorageKey(INCORRECT_KEY(userId, course))
  }
  const customKeys = Object.keys(loadCustomBanksMap(userId))
  for (const course of customKeys) {
    removeStorageKey(INCORRECT_KEY(userId, course))
  }
  removeStorageKey(INCORRECT_INDEX_KEY(userId))
}

declare module '@/types/quiz' {
  interface QuestionStat {
    course_key?: string
    original_chapter_key: string
    original_question_number: string
    correct_count: number
    error_count: number
    last_answered: string
  }
}
