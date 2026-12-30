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
import type {
  IncorrectRecord,
  QuestionStat,
  QuizPreferences,
  SavedQuizSession,
  SavedQuizSessionsMap,
} from '@/types/quiz'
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
  SyncAction,
  SyncDomain,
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
    sessionSavedAtMap: {},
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
  sessionsPatch: SavedQuizSessionsMap | null
  conflictCopies: string[]
}

function isSameQuestionSequence(a: SavedQuizSession, b: SavedQuizSession): boolean {
  if (!Array.isArray(a.questions) || !Array.isArray(b.questions)) return false
  if (a.questions.length !== b.questions.length) return false
  for (let i = 0; i < a.questions.length; i++) {
    if (a.questions[i]?.quiz_question_id !== b.questions[i]?.quiz_question_id) return false
  }
  return true
}

function hasExtraOrNewerAnswers(
  localSess: SavedQuizSession,
  remoteSess: SavedQuizSession,
): boolean {
  const localAnswers = localSess.answers || {}
  const remoteAnswers = remoteSess.answers || {}
  for (const [key, remoteRec] of Object.entries(remoteAnswers)) {
    const idx = Number(key)
    const localRec = localAnswers[idx]
    if (!localRec) return true
    const remoteAt = remoteRec.answeredAt ?? remoteSess.savedAt ?? 0
    const localAt = localRec.answeredAt ?? localSess.savedAt ?? 0
    if (remoteAt > localAt) return true
  }
  return false
}

// 同一题库并发刷题时，若题序一致则按单题 answeredAt（缺省回退会话 savedAt）逐题合并
export function mergeCourseSessions(
  localSess: SavedQuizSession | undefined,
  remoteSess: SavedQuizSession,
): SavedQuizSession {
  if (!localSess) return remoteSess
  if (!isSameQuestionSequence(localSess, remoteSess)) {
    return (remoteSess.savedAt || 0) >= (localSess.savedAt || 0) ? remoteSess : localSess
  }
  const remoteNewer = (remoteSess.savedAt || 0) >= (localSess.savedAt || 0)
  const localAnswers = localSess.answers || {}
  const remoteAnswers = remoteSess.answers || {}
  const mergedAnswers: SavedQuizSession['answers'] = {}
  const allKeys = new Set([...Object.keys(localAnswers), ...Object.keys(remoteAnswers)])
  for (const key of allKeys) {
    const idx = Number(key)
    const localRec = localAnswers[idx]
    const remoteRec = remoteAnswers[idx]
    if (localRec && !remoteRec) {
      mergedAnswers[idx] = localRec
    } else if (remoteRec && !localRec) {
      mergedAnswers[idx] = remoteRec
    } else if (localRec && remoteRec) {
      const localAt = localRec.answeredAt ?? localSess.savedAt ?? 0
      const remoteAt = remoteRec.answeredAt ?? remoteSess.savedAt ?? 0
      mergedAnswers[idx] = remoteAt >= localAt ? remoteRec : localRec
    }
  }
  const mergedFlagged = remoteNewer
    ? { ...(localSess.flagged || {}), ...(remoteSess.flagged || {}) }
    : { ...(remoteSess.flagged || {}), ...(localSess.flagged || {}) }
  const answered = Object.keys(mergedAnswers).length
  const correct = Object.values(mergedAnswers).filter((a) => a.correct).length
  const base = remoteNewer ? remoteSess : localSess
  return {
    ...base,
    answers: mergedAnswers,
    flagged: mergedFlagged,
    results: { answered, correct },
    savedAt: Math.max(localSess.savedAt || 0, remoteSess.savedAt || 0),
  }
}

function readLocalSessionsMap(userId: string): SavedQuizSessionsMap {
  const map: SavedQuizSessionsMap = {}
  try {
    const raw = localStorage.getItem(`quizAppSessions:v52:${userId}`)
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, unknown>
      if (parsed && typeof parsed === 'object') {
        for (const [k, v] of Object.entries(parsed)) {
          const sess = v as SavedQuizSession | null
          if (
            sess &&
            typeof sess.course === 'string' &&
            Array.isArray(sess.questions) &&
            sess.questions.length
          ) {
            map[k] = sess
          }
        }
      }
    }
  } catch {
    /* ignore */
  }
  try {
    const legacyRaw = localStorage.getItem(`quizAppSession:v43:${userId}`)
    if (legacyRaw) {
      const legacy = JSON.parse(legacyRaw) as SavedQuizSession | null
      if (
        legacy &&
        typeof legacy.course === 'string' &&
        Array.isArray(legacy.questions) &&
        legacy.questions.length
      ) {
        const cur = map[legacy.course]
        if (!cur || (legacy.savedAt || 0) > (cur.savedAt || 0)) {
          map[legacy.course] = legacy
        }
      }
    }
  } catch {
    /* ignore */
  }
  return map
}

function latestSessionFromMap(map: SavedQuizSessionsMap): SavedQuizSession | null {
  let latest: SavedQuizSession | null = null
  for (const s of Object.values(map)) {
    if (!latest || (s.savedAt || 0) > (latest.savedAt || 0)) latest = s
  }
  return latest
}

function writeLocalSessionsMap(userId: string, map: SavedQuizSessionsMap): void {
  try {
    localStorage.setItem(`quizAppSessions:v52:${userId}`, JSON.stringify(map))
    const latest = latestSessionFromMap(map)
    const legacyKey = `quizAppSession:v43:${userId}`
    if (!latest) localStorage.removeItem(legacyKey)
    else localStorage.setItem(legacyKey, JSON.stringify(latest))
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
  const sessions = readLocalSessionsMap(userId)
  const session = latestSessionFromMap(sessions)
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
    sessions,
    prefs: { value: prefs, updated_at: meta.prefsUpdatedAt || Date.now() },
    shortcuts: { value: shortcuts, updated_at: meta.shortcutsUpdatedAt || 0 },
  }
}

export interface PreMergeLocalData {
  stats: Record<string, QuestionStat>
  incorrectBooks: Record<string, IncorrectRecord[]>
  customBanks: ReturnType<typeof loadCustomBanksMap>
  sessions: SavedQuizSessionsMap
}

export function capturePreMergeLocalData(userId: string): PreMergeLocalData {
  const stats = loadStatsMap(userId)
  const courses = loadIncorrectCoursesIndex(userId)
  const incorrectBooks: Record<string, IncorrectRecord[]> = {}
  for (const course of courses) {
    const book = getIncorrectBook(userId, course)
    if (book.length) incorrectBooks[course] = book.map((r) => ({ ...r }))
  }
  const customBanks = loadCustomBanksMap(userId)
  const sessions = readLocalSessionsMap(userId)
  return {
    stats: structuredClone(stats),
    incorrectBooks,
    customBanks: structuredClone(customBanks),
    sessions: structuredClone(sessions),
  }
}

export interface ReconcileOpDraft {
  domain: SyncDomain
  action: SyncAction
  data: unknown
}

// Guest 首次配对或恢复接入后，计算本机原有历史中云端快照尚缺失的增量，反推回云端防丢数据
export function buildReconcileOpsAfterPull(
  preLocal: PreMergeLocalData,
  remoteSnap: SyncSnapshotPayload | null,
  scopes: SyncScopePrefs,
  meta: SyncMetaState,
): ReconcileOpDraft[] {
  const drafts: ReconcileOpDraft[] = []
  const now = Date.now()

  if (scopes.customBanks) {
    const remoteBanks = remoteSnap?.custom_banks || {}
    for (const [courseKey, bank] of Object.entries(preLocal.customBanks)) {
      const localTs = Date.parse(bank?.meta?.updated_at || '') || now
      const tombTs = meta.bankTombstones[courseKey] || 0
      if (tombTs > 0 && tombTs >= localTs) continue
      const remote = remoteBanks[courseKey]
      const remoteTs = Date.parse(remote?.meta?.updated_at || '') || 0
      if (!remote || localTs > remoteTs) {
        drafts.push({
          domain: 'custom_bank',
          action: 'bank_upsert',
          data: {
            course_key: courseKey,
            meta: bank.meta,
            chapters: bank.chapters,
            updated_at: localTs,
          } satisfies BankUpsertData,
        })
      }
    }
  }

  if (scopes.statsAndIncorrect) {
    const remoteStats = remoteSnap?.stats || {}
    for (const [statKey, localStat] of Object.entries(preLocal.stats)) {
      const remote = remoteStats[statKey]
      const correctDelta = Math.max(
        0,
        (localStat.correct_count || 0) - (remote?.correct_count || 0),
      )
      const errorDelta = Math.max(0, (localStat.error_count || 0) - (remote?.error_count || 0))
      if (correctDelta > 0 || errorDelta > 0) {
        drafts.push({
          domain: 'stats',
          action: 'stat_delta',
          data: {
            course: localStat.course_key || '',
            chapter: localStat.original_chapter_key || '',
            question_number: localStat.original_question_number || '',
            correct_delta: correctDelta,
            error_delta: errorDelta,
            last_answered: localStat.last_answered || new Date(now).toISOString(),
          } satisfies StatDeltaData,
        })
      }
    }

    for (const [course, localBook] of Object.entries(preLocal.incorrectBooks)) {
      const remoteBook = remoteSnap?.incorrect_books?.[course] || []
      const remoteKeys = new Set(
        remoteBook.map((r) => incorrectItemKey(course, r.original_chapter, r.question_number)),
      )
      for (const rec of localBook) {
        const key = incorrectItemKey(course, rec.original_chapter, rec.question_number)
        if (remoteKeys.has(key)) continue
        const recTs = Date.parse(rec.timestamp || '') || now
        const tombTs = meta.incorrectTombstones[key] || 0
        if (tombTs > 0 && tombTs >= recTs) continue
        if (meta.lastClearAt > 0 && recTs <= meta.lastClearAt) continue
        drafts.push({
          domain: 'incorrect',
          action: 'incorrect_upsert',
          data: {
            course,
            record: rec,
            updated_at: recTs,
          } satisfies IncorrectUpsertData,
        })
      }
    }
  }

  if (scopes.session) {
    const remoteSessions: SavedQuizSessionsMap = {
      ...(remoteSnap?.sessions || {}),
    }
    if (remoteSnap?.session?.course && !remoteSessions[remoteSnap.session.course]) {
      remoteSessions[remoteSnap.session.course] = remoteSnap.session
    }
    for (const [courseKey, localSess] of Object.entries(preLocal.sessions)) {
      if (!Object.keys(localSess.answers || {}).length) continue
      const remoteSess = remoteSessions[courseKey]
      if (!remoteSess || (localSess.savedAt || 0) > (remoteSess.savedAt || 0)) {
        drafts.push({
          domain: 'session',
          action: 'session_update',
          data: {
            course: courseKey,
            session: localSess,
            saved_at: localSess.savedAt || now,
            device_name: localSess.deviceName || '',
          } satisfies SessionUpdateData,
        })
      }
    }
  }

  return drafts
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
    sessionsPatch: null,
    conflictCopies: [],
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

  if (scopes.session) {
    const remoteMap: SavedQuizSessionsMap = { ...(snapshot.sessions || {}) }
    if (snapshot.session?.course && !remoteMap[snapshot.session.course]) {
      remoteMap[snapshot.session.course] = snapshot.session
    }
    const localMap = readLocalSessionsMap(userId)
    meta.sessionSavedAtMap = meta.sessionSavedAtMap || {}
    let changed = false
    for (const [courseKey, remoteSess] of Object.entries(remoteMap)) {
      if (!remoteSess) continue
      const localSess = localMap[courseKey]
      const remoteTs = remoteSess.savedAt || 0
      const localTs = Math.max(localSess?.savedAt || 0, meta.sessionSavedAtMap[courseKey] || 0)
      const canUnionMerge =
        Boolean(localSess) &&
        isSameQuestionSequence(localSess, remoteSess) &&
        hasExtraOrNewerAnswers(localSess, remoteSess)
      if (remoteTs > localTs || canUnionMerge) {
        const merged = mergeCourseSessions(localSess, remoteSess)
        localMap[courseKey] = merged
        meta.sessionSavedAtMap[courseKey] = Math.max(localTs, remoteTs)
        meta.sessionSavedAt = Math.max(meta.sessionSavedAt || 0, remoteTs)
        changed = true
      }
    }
    if (changed) {
      writeLocalSessionsMap(userId, localMap)
      result.sessionDirty = true
      result.sessionsPatch = localMap
      result.sessionPatch = latestSessionFromMap(localMap)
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
    sessionsPatch: null,
    conflictCopies: [],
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
            const copyName = `${olderBank.meta.course_name}（冲突副本）`
            localBanks[conflictKey] = {
              meta: {
                ...olderBank.meta,
                course_key: conflictKey,
                course_name: copyName,
                updated_at: new Date().toISOString(),
              },
              chapters: olderBank.chapters,
            }
            result.conflictCopies.push(copyName)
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
      const courseKey = d.course || d.session?.course || ''
      const localMap = readLocalSessionsMap(userId)
      meta.sessionSavedAtMap = meta.sessionSavedAtMap || {}
      if (courseKey) {
        const localSess = localMap[courseKey]
        const localTs = Math.max(localSess?.savedAt || 0, meta.sessionSavedAtMap[courseKey] || 0)
        const remoteWithMeta = d.session
          ? {
              ...d.session,
              savedAt: d.saved_at,
              deviceName: d.device_name || d.session.deviceName,
            }
          : null
        const canUnionMerge =
          Boolean(localSess && remoteWithMeta) &&
          isSameQuestionSequence(localSess, remoteWithMeta as SavedQuizSession) &&
          hasExtraOrNewerAnswers(localSess, remoteWithMeta as SavedQuizSession)
        if (d.saved_at > localTs || canUnionMerge) {
          meta.sessionSavedAtMap[courseKey] = Math.max(localTs, d.saved_at)
          meta.sessionSavedAt = Math.max(meta.sessionSavedAt || 0, d.saved_at)
          if (remoteWithMeta) {
            localMap[courseKey] = mergeCourseSessions(localSess, remoteWithMeta)
          } else {
            delete localMap[courseKey]
          }
          writeLocalSessionsMap(userId, localMap)
          result.sessionDirty = true
          result.sessionsPatch = localMap
          result.sessionPatch = latestSessionFromMap(localMap)
        }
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
