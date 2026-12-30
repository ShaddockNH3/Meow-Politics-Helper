<script setup lang="ts">
import { IS_STATIC_MODE, api } from '@/api'
import AppShell from '@/components/AppShell.vue'
import AppSwitch from '@/components/ui/AppSwitch.vue'
import SyncSettingsCard from '@/components/sync/SyncSettingsCard.vue'
import ConfirmDialog from '@/components/ui/ConfirmDialog.vue'
import {
  type ShortcutConfig,
  findShortcutConflict,
  formatKeyLabel,
  loadShortcuts,
  normalizeKey,
  resetShortcuts,
  saveShortcuts,
} from '@/composables/useShortcuts'
import { refreshCourses } from '@/stores/courses'
import { GITHUB_ISSUES_URL, GITHUB_REPO_LABEL, GITHUB_REPO_URL } from '@/constants/links'
import { clearAllSavedSessions, resetQuizState } from '@/stores/quiz'
import { loadNetworkInfo, sessionState, showToast, updatePreferences } from '@/stores/session'
import { ArrowUpRight, Copy, Github, RotateCcw, Smartphone, Trash2 } from 'lucide-vue-next'
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

const route = useRoute()
const router = useRouter()
const autoPairCode = computed(() => {
  const q = route.query.pair
  return typeof q === 'string' ? q : ''
})

watch(
  autoPairCode,
  (code) => {
    if (code) {
      void router.replace({ name: 'settings', query: {} })
    }
  },
  { flush: 'post' },
)

const shortcuts = ref<ShortcutConfig>(loadShortcuts(sessionState.userId))
const capturingField = ref<string | null>(null)
const clearDialogOpen = ref(false)
const clearing = ref(false)

const SHORTCUT_FIELDS: Array<{ field: string; label: string }> = [
  { field: 'options.A', label: '选择选项 A' },
  { field: 'options.B', label: '选择选项 B' },
  { field: 'options.C', label: '选择选项 C' },
  { field: 'options.D', label: '选择选项 D' },
  { field: 'options.E', label: '选择选项 E' },
  { field: 'submit', label: '提交 / 下一题' },
  { field: 'previous', label: '上一题' },
  { field: 'next', label: '下一题 / 跳过' },
  { field: 'flag', label: '标记题目' },
]

function readField(field: string): string {
  if (field.startsWith('options.')) {
    return shortcuts.value.options[field.slice(8)] || ''
  }
  return shortcuts.value[field as keyof Omit<ShortcutConfig, 'options'>] || ''
}

function writeField(field: string, key: string) {
  if (field.startsWith('options.')) {
    shortcuts.value.options[field.slice(8)] = key
  } else {
    ;(shortcuts.value as any)[field] = key
  }
  saveShortcuts(sessionState.userId, shortcuts.value)
}

function startCapture(field: string) {
  capturingField.value = field
}

// 修复 P1-1：录制支持 Esc 取消与键位冲突检测
function onCaptureKeydown(e: KeyboardEvent) {
  if (!capturingField.value) return
  e.preventDefault()
  e.stopPropagation()
  if (e.key === 'Escape') {
    capturingField.value = null
    showToast('已取消改键')
    return
  }
  const key = normalizeKey(e.key)
  if (!key || ['SHIFT', 'CONTROL', 'META', 'ALT'].includes(key.toUpperCase())) return

  const conflict = findShortcutConflict(shortcuts.value, capturingField.value, key)
  if (conflict) {
    showToast(`键位 ${formatKeyLabel(key)} 与「${conflict}」冲突`, 'danger')
    return
  }
  writeField(capturingField.value, key)
  capturingField.value = null
  showToast(`已绑定为 ${formatKeyLabel(key)}`, 'success')
}

function handleResetShortcuts() {
  shortcuts.value = resetShortcuts(sessionState.userId)
  capturingField.value = null
  showToast('快捷键已恢复默认', 'success')
}

async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text)
    showToast('地址已复制', 'success')
  } catch {
    showToast('复制失败', 'danger')
  }
}

async function confirmClearData() {
  clearing.value = true
  try {
    await api.clearData(sessionState.userId)
    clearAllSavedSessions()
    resetQuizState()
    await refreshCourses()
    clearDialogOpen.value = false
    showToast('错题本与统计已清空', 'success')
  } catch (err) {
    showToast(err instanceof Error ? err.message : '清空失败', 'danger')
  } finally {
    clearing.value = false
  }
}

onMounted(() => {
  window.addEventListener('keydown', onCaptureKeydown, true)
  if (!IS_STATIC_MODE) {
    void loadNetworkInfo().catch(() => {
      /* ignore */
    })
  }
})

onUnmounted(() => {
  window.removeEventListener('keydown', onCaptureKeydown, true)
})
</script>

<template>
  <AppShell>
    <template #header-left>
      <h1 class="text-sm fw-emphasis m-0 truncate" style="color: var(--text-primary);">设置</h1>
    </template>

    <div class="w-full max-w-[720px] mx-auto px-4 sm:px-7 py-6 flex flex-col gap-6">
      <!-- 刷题偏好 -->
      <section class="surface-card p-5 flex flex-col gap-4">
        <h2 class="text-sm fw-emphasis m-0" style="color: var(--text-primary);">刷题偏好</h2>

        <div class="flex items-center justify-between gap-3">
          <div>
            <div class="text-sm" style="color: var(--text-primary);">单选即选即判</div>
            <div class="text-xs mt-0.5" style="color: var(--text-muted);">选择后直接提交判分</div>
          </div>
          <AppSwitch
            :model-value="sessionState.preferences.instantSingle"
            aria-label="单选即选即判"
            @update:model-value="(v) => updatePreferences({ instantSingle: v })"
          />
        </div>

        <div class="flex items-center justify-between gap-3 hairline-t pt-3.5">
          <div>
            <div class="text-sm" style="color: var(--text-primary);">答对自动下一题</div>
            <div class="text-xs mt-0.5" style="color: var(--text-muted);">答对后立即切到下一题</div>
          </div>
          <AppSwitch
            :model-value="sessionState.preferences.autoNext"
            aria-label="答对自动下一题"
            @update:model-value="(v) => updatePreferences({ autoNext: v })"
          />
        </div>

        <div class="flex items-center justify-between gap-3 hairline-t pt-3.5">
          <div>
            <div class="text-sm" style="color: var(--text-primary);">速刷遮挡答案</div>
            <div class="text-xs mt-0.5" style="color: var(--text-muted);">进入题目时先隐藏标准答案</div>
          </div>
          <AppSwitch
            :model-value="sessionState.preferences.quickHide"
            aria-label="速刷遮挡答案"
            @update:model-value="(v) => updatePreferences({ quickHide: v })"
          />
        </div>

        <div class="flex items-center justify-between gap-3 hairline-t pt-3.5">
          <div>
            <div class="text-sm" style="color: var(--text-primary);">错题答对自动移出</div>
            <div class="text-xs mt-0.5" style="color: var(--text-muted);">错题回顾答对时自动移除</div>
          </div>
          <AppSwitch
            :model-value="sessionState.preferences.autoDeleteIncorrect"
            aria-label="错题答对自动移出"
            @update:model-value="(v) => updatePreferences({ autoDeleteIncorrect: v })"
          />
        </div>
      </section>

      <!-- 跨设备同步 -->
      <SyncSettingsCard :auto-open-pair-code="autoPairCode" />

      <!-- 快捷键配置（支持冲突检测与 Esc 取消） -->
      <section class="surface-card p-5 flex flex-col gap-3">
        <div class="flex items-center justify-between gap-2">
          <h2 class="text-sm fw-emphasis m-0" style="color: var(--text-primary);">快捷键</h2>
          <button type="button" class="btn-ghost px-2 py-1 text-xs focus-ring" @click="handleResetShortcuts">
            <RotateCcw :size="12" />
            <span>恢复默认</span>
          </button>
        </div>

        <div class="flex flex-col">
          <div
            v-for="(item, idx) in SHORTCUT_FIELDS"
            :key="item.field"
            class="py-2.5 flex items-center justify-between gap-3"
            :class="idx > 0 ? 'hairline-t' : ''"
          >
            <span class="text-sm" style="color: var(--text-secondary);">{{ item.label }}</span>
            <button
              type="button"
              class="btn-secondary px-3 py-1 text-xs focus-ring min-w-[84px]"
              :style="
                capturingField === item.field
                  ? 'border-color: var(--control-active); color: var(--text-primary);'
                  : undefined
              "
              @click="startCapture(item.field)"
            >
              <span v-if="capturingField === item.field">按键 / Esc</span>
              <span v-else class="font-mono">{{ formatKeyLabel(readField(item.field)) }}</span>
            </button>
          </div>
        </div>
      </section>

      <!-- 局域网访问（仅本地单文件版显示） -->
      <section v-if="!IS_STATIC_MODE && sessionState.networkInfo" class="surface-card p-5 flex flex-col gap-3">
        <div class="flex items-center gap-2">
          <Smartphone :size="15" style="color: var(--text-secondary);" />
          <h2 class="text-sm fw-emphasis m-0" style="color: var(--text-primary);">局域网访问</h2>
        </div>
        <div v-if="sessionState.networkInfo.lan_urls?.length" class="flex flex-col gap-2">
          <div
            v-for="item in sessionState.networkInfo.lan_urls"
            :key="item.url"
            class="px-3 py-2 rounded-lg flex items-center justify-between gap-2"
            style="background: var(--bg-canvas); border: 1px solid var(--border-subtle);"
          >
            <div class="min-w-0">
              <div class="text-xs font-mono truncate" style="color: var(--text-primary);">{{ item.url }}</div>
              <div class="text-xs" style="color: var(--text-muted);">{{ item.name }}</div>
            </div>
            <button type="button" class="btn-ghost p-1.5 focus-ring shrink-0" @click="copyText(item.url)">
              <Copy :size="13" />
            </button>
          </div>
        </div>
        <p v-else class="text-xs m-0" style="color: var(--text-muted);">
          未检测到可用局域网地址
        </p>
      </section>

      <!-- 数据管理 -->
      <section class="surface-card p-5 flex items-center justify-between gap-3">
        <div>
          <div class="text-sm fw-emphasis" style="color: var(--text-primary);">清空统计与错题本</div>
          <div class="text-xs mt-0.5" style="color: var(--text-muted);">保留自定义题库，仅重置做题记录</div>
        </div>
        <button
          type="button"
          class="btn-secondary px-3 py-1.5 text-xs focus-ring shrink-0"
          style="color: var(--status-danger-fg);"
          @click="clearDialogOpen = true"
        >
          <Trash2 :size="13" />
          <span>清空记录</span>
        </button>
      </section>

      <!-- 开源仓库 -->
      <section class="surface-card p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div class="min-w-0">
          <div class="text-sm fw-emphasis inline-flex items-center gap-1.5" style="color: var(--text-primary);">
            <Github :size="15" />
            <span>开源仓库</span>
          </div>
          <div class="text-xs mt-0.5 truncate" style="color: var(--text-muted);">
            {{ GITHUB_REPO_LABEL }}
          </div>
        </div>
        <div class="flex items-center gap-2 shrink-0">
          <a
            :href="GITHUB_REPO_URL"
            target="_blank"
            rel="noopener noreferrer"
            class="btn-secondary px-3 py-1.5 text-xs focus-ring no-underline"
          >
            <span>GitHub</span>
            <ArrowUpRight :size="12" />
          </a>
          <a
            :href="GITHUB_ISSUES_URL"
            target="_blank"
            rel="noopener noreferrer"
            class="btn-ghost px-2.5 py-1.5 text-xs focus-ring no-underline"
          >
            <span>反馈问题</span>
            <ArrowUpRight :size="12" />
          </a>
        </div>
      </section>
    </div>

    <ConfirmDialog
      v-model:open="clearDialogOpen"
      title="清空作答统计与错题"
      :message="
        IS_STATIC_MODE
          ? '确认清空当前浏览器中的错题本与答题统计？自定义题库会保留。'
          : '确认清空当前账号的错题本与答题统计？历史文件将自动备份，自定义题库会保留。'
      "
      confirm-text="确认清空"
      danger
      :loading="clearing"
      @confirm="confirmClearData"
    />
  </AppShell>
</template>
