import type { ShortcutConfig } from '@/composables/useShortcuts'
import type { QuizPreferences, SavedQuizSession, SavedQuizSessionsMap } from '@/types/quiz'
import {
  DEFAULT_SYNC_SCOPES,
  type OutboxItem,
  type PairGuestState,
  type PairHostState,
  type ShareBankCreated,
  type ShareBankPreview,
  type SyncConfig,
  type SyncDeviceInfo,
  type SyncMetaState,
  type SyncOpPayload,
  type SyncPhase,
  type SyncScopePrefs,
  type SyncSnapshotPayload,
} from '@/types/sync'
import { type LocalMutationEvent, setApplyingRemote, setMutationListener } from './bus'
import {
  type EphemeralKeyPair,
  computeAuthProof,
  computeSasCode,
  decodeRecoveryCode,
  decryptVaultData,
  derivePairKeyBytes,
  encodeRecoveryCode,
  encryptVaultData,
  generateEphemeralECDH,
  generateOpId,
  generateVaultId,
  generateVaultKey,
  sealPairPayload,
  unsealPairPayload,
} from './crypto'
import { idbDelete, idbGet, idbSet } from './idb'
import {
  applyRemoteOps,
  applyRemoteSnapshot,
  buildLocalSnapshot,
  buildReconcileOpsAfterPull,
  capturePreMergeLocalData,
  emptyMetaState,
  incorrectItemKey,
} from './merger'
import { buildWsUrl, normalizeServerUrl, syncTransport } from './transport'

const CONFIG_KEY = (userId: string) => `sync:config:${userId}`
const OUTBOX_KEY = (userId: string) => `sync:outbox:${userId}`
const META_KEY = (userId: string) => `sync:meta:${userId}`
const SNAPSHOT_EVERY_OPS = 200

export interface EngineCallbacks {
  onStatusChange: (patch: {
    enabled: boolean
    phase: SyncPhase
    serverUrl: string
    deviceId: string
    deviceName: string
    deviceCount: number
    pendingCount: number
    lastSyncAt: number
    lastError: string
    scopes: SyncScopePrefs
    devices: SyncDeviceInfo[]
  }) => void
  onCoursesDirty: () => void
  onSessionPatch: (session: SavedQuizSession | null) => void
  onSessionsPatch?: (sessions: SavedQuizSessionsMap) => void
  onPrefsPatch: (prefs: QuizPreferences) => void
  onShortcutsPatch: (shortcuts: ShortcutConfig) => void
  onConflictCopy?: (names: string[]) => void
  getCurrentPrefs: () => QuizPreferences
}

export function detectDefaultDeviceName(): string {
  if (typeof navigator === 'undefined') return '网页端'
  const ua = navigator.userAgent
  let os = '浏览器'
  if (/iPhone/i.test(ua)) os = 'iPhone'
  else if (/iPad/i.test(ua)) os = 'iPad'
  else if (/Android/i.test(ua)) os = 'Android'
  else if (/Macintosh|Mac OS X/i.test(ua)) os = 'Mac'
  else if (/Windows/i.test(ua)) os = 'Windows'
  else if (/Linux/i.test(ua)) os = 'Linux'

  let browser = ''
  if (/Edg\//i.test(ua)) browser = 'Edge'
  else if (/Chrome\//i.test(ua) && !/Edg\//i.test(ua)) browser = 'Chrome'
  else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browser = 'Safari'
  else if (/Firefox\//i.test(ua)) browser = 'Firefox'

  return browser ? `${os} · ${browser}` : os
}

export function detectPlatform(): 'desktop' | 'mobile' | 'web' {
  if (typeof navigator === 'undefined') return 'web'
  const ua = navigator.userAgent
  if (/iPhone|iPad|Android|Mobile/i.test(ua)) return 'mobile'
  return 'desktop'
}

export class LocalSyncEngine {
  private userId = 'local'
  private config: SyncConfig | null = null
  private outbox: OutboxItem[] = []
  private meta: SyncMetaState = emptyMetaState()
  private devices: SyncDeviceInfo[] = []
  private phase: SyncPhase = 'disabled'
  private lastError = ''
  private pushTimer: ReturnType<typeof setTimeout> | null = null
  private syncing = false
  private pendingResync = false
  private ws: WebSocket | null = null
  private wsRetryMs = 1500
  private wsRetryTimer: ReturnType<typeof setTimeout> | null = null
  private listenersBound = false

  private hostEphemeral: EphemeralKeyPair | null = null
  private guestEphemeral: EphemeralKeyPair | null = null
  private lastInitialRemoteSnapshot: SyncSnapshotPayload | null = null

  constructor(private readonly callbacks: EngineCallbacks) {}

  private emitStatus(): void {
    const cfg = this.config
    this.callbacks.onStatusChange({
      enabled: Boolean(cfg?.enabled),
      phase: cfg?.enabled ? this.phase : 'disabled',
      serverUrl: cfg?.serverUrl ?? '',
      deviceId: cfg?.deviceId ?? '',
      deviceName: cfg?.deviceName ?? detectDefaultDeviceName(),
      deviceCount: this.devices.length,
      pendingCount: this.outbox.length,
      lastSyncAt: cfg?.lastSyncAt ?? 0,
      lastError: this.lastError,
      scopes: cfg?.scopes ? { ...cfg.scopes } : { ...DEFAULT_SYNC_SCOPES },
      devices: this.devices,
    })
  }

  private async saveConfig(): Promise<void> {
    if (this.config) await idbSet(CONFIG_KEY(this.userId), this.config)
  }

  private async saveOutbox(): Promise<void> {
    await idbSet(OUTBOX_KEY(this.userId), this.outbox)
  }

  private async saveMeta(): Promise<void> {
    await idbSet(META_KEY(this.userId), this.meta)
  }

  private bindWindowEvents(): void {
    if (this.listenersBound || typeof window === 'undefined') return
    this.listenersBound = true
    window.addEventListener('online', () => {
      if (this.config?.enabled) {
        this.connectWebSocket()
        void this.syncNow()
      }
    })
    window.addEventListener('offline', () => {
      if (this.config?.enabled) {
        this.phase = 'offline'
        this.emitStatus()
      }
    })
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && this.config?.enabled) {
        this.connectWebSocket()
        void this.syncNow()
      }
    })
  }

  async init(userId: string): Promise<void> {
    this.userId = userId || 'local'
    this.config = await idbGet<SyncConfig>(CONFIG_KEY(this.userId))
    this.outbox = (await idbGet<OutboxItem[]>(OUTBOX_KEY(this.userId))) || []
    this.meta = (await idbGet<SyncMetaState>(META_KEY(this.userId))) || emptyMetaState()

    setMutationListener((ev) => {
      void this.handleLocalMutation(ev)
    })
    this.bindWindowEvents()

    if (this.config?.enabled) {
      this.phase = typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'idle'
      this.emitStatus()
      this.connectWebSocket()
      void this.syncNow()
      void this.refreshDevices()
    } else {
      this.phase = 'disabled'
      this.devices = []
      this.emitStatus()
    }
  }

  async enableNewVault(serverUrl = '', deviceName?: string): Promise<void> {
    const cleanUrl = normalizeServerUrl(serverUrl)
    const vaultId = generateVaultId()
    const vaultKey = generateVaultKey()
    const deviceId = generateVaultId()
    const name = (deviceName || '').trim() || detectDefaultDeviceName()
    const platform = detectPlatform()
    const authProof = await computeAuthProof(vaultId, vaultKey)

    const res = await syncTransport.createVault(cleanUrl, {
      vault_id: vaultId,
      auth_proof: authProof,
      device_id: deviceId,
      device_name: name,
      platform,
    })

    this.config = {
      enabled: true,
      serverUrl: cleanUrl,
      vaultId: res.vault_id,
      vaultKey,
      deviceId: res.device_id,
      deviceName: name,
      devicePlatform: platform,
      deviceToken: res.device_token,
      lastSeq: 0,
      lastSyncAt: 0,
      opsSinceSnapshot: 0,
      scopes: { ...DEFAULT_SYNC_SCOPES },
    }
    this.outbox = []
    this.meta = emptyMetaState()
    await this.saveConfig()
    await this.saveOutbox()
    await this.saveMeta()

    // 首次启用立即把当前浏览器已有数据加密作为基线快照上传
    await this.uploadSnapshot(0)
    await this.refreshDevices()
    this.phase = 'idle'
    this.lastError = ''
    this.emitStatus()
    this.connectWebSocket()
  }

  async updateServerUrl(serverUrl: string): Promise<void> {
    const clean = normalizeServerUrl(serverUrl)
    if (!this.config) return
    this.config.serverUrl = clean
    await this.saveConfig()
    this.emitStatus()
    this.connectWebSocket()
  }

  async updateScopes(patch: Partial<SyncScopePrefs>): Promise<void> {
    if (!this.config) return
    this.config.scopes = { ...this.config.scopes, ...patch }
    await this.saveConfig()
    this.emitStatus()
  }

  async getRecoveryCode(): Promise<string> {
    if (!this.config?.enabled) throw new Error('尚未开启同步')
    return encodeRecoveryCode(this.config.vaultId, this.config.vaultKey)
  }

  async recoverWithCode(code: string, serverUrl = '', deviceName?: string): Promise<void> {
    const { vaultId, vaultKey } = await decodeRecoveryCode(code)
    const cleanUrl = normalizeServerUrl(serverUrl)
    const deviceId = generateVaultId()
    const name = (deviceName || '').trim() || detectDefaultDeviceName()
    const platform = detectPlatform()
    const authProof = await computeAuthProof(vaultId, vaultKey)

    const res = await syncTransport.recoverVault(cleanUrl, {
      vault_id: vaultId,
      auth_proof: authProof,
      device_id: deviceId,
      device_name: name,
      platform,
    })

    this.config = {
      enabled: true,
      serverUrl: cleanUrl,
      vaultId: res.vault_id,
      vaultKey,
      deviceId: res.device_id,
      deviceName: name,
      devicePlatform: platform,
      deviceToken: res.device_token,
      lastSeq: 0,
      lastSyncAt: 0,
      opsSinceSnapshot: 0,
      scopes: { ...DEFAULT_SYNC_SCOPES },
    }
    this.outbox = []
    this.meta = emptyMetaState()
    await this.saveConfig()
    await this.saveOutbox()
    await this.saveMeta()

    const preLocal = capturePreMergeLocalData(this.userId)
    this.lastInitialRemoteSnapshot = null
    this.phase = 'idle'
    this.lastError = ''
    this.emitStatus()
    this.connectWebSocket()
    await this.syncNow()
    await this.reconcileAndPushPreLocal(preLocal)
    await this.refreshDevices()
  }

  private async reconcileAndPushPreLocal(
    preLocal: ReturnType<typeof capturePreMergeLocalData>,
  ): Promise<void> {
    if (!this.config?.enabled) return
    const remoteSnap = this.lastInitialRemoteSnapshot
    this.lastInitialRemoteSnapshot = null
    const drafts = buildReconcileOpsAfterPull(preLocal, remoteSnap, this.config.scopes, this.meta)
    if (!drafts.length) return
    const now = Date.now()
    for (const draft of drafts) {
      const opId = generateOpId()
      if (draft.domain === 'stats') {
        this.meta.appliedStatOps.push(opId)
        if (this.meta.appliedStatOps.length > 5000) {
          this.meta.appliedStatOps.splice(0, this.meta.appliedStatOps.length - 5000)
        }
      }
      this.outbox.push({
        op_id: opId,
        payload: {
          v: 1,
          op_id: opId,
          ts: now,
          device_id: this.config.deviceId,
          device_name: this.config.deviceName,
          domain: draft.domain,
          action: draft.action,
          data: draft.data,
        },
        created_at: now,
      })
    }
    await this.saveMeta()
    await this.saveOutbox()
    await this.syncNow()
    await this.uploadSnapshot(this.config.lastSeq)
  }

  async disableAndLeave(): Promise<void> {
    this.disconnectWebSocket()
    if (this.pushTimer) {
      clearTimeout(this.pushTimer)
      this.pushTimer = null
    }
    this.config = null
    this.outbox = []
    this.devices = []
    this.phase = 'disabled'
    this.lastError = ''
    await idbDelete(CONFIG_KEY(this.userId))
    await idbDelete(OUTBOX_KEY(this.userId))
    this.emitStatus()
  }

  private async handleLocalMutation(ev: LocalMutationEvent): Promise<void> {
    if (!this.config?.enabled) return
    const scopes = this.config.scopes
    if ((ev.domain === 'stats' || ev.domain === 'incorrect') && !scopes.statsAndIncorrect) return
    if (ev.domain === 'custom_bank' && !scopes.customBanks) return
    if (ev.domain === 'session' && !scopes.session) return
    if (ev.domain === 'prefs' && !scopes.prefs) return
    if (ev.domain === 'shortcuts' && !scopes.shortcuts) return

    const now = Date.now()
    const opId = generateOpId()

    // 同步维护本地墓碑时间戳，确保后续远端拉取时不会错乱
    if (ev.domain === 'incorrect' && ev.action === 'incorrect_upsert') {
      const d = ev.data as {
        course: string
        record: { original_chapter: string; question_number: string }
        updated_at: number
      }
      const key = incorrectItemKey(d.course, d.record.original_chapter, d.record.question_number)
      this.meta.incorrectTimestamps[key] = d.updated_at || now
    } else if (ev.domain === 'incorrect' && ev.action === 'incorrect_delete') {
      const d = ev.data as {
        course: string
        original_chapter: string
        question_number: string
        deleted_at: number
      }
      const key = incorrectItemKey(d.course, d.original_chapter, d.question_number)
      this.meta.incorrectTombstones[key] = d.deleted_at || now
    } else if (ev.domain === 'incorrect' && ev.action === 'incorrect_clear') {
      const d = ev.data as { cleared_at: number }
      this.meta.lastClearAt = d.cleared_at || now
    } else if (ev.domain === 'custom_bank' && ev.action === 'bank_delete') {
      const d = ev.data as { course_key: string; deleted_at: number }
      this.meta.bankTombstones[d.course_key] = d.deleted_at || now
    } else if (ev.domain === 'session') {
      const d = ev.data as {
        course?: string
        session?: SavedQuizSession | null
        saved_at: number
        device_name?: string
      }
      this.meta.sessionSavedAt = Math.max(this.meta.sessionSavedAt || 0, d.saved_at || now)
      const courseKey = d.course || d.session?.course || ''
      if (courseKey) {
        this.meta.sessionSavedAtMap = this.meta.sessionSavedAtMap || {}
        this.meta.sessionSavedAtMap[courseKey] = d.saved_at || now
      }
      if (!d.device_name) d.device_name = this.config.deviceName
    } else if (ev.domain === 'prefs') {
      const d = ev.data as { updated_at: number }
      this.meta.prefsUpdatedAt = d.updated_at || now
    } else if (ev.domain === 'shortcuts') {
      const d = ev.data as { updated_at: number }
      this.meta.shortcutsUpdatedAt = d.updated_at || now
    } else if (ev.domain === 'stats') {
      this.meta.appliedStatOps.push(opId)
      if (this.meta.appliedStatOps.length > 5000) {
        this.meta.appliedStatOps.splice(0, this.meta.appliedStatOps.length - 5000)
      }
    }

    const payload: SyncOpPayload = {
      v: 1,
      op_id: opId,
      ts: now,
      device_id: this.config.deviceId,
      device_name: this.config.deviceName,
      domain: ev.domain,
      action: ev.action,
      data: ev.data,
    }

    // 同题库尚未发送的旧 session_update 直接折叠替换为最新一份，节省离线队列体积
    if (ev.domain === 'session' && ev.action === 'session_update') {
      const d = ev.data as { course?: string; session?: SavedQuizSession | null }
      const courseKey = d.course || d.session?.course || ''
      if (courseKey) {
        this.outbox = this.outbox.filter((item) => {
          if (item.payload.domain !== 'session' || item.payload.action !== 'session_update') {
            return true
          }
          const prev = item.payload.data as { course?: string; session?: SavedQuizSession | null }
          const prevCourse = prev?.course || prev?.session?.course || ''
          return prevCourse !== courseKey
        })
      }
    }

    this.outbox.push({ op_id: opId, payload, created_at: now })
    await this.saveMeta()
    await this.saveOutbox()
    this.emitStatus()

    if (this.pushTimer) clearTimeout(this.pushTimer)
    this.pushTimer = setTimeout(() => {
      this.pushTimer = null
      void this.syncNow()
    }, 300)
  }

  private async uploadSnapshot(baseSeq: number): Promise<void> {
    if (!this.config?.enabled) return
    const snapshot = buildLocalSnapshot(this.userId, this.meta, this.callbacks.getCurrentPrefs())
    const ciphertext = await encryptVaultData(this.config.vaultId, this.config.vaultKey, snapshot)
    await syncTransport.saveSnapshot(this.config.serverUrl, this.config.deviceToken, {
      vault_id: this.config.vaultId,
      base_seq: baseSeq,
      ciphertext,
    })
    this.config.opsSinceSnapshot = 0
    await this.saveConfig()
  }

  async syncNow(): Promise<void> {
    if (!this.config?.enabled) return
    if (this.syncing) {
      this.pendingResync = true
      return
    }
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      this.phase = 'offline'
      this.emitStatus()
      return
    }

    this.syncing = true
    this.phase = 'syncing'
    this.lastError = ''
    this.emitStatus()

    try {
      const cfg = this.config

      // 1. 循环分批推完本地 Outbox（避免长离线后只推前 50 条）
      while (this.outbox.length > 0) {
        const batch = this.outbox.slice(0, 50)
        const encryptedOps = await Promise.all(
          batch.map(async (item) => ({
            op_id: item.op_id,
            device_id: cfg.deviceId,
            ciphertext: await encryptVaultData(cfg.vaultId, cfg.vaultKey, item.payload),
          })),
        )
        const pushRes = await syncTransport.pushOps(cfg.serverUrl, cfg.deviceToken, {
          vault_id: cfg.vaultId,
          ops: encryptedOps,
        })
        const pushedIds = new Set(batch.map((b) => b.op_id))
        this.outbox = this.outbox.filter((o) => !pushedIds.has(o.op_id))
        cfg.opsSinceSnapshot += pushRes.accepted
        await this.saveOutbox()
      }

      // 2. 拉取远端快照与增量 Ops
      let hasMore = true
      let coursesDirty = false
      let sessionDirty = false

      while (hasMore) {
        const pullRes = await syncTransport.pullOps(
          cfg.serverUrl,
          cfg.deviceToken,
          cfg.vaultId,
          cfg.lastSeq,
          200,
        )

        setApplyingRemote(true)
        try {
          if (pullRes.snapshot && cfg.lastSeq === 0) {
            const snapPlain = await decryptVaultData<SyncSnapshotPayload>(
              cfg.vaultId,
              cfg.vaultKey,
              pullRes.snapshot.ciphertext,
            )
            this.lastInitialRemoteSnapshot = snapPlain
            const merged = applyRemoteSnapshot(this.userId, snapPlain, cfg.scopes, this.meta)
            if (merged.coursesDirty) coursesDirty = true
            if (merged.sessionDirty) {
              sessionDirty = true
              if (merged.sessionsPatch && this.callbacks.onSessionsPatch) {
                this.callbacks.onSessionsPatch(merged.sessionsPatch)
              } else {
                this.callbacks.onSessionPatch(merged.sessionPatch)
              }
            }
            if (merged.prefsPatch) this.callbacks.onPrefsPatch(merged.prefsPatch)
            if (merged.shortcutsPatch) this.callbacks.onShortcutsPatch(merged.shortcutsPatch)
            cfg.lastSeq = Math.max(cfg.lastSeq, pullRes.snapshot.base_seq)
          }

          if (pullRes.ops.length > 0) {
            const remotePayloads: SyncOpPayload[] = []
            let maxSeq = cfg.lastSeq
            for (const row of pullRes.ops) {
              maxSeq = Math.max(maxSeq, row.seq)
              if (row.device_id === cfg.deviceId) continue
              const plain = await decryptVaultData<SyncOpPayload>(
                cfg.vaultId,
                cfg.vaultKey,
                row.ciphertext,
              )
              remotePayloads.push(plain)
            }
            if (remotePayloads.length > 0) {
              const merged = applyRemoteOps(this.userId, remotePayloads, cfg.scopes, this.meta)
              if (merged.coursesDirty) coursesDirty = true
              if (merged.sessionDirty) {
                sessionDirty = true
                if (merged.sessionsPatch && this.callbacks.onSessionsPatch) {
                  this.callbacks.onSessionsPatch(merged.sessionsPatch)
                } else {
                  this.callbacks.onSessionPatch(merged.sessionPatch)
                }
              }
              if (merged.prefsPatch) this.callbacks.onPrefsPatch(merged.prefsPatch)
              if (merged.shortcutsPatch) this.callbacks.onShortcutsPatch(merged.shortcutsPatch)
              if (merged.conflictCopies.length > 0) {
                this.callbacks.onConflictCopy?.(merged.conflictCopies)
              }
            }
            cfg.lastSeq = maxSeq
            cfg.opsSinceSnapshot += pullRes.ops.length
          }
        } finally {
          setApplyingRemote(false)
        }

        hasMore = pullRes.has_more
      }

      cfg.lastSyncAt = Date.now()
      await this.saveMeta()
      await this.saveConfig()

      if (coursesDirty) this.callbacks.onCoursesDirty()
      if (sessionDirty && !coursesDirty) {
        // already notified via onSessionPatch
      }

      // 超过 200 条增量后压缩上传一次加密快照
      if (cfg.opsSinceSnapshot >= SNAPSHOT_EVERY_OPS) {
        await this.uploadSnapshot(cfg.lastSeq)
      }

      this.phase = 'idle'
      this.lastError = ''
    } catch (err) {
      const status = (err as { status?: number })?.status
      this.lastError = err instanceof Error ? err.message : '同步失败'
      if (status === 401) {
        this.phase = 'error'
        this.lastError = '该设备已被移出同步空间，请重新配对或恢复'
        this.disconnectWebSocket()
      } else if (typeof navigator !== 'undefined' && !navigator.onLine) {
        this.phase = 'offline'
      } else {
        this.phase = 'error'
      }
    } finally {
      this.syncing = false
      this.emitStatus()
      if (this.pendingResync) {
        this.pendingResync = false
        void this.syncNow()
      }
    }
  }

  private connectWebSocket(): void {
    if (!this.config?.enabled || typeof WebSocket === 'undefined') return
    if (
      this.ws &&
      (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)
    ) {
      return
    }
    this.disconnectWebSocket()
    try {
      const wsUrl = buildWsUrl(
        this.config.serverUrl,
        `/api/sync/ws?vault_id=${encodeURIComponent(this.config.vaultId)}&token=${encodeURIComponent(this.config.deviceToken)}`,
      )
      const ws = new WebSocket(wsUrl)
      this.ws = ws
      ws.onopen = () => {
        this.wsRetryMs = 1500
      }
      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(String(ev.data)) as { type?: string; latest_seq?: number }
          if (
            (msg.type === 'sync_notify' || msg.type === 'hello') &&
            (msg.latest_seq ?? 0) > (this.config?.lastSeq ?? 0)
          ) {
            void this.syncNow()
          }
        } catch {
          /* ignore */
        }
      }
      ws.onclose = (ev) => {
        if (this.ws === ws) this.ws = null
        if (!this.config?.enabled || ev.code === 4001) return
        if (this.wsRetryTimer) clearTimeout(this.wsRetryTimer)
        this.wsRetryTimer = setTimeout(() => {
          this.wsRetryTimer = null
          this.connectWebSocket()
        }, this.wsRetryMs)
        this.wsRetryMs = Math.min(this.wsRetryMs * 2, 30000)
      }
    } catch {
      /* WS 失败不影响 HTTP 同步 */
    }
  }

  private disconnectWebSocket(): void {
    if (this.wsRetryTimer) {
      clearTimeout(this.wsRetryTimer)
      this.wsRetryTimer = null
    }
    if (this.ws) {
      const cur = this.ws
      this.ws = null
      cur.onclose = null
      cur.close()
    }
  }

  async refreshDevices(): Promise<SyncDeviceInfo[]> {
    if (!this.config?.enabled) return []
    try {
      const res = await syncTransport.listDevices(
        this.config.serverUrl,
        this.config.deviceToken,
        this.config.vaultId,
      )
      this.devices = res.devices
      this.emitStatus()
      return res.devices
    } catch {
      return this.devices
    }
  }

  async renameDevice(targetDeviceId: string, name: string): Promise<void> {
    if (!this.config?.enabled) return
    await syncTransport.renameDevice(this.config.serverUrl, this.config.deviceToken, {
      vault_id: this.config.vaultId,
      target_device_id: targetDeviceId,
      name,
    })
    if (targetDeviceId === this.config.deviceId) {
      this.config.deviceName = name.trim()
      await this.saveConfig()
    }
    await this.refreshDevices()
  }

  async revokeDevice(targetDeviceId: string): Promise<void> {
    if (!this.config?.enabled) return
    await syncTransport.revokeDevice(this.config.serverUrl, this.config.deviceToken, {
      vault_id: this.config.vaultId,
      target_device_id: targetDeviceId,
    })
    await this.refreshDevices()
  }

  // ===== 6 位配对码握手（Host / Guest） =====

  async pairCreate(): Promise<PairHostState> {
    if (!this.config?.enabled) throw new Error('请先开启同步')
    this.hostEphemeral = await generateEphemeralECDH()
    const res = await syncTransport.pairCreate(this.config.serverUrl, this.config.deviceToken, {
      vault_id: this.config.vaultId,
      host_device_id: this.config.deviceId,
      host_device_name: this.config.deviceName,
      host_platform: this.config.devicePlatform,
      eph_pub_a: this.hostEphemeral.publicKeyB64,
    })
    return {
      status: 'waiting',
      code: res.code,
      hostSecret: res.host_secret,
      expiresAt: res.expires_at,
    }
  }

  async pairPollHost(state: PairHostState): Promise<PairHostState> {
    if (!this.config?.enabled || !this.hostEphemeral) {
      return { ...state, status: 'expired' }
    }
    const res = await syncTransport.pairStatus(
      this.config.serverUrl,
      state.code,
      'host',
      state.hostSecret,
    )
    let sasCode = state.sasCode
    if (res.status === 'claimed' && res.eph_pub_b) {
      sasCode = await computeSasCode(this.hostEphemeral.publicKeyB64, res.eph_pub_b, state.code)
    }
    return {
      ...state,
      status: res.status,
      expiresAt: res.expires_at ?? state.expiresAt,
      guestDeviceId: res.guest_device_id ?? state.guestDeviceId,
      guestDeviceName: res.guest_device_name ?? state.guestDeviceName,
      guestPlatform: res.guest_platform ?? state.guestPlatform,
      guestEphPub: res.eph_pub_b ?? state.guestEphPub,
      sasCode,
    }
  }

  async pairApprove(state: PairHostState): Promise<void> {
    if (!this.config?.enabled || !this.hostEphemeral || !state.guestEphPub) {
      throw new Error('配对会话已失效，请重新生成')
    }
    const pairKey = await derivePairKeyBytes(
      this.hostEphemeral.privateKey,
      state.guestEphPub,
      state.code,
    )
    const sealed = await sealPairPayload(pairKey, state.code, {
      vault_id: this.config.vaultId,
      vault_key: this.config.vaultKey,
    })
    await syncTransport.pairApprove(this.config.serverUrl, this.config.deviceToken, {
      code: state.code,
      host_secret: state.hostSecret,
      sealed_payload: sealed,
    })
    // 授权后主动刷新设备列表并确保云端有最新基线快照
    void this.refreshDevices()
    void this.uploadSnapshot(this.config.lastSeq)
  }

  async pairReject(state: PairHostState): Promise<void> {
    if (!this.config?.enabled) return
    await syncTransport.pairReject(this.config.serverUrl, {
      code: state.code,
      host_secret: state.hostSecret,
    })
  }

  async pairClaim(code: string, serverUrl = '', deviceName?: string): Promise<PairGuestState> {
    const cleanUrl = normalizeServerUrl(serverUrl)
    const cleanCode = code.replace(/\D/g, '').slice(0, 6)
    if (cleanCode.length !== 6) throw new Error('请输入完整的 6 位数字配对码')

    this.guestEphemeral = await generateEphemeralECDH()
    const deviceId = this.config?.deviceId || generateVaultId()
    const name = (deviceName || '').trim() || detectDefaultDeviceName()
    const platform = detectPlatform()

    const res = await syncTransport.pairClaim(cleanUrl, {
      code: cleanCode,
      guest_device_id: deviceId,
      guest_device_name: name,
      guest_platform: platform,
      eph_pub_b: this.guestEphemeral.publicKeyB64,
    })
    const sasCode = await computeSasCode(res.eph_pub_a, this.guestEphemeral.publicKeyB64, cleanCode)

    // 临时记录待配对参数
    this.pendingGuestMeta = { serverUrl: cleanUrl, deviceId, deviceName: name, platform }

    return {
      status: 'waiting',
      code: cleanCode,
      guestSecret: res.guest_secret,
      expiresAt: res.expires_at,
      hostDeviceName: res.host_device_name,
      hostPlatform: res.host_platform,
      hostEphPub: res.eph_pub_a,
      sasCode,
    }
  }

  private pendingGuestMeta: {
    serverUrl: string
    deviceId: string
    deviceName: string
    platform: 'desktop' | 'mobile' | 'web'
  } | null = null

  async pairPollGuest(state: PairGuestState): Promise<PairGuestState> {
    const guestMeta = this.pendingGuestMeta
    if (!this.guestEphemeral || !guestMeta) return { ...state, status: 'expired' }

    const res = await syncTransport.pairStatus(
      guestMeta.serverUrl,
      state.code,
      'guest',
      state.guestSecret,
    )
    if (res.status === 'approved' && res.sealed_payload && res.guest_token && res.vault_id) {
      const hostPub = res.eph_pub_a || state.hostEphPub || ''
      const pairKey = await derivePairKeyBytes(this.guestEphemeral.privateKey, hostPub, state.code)
      const unsealed = await unsealPairPayload(pairKey, state.code, res.sealed_payload)

      this.config = {
        enabled: true,
        serverUrl: guestMeta.serverUrl,
        vaultId: unsealed.vault_id,
        vaultKey: unsealed.vault_key,
        deviceId: guestMeta.deviceId,
        deviceName: guestMeta.deviceName,
        devicePlatform: guestMeta.platform,
        deviceToken: res.guest_token,
        lastSeq: 0,
        lastSyncAt: 0,
        opsSinceSnapshot: 0,
        scopes: { ...DEFAULT_SYNC_SCOPES },
      }
      this.meta = emptyMetaState()
      this.outbox = []
      await this.saveConfig()
      await this.saveMeta()
      await this.saveOutbox()

      const preLocal = capturePreMergeLocalData(this.userId)
      this.lastInitialRemoteSnapshot = null
      this.pendingGuestMeta = null
      this.guestEphemeral = null
      this.phase = 'idle'
      this.emitStatus()
      this.connectWebSocket()
      await this.syncNow()
      await this.reconcileAndPushPreLocal(preLocal)
      await this.refreshDevices()
      return { ...state, status: 'approved' }
    }
    if (res.status === 'rejected' || res.status === 'expired') {
      this.pendingGuestMeta = null
      this.guestEphemeral = null
      return { ...state, status: res.status }
    }
    return state
  }

  // ===== 题库只读分享码（8 位） =====

  async createBankShare(
    serverUrl: string,
    payload: {
      meta: { course_name: string; chapter_names?: Record<string, string> }
      chapters: Record<string, unknown[]>
      ttl_hours?: number
    },
  ): Promise<ShareBankCreated> {
    return syncTransport.createShare(serverUrl, payload)
  }

  async getBankShare(serverUrl: string, code: string): Promise<ShareBankPreview> {
    return syncTransport.getShare(serverUrl, code)
  }

  getServerUrl(): string {
    return this.config?.serverUrl ?? ''
  }

  getDeviceName(): string {
    return this.config?.deviceName ?? detectDefaultDeviceName()
  }
}
