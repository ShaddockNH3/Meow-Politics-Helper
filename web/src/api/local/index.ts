import { DEFAULT_PROMPT } from '@/constants/prompt'
import { emitLocalMutation } from '@/sync/bus'
import type { ApiClient } from '@/types/quiz'
import { getCourseDetail, listCourses } from './banks'
import { deleteCourse, importJSON, saveCourse } from './importer'
import {
  deleteIncorrect,
  incorrectStart,
  incorrectSubmit,
  listIncorrect,
  quizStart,
  reviewStart,
  submitAnswer,
} from './quiz'
import { APP_VERSION, LOCAL_USER_ID, clearUserLocalData, normalizeUserId } from './storage'

export { LOCAL_USER_ID }

export const localApi: ApiClient = {
  async systemInfo() {
    const origin = typeof window !== 'undefined' ? window.location.origin : ''
    return {
      version: APP_VERSION,
      port: '',
      local_url: origin,
      lan_urls: [],
      lan_url_count: 0,
      hint: '当前为在线纯前端模式，学习数据保存在浏览器中',
      default_prompt: DEFAULT_PROMPT,
    }
  },

  async initSession(userId) {
    const id = normalizeUserId(userId)
    return {
      user_id: id,
      message: '会话已就绪',
      is_new_user: false,
    }
  },

  async clearData(userId) {
    const id = normalizeUserId(userId)
    clearUserLocalData(id)
    emitLocalMutation(id, 'incorrect', 'incorrect_clear', { cleared_at: Date.now() })
    return { message: '错题本与答题统计已清空' }
  },

  courses: listCourses,
  courseDetail: getCourseDetail,
  importJSON,
  saveCourse,
  deleteCourse,
  reviewStart,
  quizStart,
  submitAnswer,
  listIncorrect,
  incorrectStart,
  incorrectSubmit,
  deleteIncorrect,
}
