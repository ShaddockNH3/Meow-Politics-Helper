<script setup>
import { computed } from 'vue'
import {
  NButton,
  NCard,
  NFlex,
  NGi,
  NGrid,
  NIcon,
  NResult,
  NStatistic,
} from 'naive-ui'
import { Home, RotateCcw } from 'lucide-vue-next'
import {
  accuracy,
  chooseMode,
  modeInfo,
  resetForHome,
  state,
  totalQuestions,
} from '../stores/app'

const wrong = computed(() => Math.max(0, state.results.answered - state.results.correct))
const isQuizLike = computed(() => state.mode !== 'quickReview')
const gridBreakpoints = { xs: 0, s: 440 }

const resultStatus = computed(() => {
  if (!isQuizLike.value) return 'success'
  if (accuracy.value >= 85) return 'success'
  if (accuracy.value >= 60) return 'info'
  return 'warning'
})

const summaryText = computed(() => {
  if (!isQuizLike.value) {
    return `本轮共浏览 ${totalQuestions.value} 道题`
  }
  return `本轮共 ${totalQuestions.value} 道题，答错题目已记录到错题本`
})
</script>

<template>
  <n-card size="large" style="box-sizing: border-box">
    <n-flex vertical :size="20" style="min-width: 0">
      <n-result
        :status="resultStatus"
        :title="`本次${modeInfo?.name || '练习'}已完成`"
        :description="summaryText"
      />

      <n-grid
        v-if="isQuizLike"
        :cols="'2 s:4'"
        :breakpoints="gridBreakpoints"
        :x-gap="10"
        :y-gap="10"
        responsive="screen"
        item-responsive
      >
        <n-gi>
          <n-card size="small" embedded>
            <n-statistic label="已作答" :value="`${state.results.answered} / ${totalQuestions}`" />
          </n-card>
        </n-gi>
        <n-gi>
          <n-card size="small" embedded>
            <n-statistic label="答对" :value="state.results.correct" />
          </n-card>
        </n-gi>
        <n-gi>
          <n-card size="small" embedded>
            <n-statistic label="答错" :value="wrong" />
          </n-card>
        </n-gi>
        <n-gi>
          <n-card size="small" embedded>
            <n-statistic
              label="正确率"
              :value="state.results.answered ? `${accuracy}%` : '—'"
            />
          </n-card>
        </n-gi>
      </n-grid>

      <n-flex justify="center" :wrap="true" :size="12">
        <n-button
          v-if="wrong > 0 && state.mode === 'quizMode'"
          secondary
          type="error"
          size="large"
          @click="chooseMode('incorrectReview')"
        >
          <template #icon>
            <n-icon :size="17"><RotateCcw :stroke-width="2" /></n-icon>
          </template>
          回顾错题
        </n-button>
        <n-button type="primary" size="large" strong @click="resetForHome">
          <template #icon>
            <n-icon :size="17"><Home :stroke-width="2" /></n-icon>
          </template>
          返回主菜单
        </n-button>
      </n-flex>
    </n-flex>
  </n-card>
</template>
