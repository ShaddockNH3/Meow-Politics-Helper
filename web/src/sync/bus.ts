import type { SyncAction, SyncDomain } from '@/types/sync'

export interface LocalMutationEvent {
  userId: string
  domain: SyncDomain
  action: SyncAction
  data: unknown
}

type MutationListener = (event: LocalMutationEvent) => void

let listener: MutationListener | null = null
let applyingRemote = false

export function setMutationListener(fn: MutationListener | null): void {
  listener = fn
}

export function setApplyingRemote(flag: boolean): void {
  applyingRemote = flag
}

export function isApplyingRemote(): boolean {
  return applyingRemote
}

export function emitLocalMutation(
  userId: string,
  domain: SyncDomain,
  action: SyncAction,
  data: unknown,
): void {
  if (applyingRemote || !listener) return
  try {
    listener({ userId, domain, action, data })
  } catch {
    /* 同步旁路异常不阻断本地刷题 */
  }
}
