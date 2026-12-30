import type { ShortcutConfig } from '@/composables/useShortcuts'
import type {
  BankMeta,
  IncorrectRecord,
  Question,
  QuestionStat,
  QuizPreferences,
  SavedQuizSession,
} from './quiz'

export type SyncDomain = 'stats' | 'incorrect' | 'custom_bank' | 'session' | 'prefs' | 'shortcuts'

export type SyncAction =
  | 'stat_delta'
  | 'incorrect_upsert'
  | 'incorrect_delete'
  | 'incorrect_clear'
  | 'bank_upsert'
  | 'bank_delete'
  | 'session_update'
  | 'prefs_update'
  | 'shortcuts_update'

export type SyncPhase = 'disabled' | 'idle' | 'syncing' | 'offline' | 'error'

export interface SyncScopePrefs {
  statsAndIncorrect: boolean
  customBanks: boolean
  session: boolean
  prefs: boolean
  shortcuts: boolean
}

export const DEFAULT_SYNC_SCOPES: SyncScopePrefs = {
  statsAndIncorrect: true,
  customBanks: true,
  session: true,
  prefs: true,
  shortcuts: false,
}

export interface SyncConfig {
  enabled: boolean
  serverUrl: string // '' 表示同源（CF 部署）；本地 Go 版可填 https://xxx.workers.dev
  vaultId: string
  vaultKey: string // Base64URL 32 字节（仅客户端本地持有，绝不以明文发给服务端）
  deviceId: string
  deviceName: string
  devicePlatform: 'web' | 'desktop' | 'mobile' | 'local'
  deviceToken: string
  lastSeq: number
  lastSyncAt: number
  opsSinceSnapshot: number
  scopes: SyncScopePrefs
}

export interface SyncDeviceInfo {
  device_id: string
  name: string
  platform: string
  created_at: number
  last_seen_at: number
  is_current?: boolean
}

export interface SyncStatusSnapshot {
  enabled: boolean
  phase: SyncPhase
  serverUrl: string
  defaultServerUrl?: string
  deviceId: string
  deviceName: string
  deviceCount: number
  pendingCount: number
  lastSyncAt: number
  lastError: string
  scopes: SyncScopePrefs
  devices: SyncDeviceInfo[]
}

export interface SyncOpPayload {
  v: 1
  op_id: string
  ts: number
  device_id: string
  device_name: string
  domain: SyncDomain
  action: SyncAction
  data: unknown
}

export interface StatDeltaData {
  course: string
  chapter: string
  question_number: string
  correct_delta: number
  error_delta: number
  last_answered: string
}

export interface IncorrectUpsertData {
  course: string
  record: IncorrectRecord
  updated_at: number
}

export interface IncorrectDeleteData {
  course: string
  original_chapter: string
  question_number: string
  deleted_at: number
}

export interface IncorrectClearData {
  cleared_at: number
}

export interface BankUpsertData {
  course_key: string
  meta: BankMeta
  chapters: Record<string, Question[]>
  updated_at: number
  base_updated_at?: number
}

export interface BankDeleteData {
  course_key: string
  deleted_at: number
}

export interface SessionUpdateData {
  course?: string
  session: SavedQuizSession | null
  saved_at: number
  device_name: string
}

export interface PrefsUpdateData {
  prefs: QuizPreferences
  updated_at: number
}

export interface ShortcutsUpdateData {
  shortcuts: ShortcutConfig
  updated_at: number
}

export interface SyncSnapshotPayload {
  v: 1
  generated_at: number
  stats: Record<string, QuestionStat>
  applied_stat_ops: string[]
  incorrect_books: Record<string, IncorrectRecord[]>
  incorrect_timestamps: Record<string, number>
  incorrect_tombstones: Record<string, number>
  custom_banks: Record<string, { meta: BankMeta; chapters: Record<string, Question[]> }>
  bank_tombstones: Record<string, number>
  session: SavedQuizSession | null
  sessions?: Record<string, SavedQuizSession>
  prefs: { value: QuizPreferences; updated_at: number } | null
  shortcuts: { value: ShortcutConfig; updated_at: number } | null
}

export interface OutboxItem {
  op_id: string
  payload: SyncOpPayload
  created_at: number
}

export interface SyncMetaState {
  appliedStatOps: string[]
  incorrectTimestamps: Record<string, number>
  incorrectTombstones: Record<string, number>
  bankTombstones: Record<string, number>
  lastClearAt: number
  prefsUpdatedAt: number
  shortcutsUpdatedAt: number
  sessionSavedAt: number
  sessionSavedAtMap?: Record<string, number>
}

export interface PairHostState {
  status: 'waiting' | 'claimed' | 'approved' | 'rejected' | 'expired'
  code: string
  hostSecret: string
  expiresAt: number
  guestDeviceId?: string
  guestDeviceName?: string
  guestPlatform?: string
  guestEphPub?: string
  sasCode?: string
}

export interface PairGuestState {
  status: 'waiting' | 'approved' | 'rejected' | 'expired'
  code: string
  guestSecret: string
  expiresAt: number
  hostDeviceName?: string
  hostPlatform?: string
  hostEphPub?: string
  sasCode?: string
}

export interface ShareBankCreated {
  ok: true
  code: string
  formatted_code: string
  bank_name: string
  question_count: number
  chapter_count: number
  expires_at: number
}

export interface ShareBankPreview {
  ok: true
  code: string
  formatted_code: string
  meta: {
    course_name: string
    chapter_count: number
    question_count: number
    chapter_names: Record<string, string>
  }
  chapters: Record<string, Question[]>
  expires_at: number
  downloads: number
}

export interface ConnectionTestResult {
  ok: boolean
  latencyMs?: number
  error?: string
}
