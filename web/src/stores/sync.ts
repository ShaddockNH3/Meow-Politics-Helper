import { IS_STATIC_MODE, api } from '@/api'
import { saveShortcuts } from '@/composables/useShortcuts'
import { refreshCourses } from '@/stores/courses'
import { applyRemoteSessionSnapshot, applyRemoteSessionsSnapshot } from '@/stores/quiz'
import { applyRemotePreferences, sessionState, showToast } from '@/stores/session'
import { LocalSyncEngine, detectDefaultDeviceName } from '@/sync/engine'
import { testSyncConnection } from '@/sync/transport'
import {
  type ConnectionTestResult,
  DEFAULT_SYNC_SCOPES,
  type PairGuestState,
  type PairHostState,
  type ShareBankCreated,
  type ShareBankPreview,
  type SyncDeviceInfo,
  type SyncPhase,
  type SyncScopePrefs,
  type SyncStatusSnapshot,
} from '@/types/sync'
import { reactive } from 'vue'

export const syncState = reactive<SyncStatusSnapshot>({
  enabled: false,
  phase: 'disabled',
  serverUrl: '',
  defaultServerUrl: '',
  deviceId: '',
  deviceName: detectDefaultDeviceName(),
  deviceCount: 0,
  pendingCount: 0,
  lastSyncAt: 0,
  lastError: '',
  scopes: { ...DEFAULT_SYNC_SCOPES },
  devices: [],
})

const localEngine = new LocalSyncEngine({
  onStatusChange(patch) {
    Object.assign(syncState, patch)
  },
  onCoursesDirty() {
    void refreshCourses()
  },
  onSessionPatch(session) {
    applyRemoteSessionSnapshot(session)
  },
  onSessionsPatch(sessions) {
    applyRemoteSessionsSnapshot(sessions)
  },
  onPrefsPatch(prefs) {
    applyRemotePreferences(prefs)
  },
  onShortcutsPatch(shortcuts) {
    if (sessionState.userId) saveShortcuts(sessionState.userId, shortcuts)
  },
  onConflictCopy(names) {
    if (names.length > 0) {
      showToast(`检测到并发编辑，已保留「${names[0]}」`, 'neutral', 4000)
    }
  },
  getCurrentPrefs() {
    return { ...sessionState.preferences }
  },
})

let goPollTimer: ReturnType<typeof setInterval> | null = null
let lastSeenGoSyncAt = 0

function applyStatusPayload(data: Partial<SyncStatusSnapshot>) {
  const prevSyncAt = lastSeenGoSyncAt
  Object.assign(syncState, {
    enabled: Boolean(data.enabled),
    phase: (data.phase as SyncPhase) || (data.enabled ? 'idle' : 'disabled'),
    serverUrl: data.serverUrl ?? syncState.serverUrl,
    defaultServerUrl: data.defaultServerUrl ?? syncState.defaultServerUrl,
    deviceId: data.deviceId ?? syncState.deviceId,
    deviceName: data.deviceName ?? syncState.deviceName,
    deviceCount: data.deviceCount ?? (data.devices?.length || 0),
    pendingCount: data.pendingCount ?? 0,
    lastSyncAt: data.lastSyncAt ?? 0,
    lastError: data.lastError ?? '',
    scopes: data.scopes ? { ...DEFAULT_SYNC_SCOPES, ...data.scopes } : syncState.scopes,
    devices: data.devices || [],
  })
  if (data.lastSyncAt && data.lastSyncAt > prevSyncAt && prevSyncAt > 0) {
    void refreshCourses()
  }
  if (data.lastSyncAt) lastSeenGoSyncAt = data.lastSyncAt
}

async function goRequest<T>(
  path: string,
  opts: { method?: string; body?: unknown } = {},
): Promise<T> {
  const res = await fetch(path, {
    method: opts.method || 'GET',
    headers: opts.body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  })
  const text = await res.text()
  const data = text ? JSON.parse(text) : {}
  if (!res.ok) {
    throw new Error(data?.error || data?.message || `请求失败（${res.status}）`)
  }
  return data as T
}

function startGoPolling() {
  if (goPollTimer) return
  goPollTimer = setInterval(() => {
    if (!IS_STATIC_MODE && sessionState.userId && syncState.enabled) {
      void refreshGoSyncStatus()
    }
  }, 8000)
}

export function stopSyncPolling() {
  if (goPollTimer) {
    clearInterval(goPollTimer)
    goPollTimer = null
  }
}

async function refreshGoSyncStatus(): Promise<void> {
  if (!sessionState.userId) return
  try {
    const data = await goRequest<SyncStatusSnapshot>(
      `/api/sync/status?user_id=${encodeURIComponent(sessionState.userId)}`,
    )
    applyStatusPayload(data)
  } catch {
    /* ignore background poll failures */
  }
}

export async function initSync(): Promise<void> {
  if (IS_STATIC_MODE) {
    await localEngine.init(sessionState.userId || 'local')
  } else if (sessionState.userId) {
    await refreshGoSyncStatus()
    startGoPolling()
  }
}

export async function testServerConnection(url: string): Promise<ConnectionTestResult> {
  if (IS_STATIC_MODE) {
    return testSyncConnection(url)
  }
  return goRequest<ConnectionTestResult>('/api/sync/test', {
    method: 'POST',
    body: { server_url: url },
  })
}

export async function enableNewVault(serverUrl: string, deviceName?: string): Promise<void> {
  if (IS_STATIC_MODE) {
    await localEngine.enableNewVault(serverUrl, deviceName)
    return
  }
  const status = await goRequest<SyncStatusSnapshot>('/api/sync/vault/create', {
    method: 'POST',
    body: {
      user_id: sessionState.userId,
      server_url: serverUrl,
      device_name: deviceName,
    },
  })
  applyStatusPayload(status)
}

export async function syncNow(): Promise<void> {
  if (IS_STATIC_MODE) {
    await localEngine.syncNow()
    return
  }
  const status = await goRequest<SyncStatusSnapshot>('/api/sync/now', {
    method: 'POST',
    body: { user_id: sessionState.userId },
  })
  applyStatusPayload(status)
  await refreshCourses()
}

export async function updateSyncServerUrl(serverUrl: string): Promise<void> {
  if (IS_STATIC_MODE) {
    await localEngine.updateServerUrl(serverUrl)
    return
  }
  const status = await goRequest<SyncStatusSnapshot>('/api/sync/config', {
    method: 'POST',
    body: { user_id: sessionState.userId, server_url: serverUrl },
  })
  applyStatusPayload(status)
}

export async function updateSyncScopes(patch: Partial<SyncScopePrefs>): Promise<void> {
  if (IS_STATIC_MODE) {
    await localEngine.updateScopes(patch)
    return
  }
  const status = await goRequest<SyncStatusSnapshot>('/api/sync/config', {
    method: 'POST',
    body: {
      user_id: sessionState.userId,
      scopes: { ...syncState.scopes, ...patch },
    },
  })
  applyStatusPayload(status)
}

export async function getRecoveryCode(): Promise<string> {
  if (IS_STATIC_MODE) return localEngine.getRecoveryCode()
  const res = await goRequest<{ recovery_code: string }>(
    `/api/sync/recovery-code?user_id=${encodeURIComponent(sessionState.userId)}`,
  )
  return res.recovery_code
}

export async function recoverWithCode(
  code: string,
  serverUrl: string,
  deviceName?: string,
): Promise<void> {
  if (IS_STATIC_MODE) {
    await localEngine.recoverWithCode(code, serverUrl, deviceName)
    return
  }
  const status = await goRequest<SyncStatusSnapshot>('/api/sync/vault/recover', {
    method: 'POST',
    body: {
      user_id: sessionState.userId,
      recovery_code: code,
      server_url: serverUrl,
      device_name: deviceName,
    },
  })
  applyStatusPayload(status)
  await refreshCourses()
}

export async function disableSync(): Promise<void> {
  if (IS_STATIC_MODE) {
    await localEngine.disableAndLeave()
    return
  }
  const status = await goRequest<SyncStatusSnapshot>('/api/sync/disable', {
    method: 'POST',
    body: { user_id: sessionState.userId },
  })
  applyStatusPayload(status)
}

export async function refreshDevices(): Promise<SyncDeviceInfo[]> {
  if (IS_STATIC_MODE) return localEngine.refreshDevices()
  const res = await goRequest<{ devices: SyncDeviceInfo[] }>(
    `/api/sync/devices?user_id=${encodeURIComponent(sessionState.userId)}`,
  )
  syncState.devices = res.devices || []
  syncState.deviceCount = syncState.devices.length
  return syncState.devices
}

export async function renameSyncDevice(targetDeviceId: string, name: string): Promise<void> {
  if (IS_STATIC_MODE) {
    await localEngine.renameDevice(targetDeviceId, name)
    return
  }
  await goRequest('/api/sync/devices/rename', {
    method: 'POST',
    body: { user_id: sessionState.userId, target_device_id: targetDeviceId, name },
  })
  await refreshDevices()
}

export async function revokeSyncDevice(targetDeviceId: string): Promise<void> {
  if (IS_STATIC_MODE) {
    await localEngine.revokeDevice(targetDeviceId)
    return
  }
  await goRequest('/api/sync/devices/revoke', {
    method: 'POST',
    body: { user_id: sessionState.userId, target_device_id: targetDeviceId },
  })
  await refreshDevices()
}

export async function pairCreate(): Promise<PairHostState> {
  if (IS_STATIC_MODE) return localEngine.pairCreate()
  return goRequest<PairHostState>('/api/sync/pair/create', {
    method: 'POST',
    body: { user_id: sessionState.userId },
  })
}

export async function pairPollHost(state: PairHostState): Promise<PairHostState> {
  if (IS_STATIC_MODE) return localEngine.pairPollHost(state)
  return goRequest<PairHostState>(
    `/api/sync/pair/status?user_id=${encodeURIComponent(sessionState.userId)}&role=host&code=${encodeURIComponent(state.code)}&secret=${encodeURIComponent(state.hostSecret)}`,
  )
}

export async function pairApprove(state: PairHostState): Promise<void> {
  if (IS_STATIC_MODE) {
    await localEngine.pairApprove(state)
    return
  }
  await goRequest('/api/sync/pair/approve', {
    method: 'POST',
    body: { user_id: sessionState.userId, code: state.code, host_secret: state.hostSecret },
  })
  await refreshGoSyncStatus()
}

export async function pairReject(state: PairHostState): Promise<void> {
  if (IS_STATIC_MODE) {
    await localEngine.pairReject(state)
    return
  }
  await goRequest('/api/sync/pair/reject', {
    method: 'POST',
    body: { user_id: sessionState.userId, code: state.code, host_secret: state.hostSecret },
  })
}

export async function pairClaim(
  code: string,
  serverUrl: string,
  deviceName?: string,
): Promise<PairGuestState> {
  if (IS_STATIC_MODE) return localEngine.pairClaim(code, serverUrl, deviceName)
  return goRequest<PairGuestState>('/api/sync/pair/claim', {
    method: 'POST',
    body: {
      user_id: sessionState.userId,
      code,
      server_url: serverUrl,
      device_name: deviceName,
    },
  })
}

export async function pairPollGuest(state: PairGuestState): Promise<PairGuestState> {
  if (IS_STATIC_MODE) return localEngine.pairPollGuest(state)
  const next = await goRequest<PairGuestState>(
    `/api/sync/pair/status?user_id=${encodeURIComponent(sessionState.userId)}&role=guest&code=${encodeURIComponent(state.code)}&secret=${encodeURIComponent(state.guestSecret)}`,
  )
  if (next.status === 'approved') {
    await refreshGoSyncStatus()
    await refreshCourses()
  }
  return next
}

export async function createBankShare(
  courseKey: string,
  meta: { course_name: string; chapter_names?: Record<string, string> },
  chapters: Record<string, unknown[]>,
  ttlHours: 24 | 168 = 168,
): Promise<ShareBankCreated> {
  if (IS_STATIC_MODE) {
    const serverUrl = syncState.serverUrl || ''
    return localEngine.createBankShare(serverUrl, { meta, chapters, ttl_hours: ttlHours })
  }
  return goRequest<ShareBankCreated>('/api/share/create', {
    method: 'POST',
    body: {
      user_id: sessionState.userId,
      course: courseKey,
      ttl_hours: ttlHours,
      server_url: syncState.serverUrl || syncState.defaultServerUrl || '',
    },
  })
}

export async function previewBankShare(
  code: string,
  serverUrl?: string,
): Promise<ShareBankPreview> {
  const cleanCode = code.toUpperCase().replace(/[^A-Z0-9]/g, '')
  if (IS_STATIC_MODE) {
    return localEngine.getBankShare(serverUrl ?? syncState.serverUrl ?? '', cleanCode)
  }
  const qs = new URLSearchParams({
    server_url: serverUrl ?? syncState.serverUrl ?? syncState.defaultServerUrl ?? '',
  })
  return goRequest<ShareBankPreview>(`/api/share/${encodeURIComponent(cleanCode)}?${qs.toString()}`)
}

export async function importBankFromShare(
  code: string,
  serverUrl?: string,
): Promise<{ course_name: string; questions: number }> {
  if (IS_STATIC_MODE) {
    const preview = await previewBankShare(code, serverUrl)
    const chapters: Record<string, any> = preview.chapters || {}
    const sortedKeys = Object.keys(chapters).sort((a, b) => Number(a) - Number(b))
    const firstKey = sortedKeys[0]
    const firstRes = await api.importJSON({
      user_id: sessionState.userId,
      target_mode: 'new',
      course_name: preview.meta.course_name,
      chapter_key: firstKey,
      chapter_name: preview.meta.chapter_names?.[firstKey],
      json_text: JSON.stringify(chapters[firstKey] || []),
    })
    for (const k of sortedKeys.slice(1)) {
      await api.importJSON({
        user_id: sessionState.userId,
        target_mode: 'existing',
        target_course: firstRes.course.course_key,
        chapter_key: k,
        chapter_name: preview.meta.chapter_names?.[k],
        json_text: JSON.stringify(chapters[k] || []),
      })
    }
    await refreshCourses()
    return { course_name: preview.meta.course_name, questions: preview.meta.question_count }
  }
  const res = await goRequest<{ course_name: string; questions: number }>('/api/share/import', {
    method: 'POST',
    body: {
      user_id: sessionState.userId,
      code: code.toUpperCase().replace(/[^A-Z0-9]/g, ''),
      server_url: serverUrl ?? syncState.serverUrl ?? syncState.defaultServerUrl ?? '',
    },
  })
  await refreshCourses()
  return res
}

export function getLocalDeviceName(): string {
  return IS_STATIC_MODE ? localEngine.getDeviceName() : syncState.deviceName
}

export const syncUiState = reactive({
  pairDialogOpen: false,
  pairInitialTab: 'host' as 'host' | 'guest',
  pairInitialCode: '',
})

export function openPairDialog(opts?: { tab?: 'host' | 'guest'; code?: string }): void {
  syncUiState.pairInitialTab = opts?.tab ?? (syncState.enabled ? 'host' : 'guest')
  syncUiState.pairInitialCode = opts?.code ?? ''
  syncUiState.pairDialogOpen = true
}
