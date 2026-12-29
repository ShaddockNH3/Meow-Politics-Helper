import type { ApiClient } from '@/types/quiz'

const BASE = ''

async function request<T>(
  path: string,
  opts: { method?: string; body?: unknown } = {},
): Promise<T> {
  let res: Response
  try {
    res = await fetch(BASE + path, {
      method: opts.method || 'GET',
      headers: opts.body ? { 'Content-Type': 'application/json' } : undefined,
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    })
  } catch {
    throw new Error('无法连接本地服务，请确认喵喵学习小助手仍在运行')
  }
  const text = await res.text()
  let data: any = null
  if (text) {
    try {
      data = JSON.parse(text)
    } catch {
      data = { raw: text }
    }
  }
  if (!res.ok) {
    const message = (data && (data.error || data.message)) || `请求失败（${res.status}）`
    throw new Error(message)
  }
  return data as T
}

const post = <T>(path: string, body: unknown) => request<T>(path, { method: 'POST', body })

export const httpApi: ApiClient = {
  systemInfo: () => request('/api/system/info'),
  initSession: (userId) => post('/api/session/init', { user_id: userId }),
  clearData: (userId) => post('/api/user/data/clear', { user_id: userId }),
  courses: (userId) => request(`/api/courses?user_id=${encodeURIComponent(userId || '')}`),
  courseDetail: (userId, course) =>
    request(
      `/api/courses/custom/detail?user_id=${encodeURIComponent(userId)}&course=${encodeURIComponent(course)}`,
    ),
  importJSON: (payload) => post('/api/courses/import-json', payload),
  saveCourse: (payload) => post('/api/courses/custom/save', payload),
  deleteCourse: (payload) => post('/api/courses/custom/delete', payload),
  reviewStart: (payload) => post('/api/review/start', payload),
  quizStart: (payload) => post('/api/quiz/start', payload),
  submitAnswer: (payload) => post('/api/quiz/submit', payload),
  listIncorrect: (userId, course) => {
    const qs = new URLSearchParams({ user_id: userId })
    if (course) qs.set('course', course)
    return request(`/api/incorrect/list?${qs.toString()}`)
  },
  incorrectStart: (userId, course) => post('/api/incorrect/start', { user_id: userId, course }),
  incorrectSubmit: (payload) => post('/api/incorrect/submit', payload),
  deleteIncorrect: (payload) => post('/api/incorrect/delete', payload),
}
