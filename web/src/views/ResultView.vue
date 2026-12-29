<script setup lang="ts">
import AppShell from '@/components/AppShell.vue'
import { coursesState, refreshCourses } from '@/stores/courses'
import {
  accuracyPercent,
  correctCount,
  quizState,
  startCourseSession,
  startIncorrectSession,
  startRoundWrongQuestions,
  wrongCount,
} from '@/stores/quiz'
import { Check, RotateCcw, X } from 'lucide-vue-next'
import { computed, onMounted } from 'vue'
import { useRouter } from 'vue-router'

const router = useRouter()

const answeredTotal = computed(() => Object.keys(quizState.answers).length)
const wrongItems = computed(() =>
  quizState.questions
    .map((q, idx) => ({ q, ans: quizState.answers[idx] }))
    .filter(({ ans }) => ans?.submitted && !ans.correct),
)
const courseIncorrectCount = computed(
  () => coursesState.courses.find((c) => c.key === quizState.courseKey)?.incorrect_count || 0,
)

// 修复 P0-2：进入结果页立即刷新题库错题计数，杜绝缓存滞后
onMounted(async () => {
  await refreshCourses()
})

async function retryCourse() {
  if (!quizState.courseKey) {
    void router.push({ name: 'overview' })
    return
  }
  const ok = await startCourseSession(quizState.courseKey, {
    mode: quizState.mode === 'quickReview' ? 'quickReview' : 'quizMode',
    chapters: quizState.selectedChapters,
    order: quizState.order,
  })
  if (ok) void router.push({ name: 'quiz', params: { course: quizState.courseKey } })
}

function retryRoundWrong() {
  if (startRoundWrongQuestions()) {
    void router.push({ name: 'quiz', params: { course: quizState.courseKey } })
  }
}

async function reviewAllCourseIncorrect() {
  await refreshCourses()
  const ok = await startIncorrectSession(quizState.courseKey)
  if (ok) void router.push({ name: 'quiz', params: { course: quizState.courseKey } })
}
</script>

<template>
  <AppShell>
    <template #header-left>
      <h1 class="text-sm fw-emphasis m-0 truncate" style="color: var(--text-primary);">本轮复盘</h1>
    </template>

    <div class="w-full max-w-[720px] mx-auto px-4 sm:px-7 py-8 sm:py-10 flex flex-col gap-6">
      <section class="surface-card p-6 sm:p-8 text-center flex flex-col items-center gap-4">
        <div class="text-xs" style="color: var(--text-muted);">本轮正确率</div>
        <div
          class="text-[34px] sm:text-[40px] leading-none fw-emphasis tnum"
          style="color: var(--text-primary);"
        >
          {{ accuracyPercent === null ? '—' : `${accuracyPercent}%` }}
        </div>
        <div class="flex items-center justify-center gap-6 text-sm tnum pt-1">
          <span style="color: var(--text-secondary);">已作答 {{ answeredTotal }}</span>
          <span class="inline-flex items-center gap-1" style="color: var(--status-success-fg);">
            <Check :size="14" /> 答对 {{ correctCount }}
          </span>
          <span class="inline-flex items-center gap-1" style="color: var(--status-danger-fg);">
            <X :size="14" /> 答错 {{ wrongCount }}
          </span>
        </div>

        <div class="flex flex-wrap items-center justify-center gap-2.5 pt-3">
          <button
            v-if="wrongItems.length"
            type="button"
            class="btn-primary px-4 py-2 text-sm focus-ring"
            @click="retryRoundWrong"
          >
            <RotateCcw :size="14" />
            <span>重练本轮错题</span>
          </button>
          <button
            v-if="courseIncorrectCount > 0"
            type="button"
            class="btn-secondary px-4 py-2 text-sm focus-ring"
            @click="reviewAllCourseIncorrect"
          >
            回顾本课程错题（{{ courseIncorrectCount }}）
          </button>
          <button
            type="button"
            class="btn-secondary px-4 py-2 text-sm focus-ring"
            @click="retryCourse"
          >
            再刷一遍
          </button>
          <button
            type="button"
            class="btn-ghost px-3 py-2 text-sm focus-ring"
            @click="router.push({ name: 'overview' })"
          >
            返回概览
          </button>
        </div>
      </section>

      <section v-if="wrongItems.length" class="flex flex-col gap-2.5">
        <h2 class="text-xs font-medium m-0 px-0.5" style="color: var(--text-muted);">
          本轮错题明细（{{ wrongItems.length }}）
        </h2>
        <div class="flex flex-col gap-2.5">
          <article
            v-for="{ q, ans } in wrongItems"
            :key="q.quiz_question_id"
            class="surface-card p-4 flex flex-col gap-2"
          >
            <div class="text-xs" style="color: var(--text-muted);">
              {{ q.chapter_name || '章节' }} · {{ q.question_type }} · 原题 {{ q.original_question_number }}
            </div>
            <div class="text-sm font-medium leading-relaxed" style="color: var(--text-primary);">
              {{ q.question_text }}
            </div>
            <div class="text-xs flex flex-wrap gap-x-4 gap-y-1 pt-1">
              <span style="color: var(--status-danger-fg);">
                你的选择：{{ ans?.selections.join('') }}
              </span>
              <span style="color: var(--status-success-fg);">
                正确答案：{{ ans?.correctAnswer }}
              </span>
            </div>
          </article>
        </div>
      </section>
    </div>
  </AppShell>
</template>
