<script setup lang="ts">
import AppDialog from '@/components/ui/AppDialog.vue'
import { coursePromptState, resumeSavedSession, startCourseSession } from '@/stores/quiz'
import { Play, RotateCcw } from 'lucide-vue-next'
import { computed } from 'vue'
import { useRouter } from 'vue-router'

const router = useRouter()

const summary = computed(() => coursePromptState.summary)

function formatRelativeTime(ts: number): string {
  const diffMin = Math.max(0, Math.floor((Date.now() - ts) / 60000))
  if (diffMin < 1) return '刚刚'
  if (diffMin < 60) return `${diffMin} 分钟前`
  const diffHr = Math.floor(diffMin / 60)
  if (diffHr < 24) return `${diffHr} 小时前`
  return `${Math.floor(diffHr / 24)} 天前`
}

function handleCancel() {
  coursePromptState.open = false
}

function handleResume() {
  const courseKey = coursePromptState.courseKey
  coursePromptState.open = false
  if (resumeSavedSession(courseKey)) {
    void router.push({ name: 'quiz', params: { course: courseKey } })
  }
}

async function handleRestart() {
  const courseKey = coursePromptState.courseKey
  coursePromptState.open = false
  const ok = await startCourseSession(courseKey, { mode: 'quizMode' })
  if (ok) void router.push({ name: 'quiz', params: { course: courseKey } })
}
</script>

<template>
  <AppDialog
    v-model:open="coursePromptState.open"
    title="继续上次进度？"
    :description="summary ? `「${summary.courseName}」存在未完成的练习记录` : ''"
    max-width-class="max-w-md"
  >
    <div v-if="summary" class="p-5 flex flex-col gap-3">
      <div
        class="p-4 rounded-xl flex flex-col gap-1.5"
        style="background: var(--bg-canvas); border: 1px solid var(--border-subtle);"
      >
        <div class="text-sm fw-emphasis truncate" style="color: var(--text-primary);">
          {{ summary.courseName }}
        </div>
        <div class="text-xs tnum flex flex-wrap items-center gap-x-2 gap-y-0.5" style="color: var(--text-muted);">
          <span v-if="summary.chapterLabel">{{ summary.chapterLabel }}</span>
          <span v-if="summary.chapterLabel">·</span>
          <span>已答 {{ summary.answered }} / {{ summary.total }} 题</span>
          <span>·</span>
          <span>{{ formatRelativeTime(summary.savedAt) }}</span>
          <template v-if="summary.deviceName">
            <span>·</span>
            <span>来自 {{ summary.deviceName }}</span>
          </template>
        </div>
      </div>
      <p class="text-xs m-0 leading-relaxed" style="color: var(--text-muted);">
        选择「重新开始」会覆盖该题库已答的 {{ summary.answered }} 题进度，不影响其他题库与错题本。
      </p>
    </div>

    <template #footer>
      <button type="button" class="btn-ghost px-3 py-1.5 text-xs focus-ring" @click="handleCancel">
        取消
      </button>
      <button type="button" class="btn-secondary px-3.5 py-1.5 text-xs focus-ring" @click="handleRestart">
        <RotateCcw :size="13" />
        <span>重新开始</span>
      </button>
      <button type="button" class="btn-primary px-4 py-1.5 text-xs focus-ring" @click="handleResume">
        <Play :size="12" />
        <span>继续上次进度</span>
      </button>
    </template>
  </AppDialog>
</template>
