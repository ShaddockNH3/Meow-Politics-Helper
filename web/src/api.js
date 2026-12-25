import { LOCAL_USER_ID, localApi } from './localApi'

export const IS_STATIC_MODE = import.meta.env.VITE_STATIC_MODE === 'true'
export { LOCAL_USER_ID }

const BASE = ''

async function request(path, { method = 'GET', body } = {}) {
  let res
  try {
    res = await fetch(BASE + path, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    })
  } catch {
    throw new Error('无法连接本地服务，请确认喵喵学习小助手仍在运行')
  }
  const text = await res.text()
  let data = null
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
  return data
}

const post = (path, body) => request(path, { method: 'POST', body })

const httpApi = {
  systemInfo: () => request('/api/system/info'),
  networkInfo: () => request('/api/system/info'),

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
  reviewNext: (userId) => post('/api/review/next', { user_id: userId }),

  quizStart: (payload) => post('/api/quiz/start', payload),
  submitAnswer: (payload) => post('/api/quiz/submit', payload),

  incorrectStart: (userId, course) => post('/api/incorrect/start', { user_id: userId, course }),
  incorrectSubmit: (payload) => post('/api/incorrect/submit', payload),
  deleteIncorrect: (payload) => post('/api/incorrect/delete', payload),
}

export const api = IS_STATIC_MODE ? localApi : httpApi
