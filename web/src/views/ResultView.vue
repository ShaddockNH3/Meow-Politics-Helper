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
const gridBreakpoints = { xs: 0, s: 480 }

const resultStatus = computed(() => {
  if (!isQuizLike.value) return 'success'
  if (accuracy.value >= 85) return 'success'
  if (accuracy.value >= 60) return 'info'
  return 'warning'
})

const encouragement = computed(() => {
  if (!isQuizLike.value) {
    return `本轮共速刷过目 ${totalQuestions.value} 道题目，考前印象又加深了一层喵！`
  }
  if (accuracy.value >= 90) {
    return '🐾 太厉害啦！猫猫疯狂给你鼓掌，保持这个手感稳过期末！'
  }
  if (accuracy.value >= 60) {
    return '🐱 稳扎稳打！答错的题目已经自动收进错题本，随时可以针对性消灭～'
  }
  return '🧶 万事开头难，错题本已经帮你把薄弱点整理好啦，去错题回顾再刷一轮吧！'
})
</script>

<template>
  <n-card size="large">
    <n-flex vertical :size="22">
      <n-result
        :status="resultStatus"
        :title="`本轮${modeInfo?.name || '练习'}完成啦！`"
        :description="encouragement"
      />

      <n-grid
        v-if="isQuizLike"
        :cols="'2 s:4'"
        :breakpoints="gridBreakpoints"
        :x-gap="12"
        :y-gap="12"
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
            <n-statistic label="答对题数" :value="state.results.correct" />
          </n-card>
        </n-gi>
        <n-gi>
          <n-card size="small" embedded>
            <n-statistic label="答错题数" :value="wrong" />
          </n-card>
        </n-gi>
        <n-gi>
          <n-card size="small" embedded>
            <n-statistic
              label="本轮正确率"
              :value="state.results.answered ? `${accuracy}%` : '—'"
            />
          </n-card>
        </n-gi>
      </n-grid>

      <n-flex justify="center" :size="12">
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
          立即回顾错题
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
