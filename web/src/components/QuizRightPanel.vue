<script setup lang="ts">
import AppSwitch from '@/components/ui/AppSwitch.vue'
import ConfirmDialog from '@/components/ui/ConfirmDialog.vue'
import {
  accuracyPercent,
  answeredCount,
  correctCount,
  hasActiveQuizProgress,
  jumpToQuestion,
  progressBarWidth,
  progressLabel,
  quizState,
  startCourseSession,
  totalCount,
  wrongCount,
} from '@/stores/quiz'
import { sessionState, updatePreferences } from '@/stores/session'
import { RotateCcw } from 'lucide-vue-next'
import { computed, ref, watch } from 'vue'

const emit = defineEmits<{
  jump: []
}>()

const isQuick = computed(() => quizState.mode === 'quickReview')

watch(isQuick, (quick) => {
  if (quick && quizState.paletteFilter === 'wrong') {
    quizState.paletteFilter = 'all'
  }
})

const filterOptions = computed(() =>
  isQuick.value
    ? ([
        { k: 'all', l: '全部' },
        { k: 'todo', l: '未看' },
      ] as const)
    : ([
        { k: 'all', l: '全部' },
        { k: 'wrong', l: '错题' },
        { k: 'todo', l: '未答' },
      ] as const),
)

const filteredIndices = computed(() => {
  const res: number[] = []
  for (let i = 0; i < quizState.questions.length; i++) {
    const ans = quizState.answers[i]
    const viewed = isQuick.value ? Boolean(quizState.quickViewed[i]) : Boolean(ans)
    if (quizState.paletteFilter === 'wrong' && !(ans && !ans.correct)) continue
    if (quizState.paletteFilter === 'todo' && viewed) continue
    res.push(i)
  }
  return res
})

function tileStyle(idx: number): string {
  const cur = idx === quizState.index
  const ans = quizState.answers[idx]
  if (cur) {
    if (ans?.correct) {
      return 'background: var(--status-success-bg); color: var(--status-success-fg); border: 1.5px solid var(--status-success-fg); box-shadow: 0 0 0 2px var(--status-success-ring); font-weight: 600;'
    }
    if (ans && !ans.correct) {
      return 'background: var(--status-danger-bg); color: var(--status-danger-fg); border: 1.5px solid var(--status-danger-fg); box-shadow: 0 0 0 2px var(--status-danger-ring); font-weight: 600;'
    }
    return 'background: var(--bg-card); color: var(--text-primary); border: 1.5px solid var(--control-active); box-shadow: 0 1px 3px rgba(0, 0, 0, 0.08); font-weight: 600;'
  }
  if (ans?.correct) {
    return 'background: var(--status-success-bg); color: var(--status-success-fg); border: 1px solid var(--status-success-border);'
  }
  if (ans && !ans.correct) {
    return 'background: var(--status-danger-bg); color: var(--status-danger-fg); border: 1px solid var(--status-danger-border);'
  }
  if (isQuick.value && quizState.quickViewed[idx]) {
    return 'background: var(--bg-selected); color: var(--text-primary); border: 1px solid var(--border-strong);'
  }
  return 'background: var(--bg-card); color: var(--text-secondary); border: 1px solid var(--border-subtle);'
}

function handleJump(idx: number) {
  jumpToQuestion(idx)
  emit('jump')
}

const orderConfirmOpen = ref(false)
const pendingOrder = ref<'sequential' | 'random' | null>(null)
const restartConfirmOpen = ref(false)

async function applyOrder(order: 'sequential' | 'random') {
  quizState.order = order
  if (quizState.mode !== 'incorrectReview' && quizState.courseKey) {
    await startCourseSession(quizState.courseKey, {
      mode: quizState.mode,
      chapters: quizState.selectedChapters,
      order,
    })
  }
}

async function setOrder(order: 'sequential' | 'random') {
  if (quizState.order === order) return
  if (hasActiveQuizProgress.value) {
    pendingOrder.value = order
    orderConfirmOpen.value = true
    return
  }
  await applyOrder(order)
}

async function confirmOrderChange() {
  orderConfirmOpen.value = false
  if (pendingOrder.value) {
    await applyOrder(pendingOrder.value)
    pendingOrder.value = null
  }
}

async function confirmRestart() {
  restartConfirmOpen.value = false
  if (!quizState.courseKey) return
  await startCourseSession(quizState.courseKey, {
    mode: 'quizMode',
    chapters: quizState.selectedChapters,
    order: quizState.order,
  })
}
</script>

<template>
  <div class="flex flex-col h-full gap-4 p-4 overflow-y-auto lg:overflow-hidden">
    <!-- 顶部一体化紧凑进度摘要卡（随模式自适应，告别碎裂 2x2 方块） -->
    <section
      class="shrink-0 rounded-xl px-3.5 py-3 flex flex-col gap-2.5 tnum"
      style="background: var(--bg-card); border: 1px solid var(--border-subtle);"
    >
      <div class="flex items-center justify-between gap-2">
        <span class="text-xs" style="color: var(--text-muted);">本次进度</span>
        <span class="text-xs fw-emphasis" style="color: var(--text-primary);">
          {{ progressLabel }}
        </span>
      </div>

      <div class="w-full h-[3px] rounded-full overflow-hidden" style="background: var(--bg-track);">
        <div
          class="h-full rounded-full transition-all duration-300"
          :style="{ width: progressBarWidth, backgroundColor: 'var(--control-active)' }"
        />
      </div>

      <!-- 速刷模式：仅保留有意义指标 -->
      <div v-if="isQuick" class="flex items-baseline justify-between pt-0.5">
        <span class="text-xs" style="color: var(--text-muted);">已翻阅</span>
        <span class="text-sm fw-emphasis" style="color: var(--text-primary);">
          {{ answeredCount }}<span class="text-xs font-normal" style="color: var(--text-muted);"> / {{ totalCount }}</span>
        </span>
      </div>

      <!-- 答题 / 错题模式：紧凑三列排版数字 -->
      <div v-else class="grid grid-cols-3 gap-2 pt-0.5">
        <div class="min-w-0">
          <div class="text-xs" style="color: var(--text-muted);">已答</div>
          <div class="text-sm fw-emphasis mt-0.5" style="color: var(--text-primary);">
            {{ answeredCount }}<span class="text-xs font-normal" style="color: var(--text-muted);">/{{ totalCount }}</span>
          </div>
        </div>
        <div class="min-w-0">
          <div class="text-xs" style="color: var(--text-muted);">正确率</div>
          <div class="text-sm fw-emphasis mt-0.5" style="color: var(--text-primary);">
            {{ accuracyPercent === null ? '—' : `${accuracyPercent}%` }}
          </div>
        </div>
        <div class="min-w-0 text-right">
          <div class="text-xs" style="color: var(--text-muted);">对 / 错</div>
          <div class="text-sm fw-emphasis mt-0.5">
            <span style="color: var(--status-success-fg);">{{ correctCount }}</span>
            <span class="mx-1 font-normal" style="color: var(--text-muted);">/</span>
            <span style="color: var(--status-danger-fg);">{{ wrongCount }}</span>
          </div>
        </div>
      </div>
    </section>

    <!-- 中段题号导航：自适应撑满剩余空间 + 底部柔化渐隐 -->
    <section class="flex-1 min-h-[160px] flex flex-col gap-3 pt-3.5 hairline-t">
      <div class="flex items-center justify-between gap-2 shrink-0">
        <span class="text-xs" style="color: var(--text-muted);">答题卡</span>
        <div class="inline-flex p-0.5 rounded-lg" style="background: var(--bg-hover);">
          <button
            v-for="item in filterOptions"
            :key="item.k"
            type="button"
            class="px-2 py-0.5 rounded-md text-xs transition-colors focus-ring"
            :style="
              quizState.paletteFilter === item.k
                ? 'background: var(--bg-card); color: var(--text-primary); box-shadow: 0 1px 2px rgba(0, 0, 0, 0.05);'
                : 'color: var(--text-muted);'
            "
            @click="quizState.paletteFilter = item.k"
          >
            {{ item.l }}
          </button>
        </div>
      </div>

      <div
        class="flex-1 min-h-0 overflow-y-auto pr-1 pb-4"
        style="
          -webkit-mask-image: linear-gradient(to bottom, #000 88%, transparent 100%);
          mask-image: linear-gradient(to bottom, #000 88%, transparent 100%);
        "
      >
        <div class="grid grid-cols-5 gap-1.5 content-start">
          <button
            v-for="idx in filteredIndices"
            :key="idx"
            type="button"
            class="h-8 rounded-lg text-xs tnum relative focus-ring transition-shadow"
            :style="tileStyle(idx)"
            @click="handleJump(idx)"
          >
            {{ idx + 1 }}
            <span
              v-if="quizState.flagged[idx]"
              class="absolute top-1 right-1 w-1.5 h-1.5 rounded-full"
              style="background: var(--control-active);"
            />
          </button>
          <p
            v-if="!filteredIndices.length"
            class="col-span-full text-xs py-4 text-center m-0"
            style="color: var(--text-muted);"
          >
            无匹配题目
          </p>
        </div>
      </div>
    </section>

    <!-- 底部紧凑控制区（仅展示当前模式相关开关，无多余副文噪音） -->
    <section class="shrink-0 flex flex-col gap-3 pt-3.5 hairline-t">
      <div v-if="isQuick" class="flex items-center justify-between gap-2">
        <span class="text-xs font-medium" style="color: var(--text-primary);">速刷遮挡答案</span>
        <AppSwitch
          :model-value="sessionState.preferences.quickHide"
          aria-label="速刷遮挡答案"
          @update:model-value="(v) => updatePreferences({ quickHide: v })"
        />
      </div>

      <template v-else>
        <div class="flex items-center justify-between gap-2">
          <span class="text-xs font-medium" style="color: var(--text-primary);">单选即选即判</span>
          <AppSwitch
            :model-value="sessionState.preferences.instantSingle"
            aria-label="单选即选即判"
            @update:model-value="(v) => updatePreferences({ instantSingle: v })"
          />
        </div>

        <div class="flex items-center justify-between gap-2">
          <span class="text-xs font-medium" style="color: var(--text-primary);">答对自动下一题</span>
          <AppSwitch
            :model-value="sessionState.preferences.autoNext"
            aria-label="答对自动下一题"
            @update:model-value="(v) => updatePreferences({ autoNext: v })"
          />
        </div>

        <div v-if="quizState.mode === 'incorrectReview'" class="flex items-center justify-between gap-2">
          <span class="text-xs font-medium" style="color: var(--text-primary);">答对自动移出</span>
          <AppSwitch
            :model-value="sessionState.preferences.autoDeleteIncorrect"
            aria-label="错题答对自动移出"
            @update:model-value="(v) => updatePreferences({ autoDeleteIncorrect: v })"
          />
        </div>
      </template>

      <div
        v-if="quizState.mode !== 'incorrectReview'"
        class="flex items-center justify-between gap-2 pt-2.5 dashed-divider"
      >
        <span class="text-xs" style="color: var(--text-muted);">题目顺序</span>
        <div class="inline-flex p-0.5 rounded-lg" style="background: var(--bg-hover);">
          <button
            type="button"
            class="px-2 py-0.5 rounded-md text-xs focus-ring"
            :style="
              quizState.order === 'sequential'
                ? 'background: var(--bg-card); color: var(--text-primary); box-shadow: 0 1px 2px rgba(0, 0, 0, 0.05);'
                : 'color: var(--text-muted);'
            "
            @click="setOrder('sequential')"
          >
            正序
          </button>
          <button
            type="button"
            class="px-2 py-0.5 rounded-md text-xs focus-ring"
            :style="
              quizState.order === 'random'
                ? 'background: var(--bg-card); color: var(--text-primary); box-shadow: 0 1px 2px rgba(0, 0, 0, 0.05);'
                : 'color: var(--text-muted);'
            "
            @click="setOrder('random')"
          >
            随机
          </button>
        </div>
      </div>

      <button
        v-if="hasActiveQuizProgress"
        type="button"
        class="btn-ghost w-full justify-center py-1.5 text-xs focus-ring"
        style="color: var(--text-muted);"
        @click="restartConfirmOpen = true"
      >
        <RotateCcw :size="12" />
        <span>重新开始本轮</span>
      </button>
    </section>

    <ConfirmDialog
      v-model:open="orderConfirmOpen"
      title="覆盖当前进度"
      :message="`切换题目顺序将重新开始本轮练习，并覆盖当前已答 ${answeredCount} / ${totalCount} 题的进度，是否继续？`"
      confirm-text="继续切换"
      danger
      @confirm="confirmOrderChange"
    />

    <ConfirmDialog
      v-model:open="restartConfirmOpen"
      title="重新开始本轮"
      :message="`确定清空当前已答 ${answeredCount} / ${totalCount} 题的进度并重新开始？`"
      confirm-text="重新开始"
      danger
      @confirm="confirmRestart"
    />
  </div>
</template>
