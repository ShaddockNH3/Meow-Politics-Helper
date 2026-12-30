import { IS_STATIC_MODE, LOCAL_USER_ID, api } from '@/api'
import { emitLocalMutation } from '@/sync/bus'
import type { QuizPreferences, SystemInfoResponse } from '@/types/quiz'
import { computed, reactive } from 'vue'

const USER_KEY = 'quizAppUserId'
const RECENT_USERS_KEY = 'quizAppRecentUsers'
const autoDeleteKey = (id: string) => `quizAppAutoDeleteIncorrect:${id}`
const prefsKey = (id: string) => `quizAppPrefs:${id}`

export function getRecentUsers(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_USERS_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter((x): x is string => typeof x === 'string' && x.length > 0).slice(0, 4)
  } catch {
    return []
  }
}

function recordRecentUser(id: string): void {
  try {
    const next = [id, ...getRecentUsers().filter((x) => x !== id)].slice(0, 4)
    localStorage.setItem(RECENT_USERS_KEY, JSON.stringify(next))
  } catch {
    /* ignore */
  }
}

function readInitialUserId(): string {
  if (IS_STATIC_MODE) return LOCAL_USER_ID
  try {
    return localStorage.getItem(USER_KEY) || ''
  } catch {
    return ''
  }
}

function loadPreferences(userId: string): QuizPreferences {
  let autoDeleteIncorrect = true
  let saved: Partial<QuizPreferences> = {}
  if (userId) {
    try {
      const legacyAuto = localStorage.getItem(autoDeleteKey(userId))
      if (legacyAuto !== null) autoDeleteIncorrect = legacyAuto === '1'
      const raw = localStorage.getItem(prefsKey(userId))
      if (raw) saved = JSON.parse(raw) as Partial<QuizPreferences>
    } catch {
      /* ignore */
    }
  }
  return {
    instantSingle: Boolean(saved.instantSingle ?? false), // 默认关
    autoNext: Boolean(saved.autoNext ?? true), // 默认开（独立于单选即选即判）
    quickHide: saved.quickHide ?? true, // 默认开
    autoDeleteIncorrect: saved.autoDeleteIncorrect ?? autoDeleteIncorrect, // 默认开
  }
}

function persistPreferences(userId: string, prefs: QuizPreferences): void {
  if (!userId) return
  try {
    localStorage.setItem(prefsKey(userId), JSON.stringify(prefs))
    localStorage.setItem(autoDeleteKey(userId), prefs.autoDeleteIncorrect ? '1' : '0')
  } catch {
    /* ignore */
  }
}

export interface ToastItem {
  id: number
  message: string
  tone: 'neutral' | 'success' | 'danger'
}

const initialUserId = readInitialUserId()

export const sessionState = reactive({
  userId: initialUserId,
  preferences: loadPreferences(initialUserId),
  networkInfo: null as SystemInfoResponse | null,
  overlayCount: 0,
  commandOpen: false,
  toast: null as ToastItem | null,
  rightPanelOpen: true,
})

let toastSeq = 0
let toastTimer: ReturnType<typeof setTimeout> | null = null

export const isAuthenticated = computed(() => Boolean(sessionState.userId))
export const hasActiveOverlay = computed(
  () => sessionState.overlayCount > 0 || sessionState.commandOpen,
)

export function showToast(
  message: string,
  tone: 'neutral' | 'success' | 'danger' = 'neutral',
  duration = 2000,
): void {
  toastSeq += 1
  sessionState.toast = { id: toastSeq, message, tone }
  if (toastTimer) clearTimeout(toastTimer)
  toastTimer = setTimeout(() => {
    sessionState.toast = null
  }, duration)
}

export function pushOverlay(): void {
  sessionState.overlayCount += 1
}

export function popOverlay(): void {
  sessionState.overlayCount = Math.max(0, sessionState.overlayCount - 1)
}

export function updatePreferences(patch: Partial<QuizPreferences>): void {
  Object.assign(sessionState.preferences, patch)
  persistPreferences(sessionState.userId, sessionState.preferences)
  emitLocalMutation(sessionState.userId, 'prefs', 'prefs_update', {
    prefs: { ...sessionState.preferences },
    updated_at: Date.now(),
  })
}

export function applyRemotePreferences(prefs: QuizPreferences): void {
  Object.assign(sessionState.preferences, prefs)
  persistPreferences(sessionState.userId, sessionState.preferences)
}

export async function login(userId: string): Promise<void> {
  const id = String(userId || '').trim()
  if (!id) throw new Error('请输入用户 ID')
  if (!/^[A-Za-z0-9_-]{1,50}$/.test(id)) {
    throw new Error('用户 ID 仅支持 1-50 位字母、数字、下划线和短横线')
  }
  await api.initSession(id)
  sessionState.userId = id
  try {
    localStorage.setItem(USER_KEY, id)
  } catch {
    /* ignore */
  }
  recordRecentUser(id)
  sessionState.preferences = loadPreferences(id)
}

export function logout(): void {
  if (IS_STATIC_MODE) return
  sessionState.userId = ''
  sessionState.networkInfo = null
  try {
    localStorage.removeItem(USER_KEY)
  } catch {
    /* ignore */
  }
}

export async function loadNetworkInfo(): Promise<SystemInfoResponse> {
  const info = await api.systemInfo()
  sessionState.networkInfo = info
  return info
}
