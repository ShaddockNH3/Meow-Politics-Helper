<script setup lang="ts">
import AppDialog from '@/components/ui/AppDialog.vue'
import { getRecoveryCode, recoverWithCode, syncState } from '@/stores/sync'
import { showToast } from '@/stores/session'
import { Check, Copy, KeyRound, Loader2, X } from 'lucide-vue-next'
import { ref, watch } from 'vue'

const props = withDefaults(
  defineProps<{
    open: boolean
    mode: 'export' | 'restore'
    serverUrl?: string
  }>(),
  {
    serverUrl: '',
  },
)

const emit = defineEmits<{
  'update:open': [value: boolean]
  restored: []
}>()

const recoveryCode = ref('')
const inputCode = ref('')
const loading = ref(false)
const copied = ref(false)
const errorMsg = ref('')

watch(
  () => props.open,
  async (isOpen) => {
    if (!isOpen) return
    errorMsg.value = ''
    copied.value = false
    if (props.mode === 'export') {
      loading.value = true
      try {
        recoveryCode.value = await getRecoveryCode()
      } catch (err) {
        errorMsg.value = err instanceof Error ? err.message : '读取恢复码失败'
      } finally {
        loading.value = false
      }
    } else {
      inputCode.value = ''
    }
  },
)

async function copyCode() {
  if (!recoveryCode.value) return
  try {
    await navigator.clipboard.writeText(recoveryCode.value)
    copied.value = true
    showToast('恢复码已复制', 'success')
    setTimeout(() => {
      copied.value = false
    }, 1800)
  } catch {
    showToast('复制失败，请手动选中复制', 'danger')
  }
}

async function handleRestore() {
  const code = inputCode.value.trim()
  if (!code.startsWith('MEOW1-')) {
    errorMsg.value = '恢复码格式不正确（应以 MEOW1- 开头）'
    return
  }
  loading.value = true
  errorMsg.value = ''
  try {
    const url = props.serverUrl || syncState.serverUrl || syncState.defaultServerUrl || ''
    await recoverWithCode(code, url)
    showToast('已恢复同步空间', 'success')
    emit('restored')
    emit('update:open', false)
  } catch (err) {
    errorMsg.value = err instanceof Error ? err.message : '恢复失败'
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <AppDialog
    :open="open"
    :title="mode === 'export' ? '备份恢复码' : '使用恢复码恢复'"
    :description="
      mode === 'export'
        ? '当所有已配对设备都无法访问时，凭恢复码可找回云端加密数据'
        : '输入此前备份的 MEOW1- 恢复码重新接入同步空间'
    "
    max-width-class="max-w-md"
    @update:open="(v) => emit('update:open', v)"
  >
    <div class="p-5 flex flex-col gap-4">
      <template v-if="mode === 'export'">
        <div
          v-if="loading"
          class="py-6 flex items-center justify-center gap-2 text-sm"
          style="color: var(--text-muted);"
        >
          <Loader2 :size="15" class="animate-spin" />
          <span>生成中…</span>
        </div>
        <template v-else-if="recoveryCode">
          <div
            class="p-3.5 rounded-xl font-mono text-xs break-all select-all leading-relaxed"
            style="background: var(--bg-canvas); border: 1px solid var(--border-subtle); color: var(--text-primary);"
          >
            {{ recoveryCode }}
          </div>
          <div class="flex justify-end">
            <button type="button" class="btn-primary px-4 py-2 text-sm focus-ring" @click="copyCode">
              <Check v-if="copied" :size="14" />
              <Copy v-else :size="14" />
              <span>{{ copied ? '已复制' : '复制恢复码' }}</span>
            </button>
          </div>
        </template>
      </template>

      <template v-else>
        <label class="flex flex-col gap-1.5">
          <span class="text-xs font-medium" style="color: var(--text-secondary);">恢复码</span>
          <textarea
            v-model="inputCode"
            rows="3"
            placeholder="粘贴 MEOW1- 开头的恢复码"
            class="w-full px-3 py-2.5 rounded-[10px] text-xs font-mono leading-relaxed outline-none focus-ring resize-none"
            style="background: var(--bg-canvas); border: 1px solid var(--border-subtle); color: var(--text-primary);"
          />
        </label>
        <div class="flex justify-end gap-2">
          <button type="button" class="btn-secondary px-3.5 py-2 text-sm focus-ring" @click="emit('update:open', false)">
            取消
          </button>
          <button
            type="button"
            class="btn-primary px-4 py-2 text-sm focus-ring"
            :disabled="loading || !inputCode.trim()"
            @click="handleRestore"
          >
            <Loader2 v-if="loading" :size="14" class="animate-spin" />
            <KeyRound v-else :size="14" />
            <span>{{ loading ? '恢复中…' : '恢复同步' }}</span>
          </button>
        </div>
      </template>

      <div
        v-if="errorMsg"
        class="px-3 py-2 rounded-lg text-xs flex items-center gap-2"
        style="background: var(--status-danger-bg); border: 1px solid var(--status-danger-border); color: var(--status-danger-fg);"
      >
        <X :size="13" class="shrink-0" />
        <span>{{ errorMsg }}</span>
      </div>
    </div>
  </AppDialog>
</template>
