// 与 Go 后端 internal/biz/model/dto.go 严格同构的共享 DTO 与领域类型定义

export type QuizMode = 'quizMode' | 'quickReview' | 'incorrectReview'
export type OrderChoice = 'sequential' | 'random'

export interface Question {
  question_number: string
  question_type: string // "单选题" | "多选题" | "不定项"
  question_text: string
  options: Record<string, string>
  correct_answer: string
  original_chapter_key?: string
  original_index?: number
}

export interface OutputQuestion {
  quiz_question_id: string
  display_number: number
  course: string
  original_chapter: string
  chapter_name?: string
  original_question_number: string
  question_type: string
  question_text: string
  options: Record<string, string>
  correct_answer?: string
}

export interface BankMeta {
  course_key: string
  course_name: string
  chapter_count: number
  question_count: number
  chapter_names?: Record<string, string>
  created_at?: string
  updated_at?: string
}

export interface BankInfo {
  key: string
  name: string
  category: string
  max_chapter: number
  chapter_names?: string[]
  custom: boolean
  question_count: number
  incorrect_count: number
}

export interface CustomCourseDetail {
  meta: BankMeta
  chapters: Record<string, Question[]>
}

export interface IncorrectRecord {
  course?: string
  question_number: string
  question_type: string
  question_text: string
  options: Record<string, string>
  correct_answer: string
  original_chapter: string
  user_answer?: string
  timestamp: string
}

export interface IncorrectListItem {
  course: string
  course_name: string
  original_chapter: string
  chapter_name: string
  question_number: string
  question_type: string
  question_text: string
  options: Record<string, string>
  correct_answer: string
  user_answer?: string
  timestamp?: string
}

export interface ListIncorrectResponse {
  items: IncorrectListItem[]
  total: number
}

export interface StartModePayload {
  user_id: string
  course: string
  chapter_choice: string[]
  order_choice: OrderChoice | string
}

export interface StartQuestionsResponse {
  message: string
  total_questions: number
  questions: OutputQuestion[]
}

export interface SubmitAnswerPayload {
  user_id: string
  quiz_question_id: string
  user_answer: string
}

export interface SubmitIncorrectPayload {
  user_id: string
  course?: string
  quiz_question_id?: string
  original_chapter?: string
  original_question_number?: string
  user_answer: string
  auto_delete?: boolean
}

export interface SubmitAnswerResponse {
  message: string
  correct: boolean
  correct_answer: string
  auto_deleted?: boolean
}

export interface DeleteIncorrectPayload {
  user_id: string
  course?: string
  original_chapter: string
  original_question_number: string
}

export interface ImportJSONPayload {
  user_id: string
  target_mode: 'new' | 'existing'
  target_course?: string
  course_key?: string
  course_name?: string
  chapter_key?: string
  chapter_name?: string
  json_text: string
}

export interface ImportJSONResponse {
  message: string
  course: BankMeta
  chapter_key: string
  questions: number
}

export interface SaveCoursePayload {
  user_id: string
  course: string
  course_name: string
  chapter_names: Record<string, string>
  chapters: Record<string, Question[]>
}

export interface SaveCourseResponse {
  message: string
  course: BankMeta
  questions: number
}

export interface DeleteCoursePayload {
  user_id: string
  course: string
}

export interface NetworkAddress {
  name: string
  interface_index: number
  ip: string
  url: string
}

export interface SystemInfoResponse {
  version: string
  port: string
  local_url: string
  lan_urls: NetworkAddress[]
  lan_url_count: number
  hint: string
  default_prompt?: string
}

export interface InitSessionResponse {
  user_id: string
  message: string
  is_new_user: boolean
}

export interface MessageResponse {
  message: string
  deleted?: boolean
}

export interface AnswerRecord {
  selections: string[]
  submitted: boolean
  correct: boolean
  correctAnswer: string
  autoDeleted?: boolean
  answeredAt?: number
}

export interface QuizPreferences {
  instantSingle: boolean // 单选即选即判（默认关）
  autoNext: boolean // 答对自动下一题（默认关）
  quickHide: boolean // 速刷遮挡答案（默认开）
  autoDeleteIncorrect: boolean // 错题答对自动移出（默认开）
}

export interface SavedQuizSession {
  course: string
  courseName?: string
  chapters?: string[]
  order?: OrderChoice
  questions: OutputQuestion[]
  index: number
  answers: Record<number, AnswerRecord>
  flagged?: Record<number, boolean>
  results: { answered: number; correct: number }
  savedAt: number
  deviceName?: string
}

export type SavedQuizSessionsMap = Record<string, SavedQuizSession>

export interface ResumeSummary {
  course: string
  courseName: string
  answered: number
  total: number
  savedAt: number
  deviceName?: string
  chapterLabel?: string
  chapters?: string[]
  order?: OrderChoice
}

export interface ApiClient {
  systemInfo: () => Promise<SystemInfoResponse>
  initSession: (userId: string) => Promise<InitSessionResponse>
  clearData: (userId: string) => Promise<MessageResponse>
  courses: (userId: string) => Promise<{ courses: BankInfo[] }>
  courseDetail: (userId: string, course: string) => Promise<CustomCourseDetail>
  importJSON: (payload: ImportJSONPayload) => Promise<ImportJSONResponse>
  saveCourse: (payload: SaveCoursePayload) => Promise<SaveCourseResponse>
  deleteCourse: (payload: DeleteCoursePayload) => Promise<MessageResponse>
  reviewStart: (payload: StartModePayload) => Promise<StartQuestionsResponse>
  quizStart: (payload: StartModePayload) => Promise<StartQuestionsResponse>
  submitAnswer: (payload: SubmitAnswerPayload) => Promise<SubmitAnswerResponse>
  listIncorrect: (userId: string, course?: string) => Promise<ListIncorrectResponse>
  incorrectStart: (userId: string, course: string) => Promise<StartQuestionsResponse>
  incorrectSubmit: (payload: SubmitIncorrectPayload) => Promise<SubmitAnswerResponse>
  deleteIncorrect: (payload: DeleteIncorrectPayload) => Promise<MessageResponse | null>
}
