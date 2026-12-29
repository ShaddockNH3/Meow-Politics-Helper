import { api } from '@/api'
import type { BankInfo } from '@/types/quiz'
import { computed, reactive } from 'vue'
import { sessionState } from './session'

export const coursesState = reactive({
  courses: [] as BankInfo[],
  selectedCourse: '',
  loading: false,
})

export const currentCourse = computed(
  () => coursesState.courses.find((c) => c.key === coursesState.selectedCourse) || null,
)
export const builtinCourses = computed(() => coursesState.courses.filter((c) => !c.custom))
export const customCourses = computed(() => coursesState.courses.filter((c) => c.custom))
export const totalQuestionsCount = computed(() =>
  coursesState.courses.reduce((sum, c) => sum + (c.question_count || 0), 0),
)
export const totalIncorrectCount = computed(() =>
  coursesState.courses.reduce((sum, c) => sum + (c.incorrect_count || 0), 0),
)

export async function refreshCourses(): Promise<BankInfo[]> {
  if (!sessionState.userId) return []
  coursesState.loading = true
  try {
    const data = await api.courses(sessionState.userId)
    coursesState.courses = data.courses || []
    if (!coursesState.courses.some((c) => c.key === coursesState.selectedCourse)) {
      const preferred = coursesState.courses.find((c) => c.key === 'maogai')
      coursesState.selectedCourse = preferred?.key || coursesState.courses[0]?.key || ''
    }
    return coursesState.courses
  } finally {
    coursesState.loading = false
  }
}

export function selectCourse(key: string): void {
  coursesState.selectedCourse = key
}

export function resetCourses(): void {
  coursesState.courses = []
  coursesState.selectedCourse = ''
}
