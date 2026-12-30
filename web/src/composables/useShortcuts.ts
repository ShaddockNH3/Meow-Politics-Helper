export interface ShortcutConfig {
  options: Record<string, string>
  submit: string
  previous: string
  next: string
  flag: string
  back: string
}

const DEFAULT_SHORTCUTS: ShortcutConfig = {
  options: { A: 'A', B: 'B', C: 'C', D: 'D', E: 'E' },
  submit: 'Enter',
  previous: 'ArrowLeft',
  next: 'ArrowRight',
  flag: 'M',
  back: 'Escape',
}

const ALIASES: Record<string, string> = {
  esc: 'Escape',
  escape: 'Escape',
  enter: 'Enter',
  回车: 'Enter',
  left: 'ArrowLeft',
  arrowleft: 'ArrowLeft',
  左: 'ArrowLeft',
  right: 'ArrowRight',
  arrowright: 'ArrowRight',
  右: 'ArrowRight',
}

export function normalizeKey(value?: string): string {
  const text = String(value || '').trim()
  if (!text) return ''
  const lower = text.toLowerCase()
  if (ALIASES[lower]) return ALIASES[lower]
  return text.length === 1 ? text.toUpperCase() : text
}

export function formatKeyLabel(key?: string): string {
  switch (key) {
    case 'ArrowLeft':
      return '←'
    case 'ArrowRight':
      return '→'
    case 'ArrowUp':
      return '↑'
    case 'ArrowDown':
      return '↓'
    case 'Escape':
      return 'Esc'
    case 'Enter':
      return 'Enter'
    case ' ':
      return 'Space'
    default:
      return String(key || '').toUpperCase()
  }
}

export function cloneDefaultShortcuts(): ShortcutConfig {
  return {
    options: { ...DEFAULT_SHORTCUTS.options },
    submit: DEFAULT_SHORTCUTS.submit,
    previous: DEFAULT_SHORTCUTS.previous,
    next: DEFAULT_SHORTCUTS.next,
    flag: DEFAULT_SHORTCUTS.flag,
    back: DEFAULT_SHORTCUTS.back,
  }
}

import { emitLocalMutation } from '@/sync/bus'
const storageKey = (userId: string) => `quizAppShortcuts:${userId}`

export function loadShortcuts(userId?: string): ShortcutConfig {
  if (!userId) return cloneDefaultShortcuts()
  try {
    const raw = localStorage.getItem(storageKey(userId))
    if (!raw) return cloneDefaultShortcuts()
    const saved = JSON.parse(raw) as Partial<ShortcutConfig>
    return {
      options: { ...DEFAULT_SHORTCUTS.options, ...(saved.options || {}) },
      submit: normalizeKey(saved.submit) || DEFAULT_SHORTCUTS.submit,
      previous: normalizeKey(saved.previous) || DEFAULT_SHORTCUTS.previous,
      next: normalizeKey(saved.next) || DEFAULT_SHORTCUTS.next,
      flag: normalizeKey(saved.flag) || DEFAULT_SHORTCUTS.flag,
      back: normalizeKey(saved.back) || DEFAULT_SHORTCUTS.back,
    }
  } catch {
    return cloneDefaultShortcuts()
  }
}

export function saveShortcuts(userId: string, shortcuts: ShortcutConfig): void {
  if (!userId) return
  try {
    localStorage.setItem(storageKey(userId), JSON.stringify(shortcuts))
  } catch {
    /* ignore */
  }
  emitLocalMutation(userId, 'shortcuts', 'shortcuts_update', {
    shortcuts: { ...shortcuts, options: { ...shortcuts.options } },
    updated_at: Date.now(),
  })
}

export function resetShortcuts(userId: string): ShortcutConfig {
  try {
    localStorage.removeItem(storageKey(userId))
  } catch {
    /* ignore */
  }
  return cloneDefaultShortcuts()
}

export function findShortcutConflict(
  shortcuts: ShortcutConfig,
  targetField: string,
  candidateKey: string,
): string | null {
  const norm = normalizeKey(candidateKey)
  if (!norm) return null
  for (const [opt, k] of Object.entries(shortcuts.options)) {
    const field = `options.${opt}`
    if (field !== targetField && normalizeKey(k) === norm) {
      return `选项 ${opt}`
    }
  }
  const labels: Array<[keyof Omit<ShortcutConfig, 'options'>, string]> = [
    ['submit', '提交 / 下一题'],
    ['previous', '上一题'],
    ['next', '下一题 / 跳过'],
    ['flag', '标记题目'],
    ['back', '返回'],
  ]
  for (const [field, label] of labels) {
    if (field !== targetField && normalizeKey(shortcuts[field]) === norm) {
      return label
    }
  }
  return null
}

export const defaultShortcuts = DEFAULT_SHORTCUTS
