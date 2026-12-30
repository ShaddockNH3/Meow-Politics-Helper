<script setup lang="ts">
import { chaptersOf } from '@/api/local/domain'
import AppShell from '@/components/AppShell.vue'
import QuizRightPanel from '@/components/QuizRightPanel.vue'
import AppDialog from '@/components/ui/AppDialog.vue'
import ConfirmDialog from '@/components/ui/ConfirmDialog.vue'
import { formatKeyLabel, loadShortcuts, normalizeKey } from '@/composables/useShortcuts'
import { useSwipe } from '@/composables/useSwipe'
import { useViewport } from '@/composables/useViewport'
import { coursesState, refreshCourses } from '@/stores/courses'
import {
  answeredCount,
  currentAnswer,
  currentQuestion,
  finishQuizSession,
  getCourseResumeSummary,
  hasActiveQuizProgress,
  hideQuickAnswer,
  isCurrentRevealed,
  isLastQuestion,
  jumpToQuestion,
  markCurrentIncorrectMastered,
  pickOption,
  progressBarWidth,
  progressLabel,
  quizState,
  resumeSavedSession,
  revealQuickAnswer,
  startCourseSession,
  submitCurrentAnswer,
  toggleFlag,
  totalCount,
} from '@/stores/quiz'
import { hasActiveOverlay, sessionState } from '@/stores/session'
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  Eye,
  EyeOff,
  Flag,
  LayoutGrid,
  PanelRight,
  X,
} from 'lucide-vue-next'
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

const route = useRoute()
const router = useRouter()
const { isDesktop, isMobile } = useViewport()
const shellRef = ref<InstanceType<typeof AppShell> | null>(null)
const swipeRef = ref<HTMLElement | null>(null)

const chapterDialogOpen = ref(false)
const draftChapters = ref<string[]>([])
const chapterConfirmOpen = ref(false)
const pendingChapters = ref<string[]>([])
const finishConfirmOpen = ref(false)

const currentCourseObj = computed(
  () => coursesState.courses.find((c) => c.key === quizState.courseKey) || null,
)
const chapterList = computed(() => chaptersOf(currentCourseObj.value))

const chapterSummaryLabel = computed(() => {
  if (quizState.mode === 'incorrectReview') return '错题专项'
  if (
    !quizState.selectedChapters.length ||
    quizState.selectedChapters.includes('all') ||
    (chapterList.value.length > 0 && quizState.selectedChapters.length === chapterList.value.length)
  ) {
    return isMobile.value ? '全章' : '全部章节'
  }
  if (quizState.selectedChapters.length === 1) {
    const ch = chapterList.value.find((x) => x.key === quizState.selectedChapters[0])
    return ch?.name || `第 ${Number(quizState.selectedChapters[0]) + 1} 章`
  }
  return isMobile.value ? `${quizState.selectedChapters.length}章` : `已选 ${quizState.selectedChapters.length} 章`
})

const sortedOptions = computed(() => {
  const opts = currentQuestion.value?.options || {}
  return Object.entries(opts).sort(([a], [b]) => a.localeCompare(b))
})

const shortcuts = computed(() => loadShortcuts(sessionState.userId))

async function ensureQuizLoaded() {
  if (!coursesState.courses.length) {
    await refreshCourses()
  }
  const routeCourse = String(route.params.course || '').trim()
  if (routeCourse && routeCourse !== quizState.courseKey) {
    if (getCourseResumeSummary(routeCourse) && resumeSavedSession(routeCourse)) {
      return
    }
    const ok = await startCourseSession(routeCourse, { mode: 'quizMode' })
    if (!ok) void router.replace({ name: 'overview' })
  } else if (!quizState.questions.length) {
    void router.replace({ name: 'overview' })
  }
}

onMounted(() => {
  void ensureQuizLoaded()
  window.addEventListener('keydown', onKeydown)
})

onUnmounted(() => {
  window.removeEventListener('keydown', onKeydown)
})

watch(
  () => route.params.course,
  (val) => {
    const course = String(val || '').trim()
    if (course && course !== quizState.courseKey) {
      if (getCourseResumeSummary(course) && resumeSavedSession(course)) {
        return
      }
      void startCourseSession(course, { mode: 'quizMode' })
    }
  },
)

useSwipe(swipeRef, {
  onSwipeLeft: () => {
    if (!isMobile.value || hasActiveOverlay.value) return
    if (!isLastQuestion.value) jumpToQuestion(quizState.index + 1)
  },
  onSwipeRight: () => {
    if (!isMobile.value || hasActiveOverlay.value) return
    if (quizState.index > 0) jumpToQuestion(quizState.index - 1)
  },
})

function openChapterDialog() {
  if (quizState.mode === 'incorrectReview') return
  if (quizState.selectedChapters.includes('all') || !quizState.selectedChapters.length) {
    draftChapters.value = chapterList.value.map((c) => c.key)
  } else {
    draftChapters.value = [...quizState.selectedChapters]
  }
  chapterDialogOpen.value = true
}

function toggleDraftChapter(key: string) {
  const i = draftChapters.value.indexOf(key)
  if (i >= 0) draftChapters.value.splice(i, 1)
  else draftChapters.value.push(key)
}

function toggleAllDraftChapters() {
  if (draftChapters.value.length === chapterList.value.length) {
    draftChapters.value = []
  } else {
    draftChapters.value = chapterList.value.map((c) => c.key)
  }
}

async function applyChapterFilter() {
  if (!draftChapters.value.length || !quizState.courseKey) return
  chapterDialogOpen.value = false
  const next =
    draftChapters.value.length === chapterList.value.length ? ['all'] : [...draftChapters.value]
  if (hasActiveQuizProgress.value) {
    pendingChapters.value = next
    chapterConfirmOpen.value = true
    return
  }
  await startCourseSession(quizState.courseKey, {
    mode: quizState.mode === 'quickReview' ? 'quickReview' : 'quizMode',
    chapters: next,
    order: quizState.order,
  })
}

async function confirmChapterOverwrite() {
  chapterConfirmOpen.value = false
  if (!quizState.courseKey || !pendingChapters.value.length) return
  await startCourseSession(quizState.courseKey, {
    mode: 'quizMode',
    chapters: pendingChapters.value,
    order: quizState.order,
  })
}

async function switchMode(target: 'quizMode' | 'quickReview') {
  if (quizState.mode === target || !quizState.courseKey) return
  if (target === 'quizMode' && getCourseResumeSummary(quizState.courseKey)) {
    if (resumeSavedSession(quizState.courseKey)) return
  }
  await startCourseSession(quizState.courseKey, {
    mode: target,
    chapters: quizState.selectedChapters,
    order: quizState.order,
  })
}

function handleNextOrFinish() {
  if (isLastQuestion.value) {
    finishConfirmOpen.value = true
  } else {
    jumpToQuestion(quizState.index + 1)
  }
}

function confirmFinish() {
  finishConfirmOpen.value = false
  finishQuizSession()
  void router.push({ name: 'result' })
}

function optionState(key: string): 'default' | 'selected' | 'correct' | 'wrong' {
  const q = currentQuestion.value
  const ans = currentAnswer.value
  const revealed = isCurrentRevealed.value
  if (!q) return 'default'
  if (revealed) {
    const answerText = quizState.mode === 'quickReview' ? q.correct_answer || '' : ans?.correctAnswer || ''
    if (answerText.includes(key)) return 'correct'
    if (ans?.selections?.includes(key)) return 'wrong'
    return 'default'
  }
  return quizState.draftSelections.includes(key) ? 'selected' : 'default'
}

// 修复 P1-1：弹窗/抽屉打开或焦点在输入控件内时完全屏蔽做题快捷键
function onKeydown(e: KeyboardEvent) {
  if (e.metaKey || e.ctrlKey || e.altKey) return
  if (hasActiveOverlay.value) return
  const target = document.activeElement as HTMLElement | null
  if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return
  if (!currentQuestion.value) return

  const key = normalizeKey(e.key)
  const sc = shortcuts.value

  for (const [opt, bound] of Object.entries(sc.options)) {
    if (key === normalizeKey(bound) && currentQuestion.value.options[opt]) {
      e.preventDefault()
      pickOption(opt)
      return
    }
  }
  if (e.key === ' ' && quizState.mode === 'quickReview' && sessionState.preferences.quickHide) {
    e.preventDefault()
    if (isCurrentRevealed.value) hideQuickAnswer()
    else revealQuickAnswer()
    return
  }
  if (key === normalizeKey(sc.flag)) {
    e.preventDefault()
    toggleFlag()
    return
  }
  if (key === normalizeKey(sc.submit)) {
    e.preventDefault()
    if (quizState.mode === 'quickReview' && !isCurrentRevealed.value) {
      revealQuickAnswer()
    } else if (quizState.mode !== 'quickReview' && !currentAnswer.value?.submitted) {
      void submitCurrentAnswer()
    } else {
      handleNextOrFinish()
    }
    return
  }
  if (key === normalizeKey(sc.previous)) {
    e.preventDefault()
    if (quizState.index > 0) jumpToQuestion(quizState.index - 1)
    return
  }
  if (key === normalizeKey(sc.next)) {
    e.preventDefault()
    // 修复 P0-3：最后一题按 → 仅弹确认框，绝不静默清空交卷
    handleNextOrFinish()
  }
}
</script>

<template>
  <AppShell ref="shellRef" :has-right-panel="true">
    <template #header-left>
      <div class="flex items-center gap-2 min-w-0">
        <span class="text-sm fw-emphasis truncate" style="color: var(--text-primary);">
          {{ currentCourseObj?.name || '刷题' }}
        </span>
        <button
          v-if="quizState.mode !== 'incorrectReview'"
          type="button"
          class="btn-secondary text-xs focus-ring shrink-0"
          :class="isMobile ? 'px-2 py-1 max-w-[76px]' : 'px-2.5 py-1 max-w-[160px]'"
          @click="openChapterDialog"
        >
          <span class="truncate">{{ chapterSummaryLabel }}</span>
          <ChevronDown :size="12" class="shrink-0 opacity-60" />
        </button>
        <span
          v-else
          class="px-2 py-0.5 rounded-md text-xs shrink-0"
          style="background: var(--status-danger-bg); color: var(--status-danger-fg); border: 1px solid var(--status-danger-border);"
        >
          错题回顾
        </span>
      </div>
    </template>

    <template #header-right>
      <div
        v-if="quizState.mode !== 'incorrectReview'"
        class="inline-flex p-0.5 rounded-lg"
        style="background: var(--bg-hover);"
      >
        <button
          type="button"
          class="rounded-md text-xs focus-ring"
          :class="isMobile ? 'px-2 py-1' : 'px-2.5 py-1'"
          :style="
            quizState.mode === 'quizMode'
              ? 'background: var(--bg-card); color: var(--text-primary); box-shadow: 0 1px 2px rgba(0,0,0,0.05); font-weight: 550;'
              : 'color: var(--text-muted);'
          "
          @click="switchMode('quizMode')"
        >
          答题
        </button>
        <button
          type="button"
          class="rounded-md text-xs focus-ring"
          :class="isMobile ? 'px-2 py-1' : 'px-2.5 py-1'"
          :style="
            quizState.mode === 'quickReview'
              ? 'background: var(--bg-card); color: var(--text-primary); box-shadow: 0 1px 2px rgba(0,0,0,0.05); font-weight: 550;'
              : 'color: var(--text-muted);'
          "
          @click="switchMode('quickReview')"
        >
          速刷
        </button>
      </div>

      <button
        v-if="isDesktop"
        type="button"
        class="btn-ghost p-1.5 focus-ring"
        :title="sessionState.rightPanelOpen ? '折叠右栏 (⌘B)' : '展开右栏 (⌘B)'"
        @click="sessionState.rightPanelOpen = !sessionState.rightPanelOpen"
      >
        <PanelRight :size="15" />
      </button>
      <button
        v-else
        type="button"
        class="btn-ghost px-2 py-1 text-xs focus-ring"
        @click="shellRef?.openRightDrawer()"
      >
        <LayoutGrid :size="14" />
        <span class="tnum">{{ quizState.index + 1 }}/{{ totalCount }}</span>
      </button>
    </template>

    <template #right-panel>
      <QuizRightPanel @jump="shellRef?.closeDrawers()" />
    </template>

    <div
      v-if="currentQuestion"
      ref="swipeRef"
      class="flex-1 flex flex-col min-w-0"
    >
      <!-- 上半区：进度条 + 题卡 + 沉底于分隔线之上的操作栏 -->
      <div
        class="w-full max-w-[780px] mx-auto flex-1 flex flex-col gap-5"
        :style="{ padding: isMobile ? '14px 12px 16px' : '24px 28px 18px' }"
      >
        <div class="flex flex-col gap-2">
          <div class="flex items-center justify-between gap-2 text-xs tnum" style="color: var(--text-muted);">
            <span class="truncate">
              第 <strong class="fw-emphasis" style="color: var(--text-primary);">{{ quizState.index + 1 }}</strong>
              / {{ totalCount }} 题 · {{ currentQuestion.chapter_name || '默认章节' }} · 原题
              {{ currentQuestion.original_question_number }}
            </span>
            <span class="shrink-0">已完成 {{ progressLabel }}</span>
          </div>
          <div class="w-full h-[3px] rounded-full overflow-hidden" style="background: var(--bg-track);">
            <div
              class="h-full rounded-full transition-all duration-300"
              :style="{ width: progressBarWidth, backgroundColor: 'var(--control-active)' }"
            />
          </div>
        </div>

        <article class="surface-card" :style="{ padding: isMobile ? '20px 16px' : '30px 34px' }">
          <div class="flex items-center justify-between gap-2 mb-3">
            <span
              class="px-2 py-0.5 rounded-md text-xs"
              style="background: var(--bg-control); color: var(--text-secondary); border: 1px solid var(--border-subtle);"
            >
              {{ currentQuestion.question_type }}
            </span>
            <div class="flex items-center gap-1">
              <button
                v-if="quizState.mode === 'incorrectReview'"
                type="button"
                class="btn-ghost px-2 py-1 text-xs focus-ring"
                style="color: var(--status-success-fg);"
                @click="markCurrentIncorrectMastered()"
              >
                <Check :size="13" />
                <span>已掌握</span>
              </button>
              <button
                type="button"
                class="btn-ghost px-2 py-1 text-xs focus-ring"
                :style="{ color: quizState.flagged[quizState.index] ? 'var(--text-primary)' : 'var(--text-muted)' }"
                @click="toggleFlag()"
              >
                <Flag :size="13" />
                <span>{{ quizState.flagged[quizState.index] ? '已标记' : '标记' }}</span>
              </button>
            </div>
          </div>

          <h2
            class="m-0 font-medium whitespace-pre-line"
            :style="{
              fontSize: isMobile ? '16px' : '17px',
              lineHeight: isMobile ? '1.7' : '1.75',
              color: 'var(--text-primary)',
            }"
          >
            {{ currentQuestion.question_text }}
          </h2>

          <div class="my-5 dashed-divider" />

          <div class="flex flex-col gap-2">
            <button
              v-for="[key, text] in sortedOptions"
              :key="key"
              type="button"
              class="quiz-option focus-ring"
              :data-locked="isCurrentRevealed || quizState.mode === 'quickReview'"
              :data-selected="optionState(key) === 'selected'"
              :data-state="
                optionState(key) === 'correct'
                  ? 'correct'
                  : optionState(key) === 'wrong'
                    ? 'wrong'
                    : undefined
              "
              @click="pickOption(key)"
            >
              <span class="flex items-start gap-3 min-w-0 flex-1">
                <span
                  class="kbd-cap mt-0.5 shrink-0 min-w-[22px] h-[22px]"
                  :style="
                    optionState(key) === 'correct'
                      ? 'background: var(--status-success-fg); color: #ffffff; border-color: var(--status-success-fg);'
                      : optionState(key) === 'wrong'
                        ? 'background: var(--status-danger-fg); color: #ffffff; border-color: var(--status-danger-fg);'
                        : optionState(key) === 'selected'
                          ? 'background: var(--control-active); color: #ffffff; border-color: var(--control-active);'
                          : undefined
                  "
                >
                  {{ key }}
                </span>
                <span
                  class="leading-relaxed"
                  :style="{ fontSize: isMobile ? '14px' : '15px', color: 'var(--text-primary)' }"
                >
                  {{ text }}
                </span>
              </span>
              <Check
                v-if="optionState(key) === 'correct'"
                :size="15"
                class="shrink-0 mt-1"
                style="color: var(--status-success-fg);"
              />
              <X
                v-else-if="optionState(key) === 'wrong'"
                :size="15"
                class="shrink-0 mt-1"
                style="color: var(--status-danger-fg);"
              />
            </button>
          </div>

          <!-- 判分 / 答案摘要行（颜色 + 图标 + 文字三重表达） -->
          <div
            v-if="isCurrentRevealed"
            class="mt-5 pt-4 dashed-divider text-sm flex flex-wrap items-center justify-between gap-2"
            :style="{
              color:
                quizState.mode === 'quickReview'
                  ? 'var(--text-secondary)'
                  : currentAnswer?.correct
                    ? 'var(--status-success-fg)'
                    : 'var(--status-danger-fg)',
            }"
          >
            <template v-if="quizState.mode === 'quickReview'">
              <span>
                参考答案：<strong class="fw-emphasis" style="color: var(--text-primary);">{{ currentQuestion.correct_answer }}</strong>
              </span>
            </template>
            <template v-else>
              <span class="inline-flex items-center gap-1.5 flex-wrap">
                <Check v-if="currentAnswer?.correct" :size="15" />
                <X v-else :size="15" />
                <span>
                  {{ currentAnswer?.correct ? '回答正确' : '回答有误' }} · 你的选择
                  <strong class="fw-emphasis">{{ currentAnswer?.selections.join('') }}</strong> · 正确答案
                  <strong class="fw-emphasis">{{ currentAnswer?.correctAnswer }}</strong>
                </span>
              </span>
              <span v-if="currentAnswer?.autoDeleted" class="text-xs">已移出错题本</span>
            </template>
          </div>
        </article>

        <!-- 操作栏：经 mt-auto 沉底停在底部分隔线之上（杜绝双「下一题」） -->
        <div
          class="mt-auto pt-2 flex items-center justify-between gap-2"
          :class="isMobile ? 'sticky bottom-2 p-2 surface-card z-10' : ''"
        >
          <button
            type="button"
            class="btn-secondary px-3.5 py-2 text-sm focus-ring"
            aria-label="上一题"
            :disabled="quizState.index === 0"
            @click="jumpToQuestion(quizState.index - 1)"
          >
            <ArrowLeft :size="15" />
            <span v-if="!isMobile">上一题</span>
          </button>

          <div class="flex items-center gap-2">
            <button
              v-if="quizState.mode !== 'quickReview' && !currentAnswer?.submitted && !isLastQuestion"
              type="button"
              class="btn-ghost px-3 py-2 text-xs focus-ring"
              @click="jumpToQuestion(quizState.index + 1)"
            >
              跳过
            </button>

            <button
              v-if="quizState.mode === 'quickReview' && isCurrentRevealed && sessionState.preferences.quickHide"
              type="button"
              class="btn-ghost px-3 py-2 text-xs focus-ring"
              @click="hideQuickAnswer()"
            >
              <EyeOff :size="14" />
              <span>隐藏答案</span>
            </button>

            <button
              v-if="quizState.mode === 'quickReview' && !isCurrentRevealed"
              type="button"
              class="btn-primary px-5 py-2 text-sm focus-ring"
              @click="revealQuickAnswer()"
            >
              <Eye :size="15" />
              <span>显示答案</span>
            </button>

            <button
              v-else-if="quizState.mode !== 'quickReview' && !currentAnswer?.submitted"
              type="button"
              class="btn-primary px-5 py-2 text-sm focus-ring"
              :disabled="!quizState.draftSelections.length || quizState.submitting"
              @click="submitCurrentAnswer()"
            >
              提交答案
            </button>

            <button
              v-else
              type="button"
              class="btn-primary px-5 py-2 text-sm focus-ring"
              @click="handleNextOrFinish()"
            >
              <span>{{ isLastQuestion ? '完成复盘' : '下一题' }}</span>
              <ArrowRight v-if="!isLastQuestion" :size="15" />
            </button>
          </div>
        </div>
      </div>

      <!-- 桌面单行快捷键提示条：位于底部分隔线之下 -->
      <div
        v-if="isDesktop"
        class="px-7 py-2.5 hairline-t shrink-0"
        style="background-color: var(--bg-canvas);"
      >
        <div
          class="w-full max-w-[724px] mx-auto flex items-center flex-wrap gap-x-4 gap-y-1.5 text-xs"
          style="color: var(--text-muted);"
        >
          <span class="inline-flex items-center gap-1.5">
            <span class="kbd-cap">{{ currentQuestion.options.E ? 'A–E' : 'A–D' }}</span> 选择
          </span>
          <span class="inline-flex items-center gap-1.5">
            <span class="kbd-cap">{{ formatKeyLabel(shortcuts.submit) }}</span> 提交 / 下一题
          </span>
          <span class="inline-flex items-center gap-1.5">
            <span class="kbd-cap">{{ formatKeyLabel(shortcuts.previous) }}</span>
            <span class="kbd-cap">{{ formatKeyLabel(shortcuts.next) }}</span> 切题
          </span>
          <span class="inline-flex items-center gap-1.5">
            <span class="kbd-cap">{{ formatKeyLabel(shortcuts.flag) }}</span> 标记
          </span>
          <span class="inline-flex items-center gap-1.5">
            <span class="kbd-cap">⌘B</span> 右栏
          </span>
          <span class="inline-flex items-center gap-1.5">
            <span class="kbd-cap">⌘K</span> 命令
          </span>
        </div>
      </div>
    </div>

    <div v-else class="flex-1 flex items-center justify-center p-6 text-sm" style="color: var(--text-muted);">
      正在加载题目…
    </div>

    <!-- 章节多选弹窗 -->
    <AppDialog
      v-model:open="chapterDialogOpen"
      :title="`${currentCourseObj?.name || '题库'} · 选择章节`"
      max-width-class="max-w-md"
    >
      <div class="p-2 flex flex-col gap-0.5">
        <div class="px-2 pb-1.5 flex items-center justify-between">
          <span class="text-xs tnum" style="color: var(--text-muted);">
            已选 {{ draftChapters.length }} / {{ chapterList.length }} 章
          </span>
          <button type="button" class="btn-ghost px-2 py-0.5 text-xs focus-ring" @click="toggleAllDraftChapters">
            {{ draftChapters.length === chapterList.length ? '清空' : '全选' }}
          </button>
        </div>
        <button
          v-for="ch in chapterList"
          :key="ch.key"
          type="button"
          class="nav-row focus-ring"
          :data-active="draftChapters.includes(ch.key)"
          @click="toggleDraftChapter(ch.key)"
        >
          <span class="inline-flex items-center gap-2.5 min-w-0">
            <span
              class="w-4 h-4 rounded flex items-center justify-center shrink-0"
              :style="
                draftChapters.includes(ch.key)
                  ? 'background: var(--control-active); border: 1px solid var(--control-active); color: #ffffff;'
                  : 'background: var(--bg-card); border: 1px solid var(--border-strong);'
              "
            >
              <Check v-if="draftChapters.includes(ch.key)" :size="11" />
            </span>
            <span class="truncate">{{ ch.name }}</span>
          </span>
        </button>
      </div>
      <template #footer>
        <button type="button" class="btn-secondary px-3.5 py-1.5 text-xs focus-ring" @click="chapterDialogOpen = false">
          取消
        </button>
        <button
          type="button"
          class="btn-primary px-4 py-1.5 text-xs focus-ring"
          :disabled="!draftChapters.length"
          @click="applyChapterFilter"
        >
          应用筛选
        </button>
      </template>
    </AppDialog>

    <!-- 更改章节覆盖确认 -->
    <ConfirmDialog
      v-model:open="chapterConfirmOpen"
      title="覆盖当前进度"
      :message="`更改章节将覆盖当前已答 ${answeredCount} / ${totalCount} 题的进度，是否继续？`"
      confirm-text="继续更改"
      danger
      @confirm="confirmChapterOverwrite"
    />

    <!-- 结束练习二次确认 -->
    <ConfirmDialog
      v-model:open="finishConfirmOpen"
      title="查看本轮复盘"
      message="已到达最后一题，是否结束当前练习并查看成绩复盘？"
      confirm-text="完成复盘"
      @confirm="confirmFinish"
    />
  </AppShell>
</template>
