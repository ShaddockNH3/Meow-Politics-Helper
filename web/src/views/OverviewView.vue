<script setup lang="ts">
import AppShell from '@/components/AppShell.vue'
import ConfirmDialog from '@/components/ui/ConfirmDialog.vue'
import {
  builtinCourses,
  coursesState,
  customCourses,
  refreshCourses,
  totalIncorrectCount,
  totalQuestionsCount,
} from '@/stores/courses'
import {
  clearSavedSession,
  getCourseResumeSummary,
  listResumeSummaries,
  openCourseWithPrompt,
  resumeSavedSession,
  sessionExternalVersion,
  startCourseSession,
  startIncorrectSession,
} from '@/stores/quiz'
import type { ResumeSummary } from '@/types/quiz'
import { ArrowRight, BookOpen, Play, RotateCcw, Trash2, Zap } from 'lucide-vue-next'
import { onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'

const router = useRouter()
const resumeList = ref<ResumeSummary[]>([])
const discardTarget = ref<ResumeSummary | null>(null)
const discardOpen = ref(false)

function syncResume() {
  resumeList.value = listResumeSummaries()
}

function progressOf(courseKey: string) {
  void sessionExternalVersion.count
  return getCourseResumeSummary(courseKey)
}

function formatRelativeTime(ts: number): string {
  const diffMin = Math.max(0, Math.floor((Date.now() - ts) / 60000))
  if (diffMin < 1) return '刚刚'
  if (diffMin < 60) return `${diffMin} 分钟前`
  const diffHr = Math.floor(diffMin / 60)
  if (diffHr < 24) return `${diffHr} 小时前`
  return `${Math.floor(diffHr / 24)} 天前`
}

watch(
  () => sessionExternalVersion.count,
  () => syncResume(),
)

onMounted(async () => {
  await refreshCourses()
  syncResume()
})

function handleResume(courseKey: string) {
  if (resumeSavedSession(courseKey)) {
    void router.push({ name: 'quiz', params: { course: courseKey } })
  } else {
    syncResume()
  }
}

function askDiscardResume(item: ResumeSummary) {
  discardTarget.value = item
  discardOpen.value = true
}

function confirmDiscardResume() {
  if (discardTarget.value) {
    clearSavedSession(discardTarget.value.course)
  }
  discardOpen.value = false
  discardTarget.value = null
  syncResume()
}

async function beginQuiz(courseKey: string, mode: 'quizMode' | 'quickReview') {
  if (mode === 'quizMode') {
    await openCourseWithPrompt(courseKey, router)
    return
  }
  const ok = await startCourseSession(courseKey, { mode })
  if (ok) void router.push({ name: 'quiz', params: { course: courseKey } })
}

async function beginIncorrect(courseKey: string) {
  const ok = await startIncorrectSession(courseKey)
  if (ok) void router.push({ name: 'quiz', params: { course: courseKey } })
}
</script>

<template>
  <AppShell>
    <template #header-left>
      <h1 class="text-sm fw-emphasis m-0 truncate" style="color: var(--text-primary);">概览</h1>
    </template>

    <div class="w-full max-w-[760px] mx-auto px-4 sm:px-7 py-6 sm:py-8 flex flex-col gap-6">
      <!-- 未完成会话恢复列表（按题库独立维护） -->
      <section v-if="resumeList.length" class="flex flex-col gap-2">
        <div class="px-0.5 flex items-center justify-between">
          <h2 class="text-xs font-medium m-0" style="color: var(--text-muted);">
            继续练习{{ resumeList.length > 1 ? `（${resumeList.length}）` : '' }}
          </h2>
        </div>
        <div class="surface-card overflow-hidden">
          <div
            v-for="(item, idx) in resumeList"
            :key="item.course"
            class="px-4 py-3.5 flex flex-wrap items-center justify-between gap-3"
            :class="idx > 0 ? 'hairline-t' : ''"
          >
            <div class="min-w-0">
              <div class="text-sm fw-emphasis truncate" style="color: var(--text-primary);">
                {{ item.courseName }}
              </div>
              <div class="text-xs mt-0.5 tnum" style="color: var(--text-muted);">
                <span v-if="item.chapterLabel">{{ item.chapterLabel }} · </span>
                <span v-if="item.deviceName">来自 {{ item.deviceName }} · </span>
                已答 {{ item.answered }} / {{ item.total }} 题 · {{ formatRelativeTime(item.savedAt) }}
              </div>
            </div>
            <div class="flex items-center gap-2 shrink-0">
              <button
                type="button"
                class="btn-ghost px-2.5 py-1.5 text-xs focus-ring"
                title="丢弃未完成进度"
                @click="askDiscardResume(item)"
              >
                <Trash2 :size="13" />
                <span>丢弃</span>
              </button>
              <button type="button" class="btn-primary px-3.5 py-1.5 text-xs focus-ring" @click="handleResume(item.course)">
                <span>继续</span>
                <ArrowRight :size="13" />
              </button>
            </div>
          </div>
        </div>
      </section>

      <!-- 核心纯数字指标 -->
      <section class="grid grid-cols-3 gap-2.5 sm:gap-3.5 tnum">
        <div class="surface-card px-3.5 sm:px-5 py-4">
          <div class="text-xs" style="color: var(--text-muted);">总题数</div>
          <div class="text-2xl sm:text-[28px] leading-tight mt-1 fw-emphasis" style="color: var(--text-primary);">
            {{ totalQuestionsCount }}
          </div>
        </div>
        <div class="surface-card px-3.5 sm:px-5 py-4">
          <div class="text-xs" style="color: var(--text-muted);">待复习错题</div>
          <div
            class="text-2xl sm:text-[28px] leading-tight mt-1 fw-emphasis"
            :style="{ color: totalIncorrectCount > 0 ? 'var(--status-danger-fg)' : 'var(--text-primary)' }"
          >
            {{ totalIncorrectCount }}
          </div>
        </div>
        <div class="surface-card px-3.5 sm:px-5 py-4">
          <div class="text-xs" style="color: var(--text-muted);">题库数量</div>
          <div class="text-2xl sm:text-[28px] leading-tight mt-1 fw-emphasis" style="color: var(--text-primary);">
            {{ coursesState.courses.length }}
          </div>
        </div>
      </section>

      <!-- 自定义题库（置顶于内置题库之前，方便第一时间看到新增题库） -->
      <section v-if="customCourses.length" class="flex flex-col gap-2.5">
        <div class="flex items-center justify-between px-0.5">
          <h2 class="text-xs font-medium m-0" style="color: var(--text-muted);">自定义题库</h2>
          <button
            type="button"
            class="btn-ghost px-2 py-0.5 text-xs focus-ring"
            @click="router.push({ name: 'banks' })"
          >
            管理
          </button>
        </div>
        <div class="surface-card overflow-hidden">
          <div
            v-for="(course, idx) in customCourses"
            :key="course.key"
            class="px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            :class="idx > 0 ? 'hairline-t' : ''"
          >
            <div class="flex items-center gap-3 min-w-0">
              <BookOpen :size="16" class="shrink-0" style="color: var(--text-muted);" />
              <div class="min-w-0">
                <div class="text-sm fw-emphasis truncate" style="color: var(--text-primary);">
                  {{ course.name }}
                </div>
                <div class="text-xs mt-0.5 tnum" style="color: var(--text-muted);">
                  {{ course.question_count }} 题 · {{ (course.max_chapter ?? 0) + 1 }} 章
                  <span v-if="progressOf(course.key)" style="color: var(--text-secondary);">
                    · 已答 {{ progressOf(course.key)!.answered }}/{{ progressOf(course.key)!.total }}
                  </span>
                  <span v-if="course.incorrect_count > 0" style="color: var(--status-danger-fg);">
                    · 错题 {{ course.incorrect_count }}
                  </span>
                </div>
              </div>
            </div>
            <div class="flex items-center gap-1.5 shrink-0 self-end sm:self-center">
              <button
                v-if="course.incorrect_count > 0"
                type="button"
                class="btn-ghost px-2.5 py-1.5 text-xs focus-ring"
                style="color: var(--status-danger-fg);"
                @click="beginIncorrect(course.key)"
              >
                <RotateCcw :size="13" />
                <span>错题</span>
              </button>
              <button
                type="button"
                class="btn-secondary px-3 py-1.5 text-xs focus-ring"
                @click="beginQuiz(course.key, 'quickReview')"
              >
                <Zap :size="13" />
                <span>速刷</span>
              </button>
              <button
                type="button"
                class="btn-primary px-3 py-1.5 text-xs focus-ring"
                @click="beginQuiz(course.key, 'quizMode')"
              >
                <Play :size="12" />
                <span>答题</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      <!-- 内置题库 -->
      <section class="flex flex-col gap-2.5">
        <div class="flex items-center justify-between px-0.5">
          <h2 class="text-xs font-medium m-0" style="color: var(--text-muted);">内置题库</h2>
        </div>
        <div class="surface-card overflow-hidden">
          <div
            v-for="(course, idx) in builtinCourses"
            :key="course.key"
            class="px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors"
            :class="idx > 0 ? 'hairline-t' : ''"
          >
            <div class="flex items-center gap-3 min-w-0">
              <BookOpen :size="16" class="shrink-0" style="color: var(--text-muted);" />
              <div class="min-w-0">
                <div class="text-sm fw-emphasis truncate" style="color: var(--text-primary);">
                  {{ course.name }}
                </div>
                <div class="text-xs mt-0.5 tnum" style="color: var(--text-muted);">
                  {{ course.question_count }} 题 · {{ (course.max_chapter ?? 0) + 1 }} 章
                  <span v-if="progressOf(course.key)" style="color: var(--text-secondary);">
                    · 已答 {{ progressOf(course.key)!.answered }}/{{ progressOf(course.key)!.total }}
                  </span>
                  <span v-if="course.incorrect_count > 0" style="color: var(--status-danger-fg);">
                    · 错题 {{ course.incorrect_count }}
                  </span>
                </div>
              </div>
            </div>

            <div class="flex items-center gap-1.5 shrink-0 self-end sm:self-center">
              <button
                v-if="course.incorrect_count > 0"
                type="button"
                class="btn-ghost px-2.5 py-1.5 text-xs focus-ring"
                style="color: var(--status-danger-fg);"
                @click="beginIncorrect(course.key)"
              >
                <RotateCcw :size="13" />
                <span>错题</span>
              </button>
              <button
                type="button"
                class="btn-secondary px-3 py-1.5 text-xs focus-ring"
                @click="beginQuiz(course.key, 'quickReview')"
              >
                <Zap :size="13" />
                <span>速刷</span>
              </button>
              <button
                type="button"
                class="btn-primary px-3 py-1.5 text-xs focus-ring"
                @click="beginQuiz(course.key, 'quizMode')"
              >
                <Play :size="12" />
                <span>答题</span>
              </button>
            </div>
          </div>
        </div>
      </section>
    </div>

    <ConfirmDialog
      v-model:open="discardOpen"
      title="丢弃未完成进度"
      :message="discardTarget ? `将清空「${discardTarget.courseName}」已答 ${discardTarget.answered} / ${discardTarget.total} 题的未完成进度，是否继续？` : ''"
      confirm-text="确认丢弃"
      danger
      @confirm="confirmDiscardResume"
    />
  </AppShell>
</template>
