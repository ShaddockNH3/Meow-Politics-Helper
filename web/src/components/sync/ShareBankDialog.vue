<script setup lang="ts">
import { api } from '@/api'
import AppDialog from '@/components/ui/AppDialog.vue'
import { createBankShare, syncState } from '@/stores/sync'
import { sessionState, showToast } from '@/stores/session'
import type { BankInfo } from '@/types/quiz'
import type { ShareBankCreated } from '@/types/sync'
import { Check, Copy, Link2, Loader2, Share2, X } from 'lucide-vue-next'
import { computed, ref, watch } from 'vue'

const props = defineProps<{
  open: boolean
  course: BankInfo | null
}>()

const emit = defineEmits<{
  'update:open': [value: boolean]
}>()

const ttlHours = ref<24 | 168>(168)
const creating = ref(false)
const result = ref<ShareBankCreated | null>(null)
const errorMsg = ref('')
const copiedCode = ref(false)
const copiedLink = ref(false)

const shareLink = computed(() => {
  if (!result.value) return ''
  const base = syncState.serverUrl || syncState.defaultServerUrl || window.location.origin
  return `${base.replace(/\/+$/, '')}/#/import?share=${result.value.code}`
})

watch(
  () => props.open,
  (isOpen) => {
    if (!isOpen) return
    result.value = null
    errorMsg.value = ''
    copiedCode.value = false
    copiedLink.value = false
  },
)

async function generate() {
  if (!props.course) return
  creating.value = true
  errorMsg.value = ''
  try {
    const detail = await api.courseDetail(sessionState.userId, props.course.key)
    result.value = await createBankShare(
      props.course.key,
      {
        course_name: detail.meta.course_name,
        chapter_names: detail.meta.chapter_names,
      },
      detail.chapters,
      ttlHours.value,
    )
    showToast('分享码已生成', 'success')
  } catch (err) {
    errorMsg.value = err instanceof Error ? err.message : '生成分享码失败'
  } finally {
    creating.value = false
  }
}

async function copyText(text: string, type: 'code' | 'link') {
  try {
    await navigator.clipboard.writeText(text)
    if (type === 'code') {
      copiedCode.value = true
      setTimeout(() => {
        copiedCode.value = false
      }, 1600)
    } else {
      copiedLink.value = true
      setTimeout(() => {
        copiedLink.value = false
      }, 1600)
    }
    showToast(type === 'code' ? '分享码已复制' : '分享链接已复制', 'success')
  } catch {
    showToast('复制失败', 'danger')
  }
}

function formatExpiry(ts: number): string {
  const d = new Date(ts)
  return `${d.getMonth() + 1}月${d.getDate()}日 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}
</script>

<template>
  <AppDialog
    :open="open"
    title="分享自定义题库"
    :description="course ? `将「${course.name}」生成只读分享码，对方导入后独立保存` : ''"
    max-width-class="max-w-md"
    @update:open="(v) => emit('update:open', v)"
  >
    <div class="p-5 flex flex-col gap-4">
      <div v-if="!result" class="flex flex-col gap-4">
        <div class="flex items-center justify-between gap-3">
          <span class="text-sm" style="color: var(--text-secondary);">有效期</span>
          <div class="inline-flex p-0.5 rounded-lg" style="background: var(--bg-hover);">
            <button
              type="button"
              class="px-3 py-1 rounded-md text-xs focus-ring"
              :style="
                ttlHours === 24
                  ? 'background: var(--bg-card); color: var(--text-primary); box-shadow: 0 1px 2px rgba(0,0,0,0.05); font-weight: 550;'
                  : 'color: var(--text-muted);'
              "
              @click="ttlHours = 24"
            >
              24 小时
            </button>
            <button
              type="button"
              class="px-3 py-1 rounded-md text-xs focus-ring"
              :style="
                ttlHours === 168
                  ? 'background: var(--bg-card); color: var(--text-primary); box-shadow: 0 1px 2px rgba(0,0,0,0.05); font-weight: 550;'
                  : 'color: var(--text-muted);'
              "
              @click="ttlHours = 168"
            >
              7 天
            </button>
          </div>
        </div>

        <div class="flex justify-end">
          <button
            type="button"
            class="btn-primary px-4 py-2 text-sm focus-ring"
            :disabled="creating"
            @click="generate"
          >
            <Loader2 v-if="creating" :size="14" class="animate-spin" />
            <Share2 v-else :size="14" />
            <span>{{ creating ? '生成中…' : '生成分享码' }}</span>
          </button>
        </div>
      </div>

      <div v-else class="flex flex-col gap-4">
        <div
          class="p-4 rounded-xl flex flex-col items-center gap-1.5 text-center"
          style="background: var(--bg-canvas); border: 1px solid var(--border-subtle);"
        >
          <span
            class="text-[32px] leading-none font-mono fw-emphasis tnum tracking-widest select-all"
            style="color: var(--text-primary);"
          >
            {{ result.formatted_code }}
          </span>
          <span class="text-xs tnum" style="color: var(--text-muted);">
            {{ result.question_count }} 题 · {{ result.chapter_count }} 章 · 有效至 {{ formatExpiry(result.expires_at) }}
          </span>
        </div>

        <div class="grid grid-cols-2 gap-2">
          <button
            type="button"
            class="btn-secondary py-2 text-xs focus-ring"
            @click="copyText(result.formatted_code, 'code')"
          >
            <Check v-if="copiedCode" :size="13" />
            <Copy v-else :size="13" />
            <span>{{ copiedCode ? '已复制' : '复制分享码' }}</span>
          </button>
          <button
            type="button"
            class="btn-primary py-2 text-xs focus-ring"
            @click="copyText(shareLink, 'link')"
          >
            <Check v-if="copiedLink" :size="13" />
            <Link2 v-else :size="13" />
            <span>{{ copiedLink ? '已复制' : '复制直达链接' }}</span>
          </button>
        </div>
      </div>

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
