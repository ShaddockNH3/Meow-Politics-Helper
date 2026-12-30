import {
  clearUserLocalData,
  getIncorrectBook,
  loadCustomBanksMap,
  loadIncorrectCoursesIndex,
  loadStatsMap,
  saveCustomBanksMap,
  saveStatsMap,
  setIncorrectBook,
} from '@/api/local/storage'
import { loadShortcuts, saveShortcuts } from '@/composables/useShortcuts'
import type { IncorrectRecord, QuestionStat, QuizPreferences, SavedQuizSession } from '@/types/quiz'
import type {
  BankDeleteData,
  BankUpsertData,
  IncorrectClearData,
  IncorrectDeleteData,
  IncorrectUpsertData,
  PrefsUpdateData,
  SessionUpdateData,
  ShortcutsUpdateData,
  StatDeltaData,
  SyncMetaState,
  SyncOpPayload,
  SyncScopePrefs,
  SyncSnapshotPayload,
} from '@/types/sync'

const MAX_APPLIED_STAT_OPS = 5000

export function emptyMetaState(): SyncMetaState {
  return {
    appliedStatOps: [],
    incorrectTimestamps: {},
    incorrectTombstones: {},
    bankTombstones: {},
    lastClearAt: 0,
    prefsUpdatedAt: 0,
    shortcutsUpdatedAt: 0,
    sessionSavedAt: 0,
  }
}

export function incorrectItemKey(course: string, chapter: string, qNum: string): string {
  return `${course}\0${chapter}\0${qNum}`
}

function recordAppliedOp(appliedSet: Set<string>, list: string[], opId: string): void {
  if (appliedSet.has(opId)) return
  appliedSet.add(opId)
  list.push(opId)
  if (list.length > MAX_APPLIED_STAT_OPS) {
    const removed = list.splice(0, list.length - MAX_APPLIED_STAT_OPS)
    for (const id of removed) appliedSet.delete(id)
  }
}

export interface MergeResult {
  coursesDirty: boolean
  sessionDirty: boolean
  prefsPatch: QuizPreferences | null
  shortcutsPatch: ShortcutsUpdateData['shortcuts'] | null
  sessionPatch: SavedQuizSession | null
}

function readLocalSession(userId: string): SavedQuizSession | null {
  try {
    const raw = localStorage.getItem(`quizAppSession:v43:${userId}`)
    if (!raw) return null
    return JSON.parse(raw) as SavedQuizSession
  } catch {
    return null
  }
}

function writeLocalSession(userId: string, session: SavedQuizSession | null): void {
  try {
    const key = `quizAppSession:v43:${userId}`
    if (!session) localStorage.removeItem(key)
    else localStorage.setItem(key, JSON.stringify(session))
  } catch {
    /* ignore */
  }
}

export function buildLocalSnapshot(
  userId: string,
  meta: SyncMetaState,
  prefs: QuizPreferences,
): SyncSnapshotPayload {
  const stats = loadStatsMap(userId)
  const courses = loadIncorrectCoursesIndex(userId)
  const incorrectBooks: Record<string, IncorrectRecord[]> = {}
  for (const course of courses) {
    const book = getIncorrectBook(userId, course)
    if (book.length) incorrectBooks[course] = book
  }
  const customBanks = loadCustomBanksMap(userId)
  const session = readLocalSession(userId)
  const shortcuts = loadShortcuts(userId)

  return {
    v: 1,
    generated_at: Date.now(),
    stats,
    applied_stat_ops: meta.appliedStatOps.slice(-MAX_APPLIED_STAT_OPS),
    incorrect_books: incorrectBooks,
    incorrect_timestamps: meta.incorrectTimestamps,
    incorrect_tombstones: meta.incorrectTombstones,
    custom_banks: customBanks,
    bank_tombstones: meta.bankTombstones,
    session,
    prefs: { value: prefs, updated_at: meta.prefsUpdatedAt || Date.now() },
    shortcuts: { value: shortcuts, updated_at: meta.shortcutsUpdatedAt || 0 },
  }
}

export function applyRemoteSnapshot(
  userId: string,
  snapshot: SyncSnapshotPayload,
  scopes: SyncScopePrefs,
  meta: SyncMetaState,
): MergeResult {
  const result: MergeResult = {
    coursesDirty: false,
    sessionDirty: false,
    prefsPatch: null,
    shortcutsPatch: null,
    sessionPatch: null,
  }
  if (!snapshot) return result

  if (scopes.statsAndIncorrect) {
    const localStats = loadStatsMap(userId)
    const appliedSet = new Set(meta.appliedStatOps)
    for (const [k, remoteStat] of Object.entries(snapshot.stats || {})) {
      const local = localStats[k]
      if (!local) {
        localStats[k] = remoteStat
      } else {
        localStats[k] = {
          ...local,
          correct_count: Math.max(local.correct_count || 0, remoteStat.correct_count || 0),
          error_count: Math.max(local.error_count || 0, remoteStat.error_count || 0),
          last_answered:
            (remoteStat.last_answered || '') > (local.last_answered || '')
              ? remoteStat.last_answered
              : local.last_answered,
        }
      }
    }
    saveStatsMap(userId, localStats)
    for (const opId of snapshot.applied_stat_ops || []) {
      recordAppliedOp(appliedSet, meta.appliedStatOps, opId)
    }

    // 合并错题本与墓碑
    for (const [k, ts] of Object.entries(snapshot.incorrect_tombstones || {})) {
      meta.incorrectTombstones[k] = Math.max(meta.incorrectTombstones[k] || 0, ts)
    }
    for (const [k, ts] of Object.entries(snapshot.incorrect_timestamps || {})) {
      meta.incorrectTimestamps[k] = Math.max(meta.incorrectTimestamps[k] || 0, ts)
    }

    const allCourses = new Set([
      ...loadIncorrectCoursesIndex(userId),
      ...Object.keys(snapshot.incorrect_books || {}),
    ])
    for (const course of allCourses) {
      const localBook = getIncorrectBook(userId, course)
      const remoteBook = snapshot.incorrect_books?.[course] || []
      const map = new Map<string, IncorrectRecord>()
      for (const rec of localBook) {
        map.set(incorrectItemKey(course, rec.original_chapter, rec.question_number), rec)
      }
      for (const rec of remoteBook) {
        const key = incorrectItemKey(course, rec.original_chapter, rec.question_number)
        const tombTs = meta.incorrectTombstones[key] || 0
        const recTs = snapshot.incorrect_timestamps?.[key] || Date.parse(rec.timestamp || '') || 0
        if (tombTs >= recTs && tombTs > 0) continue
        if (!map.has(key)) map.set(key, rec)
      }
      // 剔除被远端墓碑覆盖的本地项
      const filtered = Array.from(map.entries())
        .filter(([key, rec]) => {
          const tombTs = meta.incorrectTombstones[key] || 0
          const upTs = meta.incorrectTimestamps[key] || Date.parse(rec.timestamp || '') || 0
          return !(tombTs > 0 && tombTs >= upTs)
        })
        .map(([, rec]) => rec)
      setIncorrectBook(userId, course, filtered)
    }
    result.coursesDirty = true
  }

  if (scopes.customBanks) {
    const localBanks = loadCustomBanksMap(userId)
    for (const [k, ts] of Object.entries(snapshot.bank_tombstones || {})) {
      meta.bankTombstones[k] = Math.max(meta.bankTombstones[k] || 0, ts)
    }
    for (const [key, remoteBank] of Object.entries(snapshot.custom_banks || {})) {
      const remoteTs = Date.parse(remoteBank?.meta?.updated_at || '') || 0
      const tombTs = meta.bankTombstones[key] || 0
      if (tombTs > 0 && tombTs >= remoteTs) continue
      const local = localBanks[key]
      const localTs = Date.parse(local?.meta?.updated_at || '') || 0
      if (!local || remoteTs > localTs) {
        localBanks[key] = remoteBank
        result.coursesDirty = true
      }
    }
    for (const key of Object.keys(localBanks)) {
      const tombTs = meta.bankTombstones[key] || 0
      const localTs = Date.parse(localBanks[key]?.meta?.updated_at || '') || 0
      if (tombTs > 0 && tombTs >= localTs) {
        delete localBanks[key]
        result.coursesDirty = true
      }
    }
    saveCustomBanksMap(userId, localBanks)
  }

  if (scopes.session && snapshot.session) {
    const remoteTs = snapshot.session.savedAt || 0
    const localTs = readLocalSession(userId)?.savedAt || meta.sessionSavedAt || 0
    if (remoteTs > localTs) {
      writeLocalSession(userId, snapshot.session)
      meta.sessionSavedAt = remoteTs
      result.sessionDirty = true
      result.sessionPatch = snapshot.session
    }
  }

  if (scopes.prefs && snapshot.prefs && snapshot.prefs.updated_at > meta.prefsUpdatedAt) {
    meta.prefsUpdatedAt = snapshot.prefs.updated_at
    result.prefsPatch = snapshot.prefs.value
  }

  if (
    scopes.shortcuts &&
    snapshot.shortcuts &&
    snapshot.shortcuts.updated_at > meta.shortcutsUpdatedAt
  ) {
    meta.shortcutsUpdatedAt = snapshot.shortcuts.updated_at
    saveShortcuts(userId, snapshot.shortcuts.value)
    result.shortcutsPatch = snapshot.shortcuts.value
  }

  return result
}

export function applyRemoteOps(
  userId: string,
  ops: SyncOpPayload[],
  scopes: SyncScopePrefs,
  meta: SyncMetaState,
): MergeResult {
  const result: MergeResult = {
    coursesDirty: false,
    sessionDirty: false,
    prefsPatch: null,
    shortcutsPatch: null,
    sessionPatch: null,
  }
  const appliedSet = new Set(meta.appliedStatOps)

  for (const op of ops) {
    if (!op || !op.op_id) continue

    if (op.domain === 'stats' && op.action === 'stat_delta' && scopes.statsAndIncorrect) {
      if (appliedSet.has(op.op_id)) continue
      const d = op.data as StatDeltaData
      const stats = loadStatsMap(userId)
      const statKey = `${d.course}_${d.chapter}_${d.question_number}`
      const cur: QuestionStat = stats[statKey] || {
        course_key: d.course,
        original_chapter_key: d.chapter,
        original_question_number: d.question_number,
        correct_count: 0,
        error_count: 0,
        last_answered: '',
      }
      cur.correct_count = (cur.correct_count || 0) + (d.correct_delta || 0)
      cur.error_count = (cur.error_count || 0) + (d.error_delta || 0)
      if ((d.last_answered || '') > (cur.last_answered || '')) {
        cur.last_answered = d.last_answered
      }
      stats[statKey] = cur
      saveStatsMap(userId, stats)
      recordAppliedOp(appliedSet, meta.appliedStatOps, op.op_id)
      continue
    }

    if (op.domain === 'incorrect' && scopes.statsAndIncorrect) {
      if (op.action === 'incorrect_clear') {
        const d = op.data as IncorrectClearData
        if (d.cleared_at > meta.lastClearAt) {
          meta.lastClearAt = d.cleared_at
          clearUserLocalData(userId)
          result.coursesDirty = true
        }
      } else if (op.action === 'incorrect_upsert') {
        const d = op.data as IncorrectUpsertData
        const key = incorrectItemKey(d.course, d.record.original_chapter, d.record.question_number)
        const tombTs = meta.incorrectTombstones[key] || 0
        if (d.updated_at <= tombTs || d.updated_at <= meta.lastClearAt) continue
        meta.incorrectTimestamps[key] = Math.max(meta.incorrectTimestamps[key] || 0, d.updated_at)
        const book = getIncorrectBook(userId, d.course)
        const exists = book.some(
          (r) =>
            r.original_chapter === d.record.original_chapter &&
            (r.question_number === d.record.question_number ||
              r.question_text === d.record.question_text),
        )
        if (!exists) {
          book.push(d.record)
          setIncorrectBook(userId, d.course, book)
          result.coursesDirty = true
        }
      } else if (op.action === 'incorrect_delete') {
        const d = op.data as IncorrectDeleteData
        const key = incorrectItemKey(d.course, d.original_chapter, d.question_number)
        const prevUp = meta.incorrectTimestamps[key] || 0
        meta.incorrectTombstones[key] = Math.max(meta.incorrectTombstones[key] || 0, d.deleted_at)
        if (d.deleted_at >= prevUp) {
          const book = getIncorrectBook(userId, d.course)
          const next = book.filter(
            (r) =>
              !(
                r.original_chapter === d.original_chapter && r.question_number === d.question_number
              ),
          )
          if (next.length !== book.length) {
            setIncorrectBook(userId, d.course, next)
            result.coursesDirty = true
          }
        }
      }
      continue
    }

    if (op.domain === 'custom_bank' && scopes.customBanks) {
      const localBanks = loadCustomBanksMap(userId)
      if (op.action === 'bank_upsert') {
        const d = op.data as BankUpsertData
        const tombTs = meta.bankTombstones[d.course_key] || 0
        if (d.updated_at <= tombTs) continue
        const local = localBanks[d.course_key]
        const localTs = Date.parse(local?.meta?.updated_at || '') || 0

        // 检测离线并发编辑：若本地存在更新且与 base_updated_at 不一致且内容不同，则另存冲突副本防丢题
        if (
          local &&
          d.base_updated_at !== undefined &&
          localTs > 0 &&
          localTs !== d.base_updated_at &&
          JSON.stringify(local.chapters) !== JSON.stringify(d.chapters)
        ) {
          const shortTs = String(Math.floor(Math.min(localTs, d.updated_at) / 1000) % 100000)
          const conflictKey = `${d.course_key}_c${shortTs}`
          const olderBank = d.updated_at >= localTs ? local : { meta: d.meta, chapters: d.chapters }
          if (!localBanks[conflictKey]) {
            localBanks[conflictKey] = {
              meta: {
                ...olderBank.meta,
                course_key: conflictKey,
                course_name: `${olderBank.meta.course_name}（冲突副本）`,
                updated_at: new Date().toISOString(),
              },
              chapters: olderBank.chapters,
            }
          }
          if (d.updated_at >= localTs) {
            localBanks[d.course_key] = { meta: d.meta, chapters: d.chapters }
          }
          saveCustomBanksMap(userId, localBanks)
          result.coursesDirty = true
        } else if (!local || d.updated_at >= localTs) {
          localBanks[d.course_key] = { meta: d.meta, chapters: d.chapters }
          saveCustomBanksMap(userId, localBanks)
          result.coursesDirty = true
        }
      } else if (op.action === 'bank_delete') {
        const d = op.data as BankDeleteData
        meta.bankTombstones[d.course_key] = Math.max(
          meta.bankTombstones[d.course_key] || 0,
          d.deleted_at,
        )
        const local = localBanks[d.course_key]
        const localTs = Date.parse(local?.meta?.updated_at || '') || 0
        if (local && d.deleted_at >= localTs) {
          delete localBanks[d.course_key]
          saveCustomBanksMap(userId, localBanks)
          setIncorrectBook(userId, d.course_key, [])
          result.coursesDirty = true
        }
      }
      continue
    }

    if (op.domain === 'session' && op.action === 'session_update' && scopes.session) {
      const d = op.data as SessionUpdateData
      const localTs = readLocalSession(userId)?.savedAt || meta.sessionSavedAt || 0
      if (d.saved_at > localTs) {
        meta.sessionSavedAt = d.saved_at
        const nextSession = d.session
          ? { ...d.session, savedAt: d.saved_at, deviceName: d.device_name || d.session.deviceName }
          : null
        writeLocalSession(userId, nextSession)
        result.sessionDirty = true
        result.sessionPatch = nextSession
      }
      continue
    }

    if (op.domain === 'prefs' && op.action === 'prefs_update' && scopes.prefs) {
      const d = op.data as PrefsUpdateData
      if (d.updated_at > meta.prefsUpdatedAt) {
        meta.prefsUpdatedAt = d.updated_at
        result.prefsPatch = d.prefs
      }
      continue
    }

    if (op.domain === 'shortcuts' && op.action === 'shortcuts_update' && scopes.shortcuts) {
      const d = op.data as ShortcutsUpdateData
      if (d.updated_at > meta.shortcutsUpdatedAt) {
        meta.shortcutsUpdatedAt = d.updated_at
        saveShortcuts(userId, d.shortcuts)
        result.shortcutsPatch = d.shortcuts
      }
    }
  }

  return result
}
