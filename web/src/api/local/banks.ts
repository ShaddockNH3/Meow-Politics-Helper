import type { BankInfo, CustomCourseDetail, Question } from '@/types/quiz'
import {
  type NormalizedBank,
  chapterNamesList,
  countChapterQuestions,
  maxChapterKey,
  normalizeBankObject,
} from './domain'
import { getIncorrectBook, loadCustomBanksMap, normalizeUserId } from './storage'

let builtinIndexCache: BankInfo[] | null = null
const builtinBankCache = new Map<string, NormalizedBank>()

function banksBaseURL(): string {
  const base = import.meta.env.BASE_URL || './'
  return `${base.endsWith('/') ? base : `${base}/`}banks/`
}

export async function fetchBuiltinIndex(): Promise<BankInfo[]> {
  if (builtinIndexCache) return builtinIndexCache
  const res = await fetch(`${banksBaseURL()}index.json`)
  if (!res.ok) {
    throw new Error(`加载内置题库索引失败（${res.status}）`)
  }
  const data = await res.json()
  builtinIndexCache = Array.isArray(data) ? data : []
  return builtinIndexCache
}

export async function fetchBuiltinBank(key: string): Promise<NormalizedBank> {
  const cached = builtinBankCache.get(key)
  if (cached) return cached
  const res = await fetch(`${banksBaseURL()}${encodeURIComponent(key)}.json`)
  if (!res.ok) {
    throw new Error(`加载内置题库 ${key} 失败（${res.status}）`)
  }
  const raw = await res.json()
  const bank = normalizeBankObject(raw, false)
  builtinBankCache.set(key, bank)
  return bank
}

export async function getBankForUser(
  userId: string,
  courseKey: string,
): Promise<NormalizedBank | null> {
  const customMap = loadCustomBanksMap(userId)
  const custom = customMap[courseKey]
  if (custom) {
    return normalizeBankObject(
      {
        key: courseKey,
        name: custom.meta?.course_name || '自定义题库',
        category: '自定义',
        max_chapter: maxChapterKey(custom.chapters),
        chapter_names: custom.meta?.chapter_names || {},
        chapters: custom.chapters || {},
      },
      true,
    )
  }
  const index = await fetchBuiltinIndex()
  if (!index.some((item) => item.key === courseKey)) return null
  return fetchBuiltinBank(courseKey)
}

export async function listCourses(userId?: string): Promise<{ courses: BankInfo[] }> {
  const id = normalizeUserId(userId)
  const builtin = await fetchBuiltinIndex()
  const customMap = loadCustomBanksMap(id)

  const builtinList = builtin.map((item) => ({
    ...item,
    incorrect_count: getIncorrectBook(id, item.key).length,
  }))

  const customList: BankInfo[] = Object.entries(customMap)
    .map(([key, payload]) => {
      const chapters: Record<string, Question[]> = payload?.chapters || {}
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
}

export async function getCourseDetail(userId: string, course: string): Promise<CustomCourseDetail> {
  const id = normalizeUserId(userId)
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
}
