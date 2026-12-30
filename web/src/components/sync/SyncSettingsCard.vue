<script setup lang="ts">
import { IS_STATIC_MODE } from '@/api'
import AppSwitch from '@/components/ui/AppSwitch.vue'
import ConfirmDialog from '@/components/ui/ConfirmDialog.vue'
import {
  disableSync,
  enableNewVault,
  refreshDevices,
  renameSyncDevice,
  revokeSyncDevice,
  syncNow,
  syncState,
  testServerConnection,
  updateSyncScopes,
  updateSyncServerUrl,
} from '@/stores/sync'
import { showToast } from '@/stores/session'
import type { ConnectionTestResult, SyncDeviceInfo } from '@/types/sync'
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronRight,
  Cloud,
  CloudOff,
  Globe,
  KeyRound,
  Laptop,
  Loader2,
  Pencil,
  QrCode,
  RefreshCw,
  Smartphone,
  Trash2,
} from 'lucide-vue-next'
import { computed, onMounted, ref, watch } from 'vue'
import PairDeviceDialog from './PairDeviceDialog.vue'
import RecoveryDialog from './RecoveryDialog.vue'

const props = withDefaults(
  defineProps<{
    autoOpenPairCode?: string
  }>(),
  {
    autoOpenPairCode: '',
  },
)

const pairOpen = ref(false)
const pairTab = ref<'host' | 'guest'>('host')
const pairCode = ref('')
const recoveryOpen = ref(false)
const recoveryMode = ref<'export' | 'restore'>('export')
const advancedOpen = ref(false)
const enabling = ref(false)
const testing = ref(false)
const testResult = ref<ConnectionTestResult | null>(null)
const serverInput = ref('')
const editingDeviceId = ref<string | null>(null)
const editingName = ref('')
const revokeTarget = ref<SyncDeviceInfo | null>(null)
const revokeOpen = ref(false)
const leaveOpen = ref(false)

watch(
  () => [syncState.serverUrl, syncState.defaultServerUrl],
  () => {
    if (!serverInput.value) {
      serverInput.value = syncState.serverUrl || syncState.defaultServerUrl || ''
    }
  },
  { immediate: true },
)

watch(
  () => props.autoOpenPairCode,
  (code) => {
    if (code && code.replace(/\D/g, '').length === 6) {
      pairTab.value = 'guest'
      pairCode.value = code
      pairOpen.value = true
    }
  },
  { immediate: true },
)

const statusLabel = computed(() => {
  if (!syncState.enabled) return '未开启'
  if (syncState.phase === 'syncing') return '同步中…'
  if (syncState.phase === 'offline') {
    return syncState.pendingCount > 0 ? `离线 · 待同步 ${syncState.pendingCount} 项` : '离线'
  }
  if (syncState.phase === 'error') return syncState.lastError || '同步受阻'
  if (syncState.lastSyncAt > 0) {
    return `已同步 · ${formatRelative(syncState.lastSyncAt)} · 端到端加密`
  }
  return '已连接 · 端到端加密'
})

function formatRelative(ts: number): string {
  const diffMin = Math.max(0, Math.floor((Date.now() - ts) / 60000))
  if (diffMin < 1) return '刚刚'
  if (diffMin < 60) return `${diffMin} 分钟前`
  const diffHr = Math.floor(diffMin / 60)
  if (diffHr < 24) return `${diffHr} 小时前`
  return `${Math.floor(diffHr / 24)} 天前`
}

function platformLabel(platform: string): string {
  if (platform === 'local') return '本地服务'
  if (platform === 'mobile') return '手机网页'
  if (platform === 'desktop') return '电脑网页'
  return '网页端'
}

async function handleEnable() {
  enabling.value = true
  try {
    const url = IS_STATIC_MODE ? serverInput.value.trim() : serverInput.value.trim()
    await enableNewVault(url)
    showToast('已开启跨设备加密同步', 'success')
  } catch (err) {
    showToast(err instanceof Error ? err.message : '开启同步失败', 'danger')
  } finally {
    enabling.value = false
  }
}

async function handleTestConnection() {
  testing.value = true
  testResult.value = null
  try {
    testResult.value = await testServerConnection(serverInput.value.trim())
  } catch (err) {
    testResult.value = { ok: false, error: err instanceof Error ? err.message : '连接失败' }
  } finally {
    testing.value = false
  }
}

async function handleSaveServerUrl() {
  try {
    await updateSyncServerUrl(serverInput.value.trim())
    showToast('同步服务地址已保存', 'success')
  } catch (err) {
    showToast(err instanceof Error ? err.message : '保存失败', 'danger')
  }
}

function openPair(tab: 'host' | 'guest') {
  pairTab.value = tab
  pairCode.value = ''
  pairOpen.value = true
}

function openRecovery(mode: 'export' | 'restore') {
  recoveryMode.value = mode
  recoveryOpen.value = true
}

function startRename(dev: SyncDeviceInfo) {
  editingDeviceId.value = dev.device_id
  editingName.value = dev.name
}

async function commitRename(dev: SyncDeviceInfo) {
  const next = editingName.value.trim()
  if (!next || next === dev.name) {
    editingDeviceId.value = null
    return
  }
  try {
    await renameSyncDevice(dev.device_id, next)
    editingDeviceId.value = null
    showToast('设备名称已更新', 'success')
  } catch (err) {
    showToast(err instanceof Error ? err.message : '重命名失败', 'danger')
  }
}

function askRevoke(dev: SyncDeviceInfo) {
  revokeTarget.value = dev
  revokeOpen.value = true
}

async function confirmRevoke() {
  if (!revokeTarget.value) return
  try {
    await revokeSyncDevice(revokeTarget.value.device_id)
    revokeOpen.value = false
    revokeTarget.value = null
    showToast('设备已移除', 'success')
  } catch (err) {
    showToast(err instanceof Error ? err.message : '移除失败', 'danger')
  }
}

async function confirmLeave() {
  try {
    await disableSync()
    leaveOpen.value = false
    showToast('已退出同步空间', 'success')
  } catch (err) {
    showToast(err instanceof Error ? err.message : '退出失败', 'danger')
  }
}

onMounted(() => {
  if (syncState.enabled) void refreshDevices()
})
</script>

<template>
  <section class="surface-card p-5 flex flex-col gap-4">
    <!-- 顶部状态与主操作 -->
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div class="min-w-0">
        <h2 class="text-sm fw-emphasis m-0" style="color: var(--text-primary);">跨设备同步</h2>
        <div
          v-if="syncState.enabled"
          class="mt-1 flex items-center gap-1.5 text-xs"
          :style="{
            color:
              syncState.phase === 'error'
                ? 'var(--status-danger-fg)'
                : syncState.phase === 'idle'
                  ? 'var(--status-success-fg)'
                  : 'var(--text-muted)',
          }"
        >
          <Loader2 v-if="syncState.phase === 'syncing'" :size="13" class="animate-spin shrink-0" />
          <AlertCircle v-else-if="syncState.phase === 'error'" :size="13" class="shrink-0" />
          <CloudOff v-else-if="syncState.phase === 'offline'" :size="13" class="shrink-0" />
          <Cloud v-else :size="13" class="shrink-0" />
          <span class="truncate">{{ statusLabel }}</span>
        </div>
        <div v-else class="mt-1 text-xs" style="color: var(--text-muted);">
          无需注册账号，通过 6 位配对码端到端加密互通
        </div>
      </div>

      <div v-if="syncState.enabled" class="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          class="btn-secondary px-3 py-1.5 text-xs focus-ring"
          :disabled="syncState.phase === 'syncing'"
          @click="syncNow"
        >
          <RefreshCw :size="13" :class="syncState.phase === 'syncing' ? 'animate-spin' : ''" />
          <span>立即同步</span>
        </button>
        <button type="button" class="btn-primary px-3 py-1.5 text-xs focus-ring" @click="openPair('host')">
          <QrCode :size="13" />
          <span>配对设备</span>
        </button>
      </div>
    </div>

    <!-- 未开启态 -->
    <template v-if="!syncState.enabled">
      <div v-if="!IS_STATIC_MODE || advancedOpen" class="flex flex-col gap-2">
        <label class="text-xs font-medium" style="color: var(--text-secondary);">同步服务地址</label>
        <div class="flex flex-col sm:flex-row gap-2">
          <input
            v-model="serverInput"
            type="url"
            :placeholder="IS_STATIC_MODE ? '留空使用当前域名' : 'https://your-worker.workers.dev'"
            class="flex-1 px-3 py-2 rounded-[9px] text-xs font-mono outline-none focus-ring"
            style="background: var(--bg-canvas); border: 1px solid var(--border-subtle); color: var(--text-primary);"
          />
          <button
            type="button"
            class="btn-secondary px-3 py-2 text-xs focus-ring shrink-0"
            :disabled="testing"
            @click="handleTestConnection"
          >
            <Loader2 v-if="testing" :size="13" class="animate-spin" />
            <span>{{ testing ? '测试中…' : '测试连接' }}</span>
          </button>
        </div>
        <div
          v-if="testResult"
          class="text-xs flex items-center gap-1.5 tnum"
          :style="{ color: testResult.ok ? 'var(--status-success-fg)' : 'var(--status-danger-fg)' }"
        >
          <Check v-if="testResult.ok" :size="13" />
          <AlertCircle v-else :size="13" />
          <span v-if="testResult.ok">连接正常 · {{ testResult.latencyMs }}ms</span>
          <span v-else>{{ testResult.error }}</span>
        </div>
      </div>

      <div class="flex flex-wrap items-center gap-2 pt-1">
        <button
          type="button"
          class="btn-primary px-3.5 py-2 text-xs focus-ring"
          :disabled="enabling"
          @click="handleEnable"
        >
          <Loader2 v-if="enabling" :size="13" class="animate-spin" />
          <Cloud v-else :size="13" />
          <span>{{ enabling ? '开启中…' : '开启同步' }}</span>
        </button>
        <button type="button" class="btn-secondary px-3.5 py-2 text-xs focus-ring" @click="openPair('guest')">
          <QrCode :size="13" />
          <span>输入 6 位配对码</span>
        </button>
        <button type="button" class="btn-ghost px-3 py-2 text-xs focus-ring" @click="openRecovery('restore')">
          <KeyRound :size="13" />
          <span>恢复码恢复</span>
        </button>
      </div>
    </template>

    <!-- 已开启态 -->
    <template v-else>
      <!-- 已关联设备列表 -->
      <div class="hairline-t pt-4 flex flex-col gap-2.5">
        <div class="flex items-center justify-between">
          <h3 class="text-xs font-medium m-0 tnum" style="color: var(--text-muted);">
            已关联设备（{{ syncState.devices.length }}）
          </h3>
        </div>
        <div class="flex flex-col">
          <div
            v-for="(dev, idx) in syncState.devices"
            :key="dev.device_id"
            class="py-2.5 flex items-center justify-between gap-2.5"
            :class="idx > 0 ? 'hairline-t' : ''"
          >
            <div class="flex items-center gap-2.5 min-w-0 flex-1">
              <Smartphone v-if="dev.platform === 'mobile'" :size="15" class="shrink-0" style="color: var(--text-muted);" />
              <Globe v-else-if="dev.platform === 'web' || dev.platform === 'desktop'" :size="15" class="shrink-0" style="color: var(--text-muted);" />
              <Laptop v-else :size="15" class="shrink-0" style="color: var(--text-muted);" />
              <div class="min-w-0 flex-1">
                <div v-if="editingDeviceId === dev.device_id" class="flex items-center gap-1.5">
                  <input
                    v-model="editingName"
                    type="text"
                    class="px-2 py-0.5 rounded text-xs outline-none focus-ring"
                    style="background: var(--bg-canvas); border: 1px solid var(--border-strong); color: var(--text-primary);"
                    @keyup.enter="commitRename(dev)"
                    @keyup.esc="editingDeviceId = null"
                    @blur="commitRename(dev)"
                  />
                </div>
                <div v-else class="flex items-center gap-1.5 min-w-0">
                  <span class="text-sm truncate" style="color: var(--text-primary);">{{ dev.name }}</span>
                  <span
                    v-if="dev.is_current"
                    class="px-1.5 py-0.5 rounded text-xs leading-none shrink-0"
                    style="background: var(--bg-control); color: var(--text-secondary);"
                  >
                    当前设备
                  </span>
                </div>
                <div class="text-xs tnum" style="color: var(--text-muted);">
                  {{ platformLabel(dev.platform) }} · {{ formatRelative(dev.last_seen_at) }}
                </div>
              </div>
            </div>

            <div class="flex items-center gap-1 shrink-0">
              <button
                type="button"
                class="btn-ghost p-1.5 focus-ring"
                aria-label="重命名设备"
                @click="startRename(dev)"
              >
                <Pencil :size="13" />
              </button>
              <button
                v-if="!dev.is_current"
                type="button"
                class="btn-ghost p-1.5 focus-ring"
                style="color: var(--status-danger-fg);"
                aria-label="移除设备"
                @click="askRevoke(dev)"
              >
                <Trash2 :size="13" />
              </button>
            </div>
          </div>
        </div>
      </div>

      <!-- 同步内容开关 -->
      <div class="hairline-t pt-4 flex flex-col gap-3">
        <h3 class="text-xs font-medium m-0" style="color: var(--text-muted);">同步内容</h3>

        <div class="flex items-center justify-between gap-3">
          <span class="text-sm" style="color: var(--text-primary);">错题本与答题统计</span>
          <AppSwitch
            :model-value="syncState.scopes.statsAndIncorrect"
            aria-label="同步错题本与答题统计"
            @update:model-value="(v) => updateSyncScopes({ statsAndIncorrect: v })"
          />
        </div>
        <div class="flex items-center justify-between gap-3">
          <span class="text-sm" style="color: var(--text-primary);">自定义题库</span>
          <AppSwitch
            :model-value="syncState.scopes.customBanks"
            aria-label="同步自定义题库"
            @update:model-value="(v) => updateSyncScopes({ customBanks: v })"
          />
        </div>
        <div class="flex items-center justify-between gap-3">
          <span class="text-sm" style="color: var(--text-primary);">未完成刷题进度</span>
          <AppSwitch
            :model-value="syncState.scopes.session"
            aria-label="同步未完成刷题进度"
            @update:model-value="(v) => updateSyncScopes({ session: v })"
          />
        </div>
        <div class="flex items-center justify-between gap-3">
          <span class="text-sm" style="color: var(--text-primary);">刷题偏好设置</span>
          <AppSwitch
            :model-value="syncState.scopes.prefs"
            aria-label="同步刷题偏好设置"
            @update:model-value="(v) => updateSyncScopes({ prefs: v })"
          />
        </div>
        <div class="flex items-center justify-between gap-3">
          <span class="text-sm" style="color: var(--text-primary);">键盘快捷键</span>
          <AppSwitch
            :model-value="syncState.scopes.shortcuts"
            aria-label="同步键盘快捷键"
            @update:model-value="(v) => updateSyncScopes({ shortcuts: v })"
          />
        </div>
      </div>

      <!-- 高级选项折叠 -->
      <div class="hairline-t pt-3">
        <button
          type="button"
          class="flex items-center gap-1.5 text-xs focus-ring rounded py-1"
          style="color: var(--text-muted);"
          @click="advancedOpen = !advancedOpen"
        >
          <ChevronDown v-if="advancedOpen" :size="14" />
          <ChevronRight v-else :size="14" />
          <span>高级选项</span>
        </button>

        <div v-if="advancedOpen" class="mt-3 flex flex-col gap-3.5">
          <div class="flex flex-col gap-2">
            <label class="text-xs font-medium" style="color: var(--text-secondary);">同步服务地址</label>
            <div class="flex flex-col sm:flex-row gap-2">
              <input
                v-model="serverInput"
                type="url"
                :placeholder="IS_STATIC_MODE ? '留空使用当前域名' : 'https://your-worker.workers.dev'"
                class="flex-1 px-3 py-1.5 rounded-[9px] text-xs font-mono outline-none focus-ring"
                style="background: var(--bg-canvas); border: 1px solid var(--border-subtle); color: var(--text-primary);"
              />
              <button
                type="button"
                class="btn-secondary px-3 py-1.5 text-xs focus-ring shrink-0"
                :disabled="testing"
                @click="handleTestConnection"
              >
                测试连接
              </button>
              <button
                type="button"
                class="btn-secondary px-3 py-1.5 text-xs focus-ring shrink-0"
                @click="handleSaveServerUrl"
              >
                保存
              </button>
            </div>
            <div
              v-if="testResult"
              class="text-xs flex items-center gap-1.5 tnum"
              :style="{ color: testResult.ok ? 'var(--status-success-fg)' : 'var(--status-danger-fg)' }"
            >
              <Check v-if="testResult.ok" :size="13" />
              <AlertCircle v-else :size="13" />
              <span v-if="testResult.ok">连接正常 · {{ testResult.latencyMs }}ms</span>
              <span v-else>{{ testResult.error }}</span>
            </div>
          </div>

          <div class="flex flex-wrap items-center gap-2 pt-1">
            <button type="button" class="btn-secondary px-3 py-1.5 text-xs focus-ring" @click="openRecovery('export')">
              <KeyRound :size="13" />
              <span>查看恢复码</span>
            </button>
            <button
              type="button"
              class="btn-ghost px-3 py-1.5 text-xs focus-ring"
              style="color: var(--status-danger-fg);"
              @click="leaveOpen = true"
            >
              退出同步空间
            </button>
          </div>
        </div>
      </div>
    </template>

    <PairDeviceDialog
      v-model:open="pairOpen"
      :initial-tab="pairTab"
      :initial-code="pairCode"
      :server-url="serverInput"
      @paired="refreshDevices"
    />

    <RecoveryDialog
      v-model:open="recoveryOpen"
      :mode="recoveryMode"
      :server-url="serverInput"
    />

    <ConfirmDialog
      v-model:open="revokeOpen"
      title="移除设备"
      :message="`确认将「${revokeTarget?.name || ''}」移出同步空间？该设备将无法继续同步数据。`"
      confirm-text="移除"
      danger
      @confirm="confirmRevoke"
    />

    <ConfirmDialog
      v-model:open="leaveOpen"
      title="退出同步空间"
      message="退出后本机保留已有题库与错题数据，但不再与其他设备同步。可随时凭恢复码重新接入。"
      confirm-text="退出"
      danger
      @confirm="confirmLeave"
    />
  </section>
</template>
