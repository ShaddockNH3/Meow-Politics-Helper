<script setup>
import { computed } from 'vue'
import {
  NAlert,
  NButton,
  NCard,
  NCheckbox,
  NCheckboxGroup,
  NFlex,
  NGi,
  NGrid,
  NIcon,
  NPageHeader,
  NRadioButton,
  NRadioGroup,
  NSwitch,
  NTag,
  NText,
  useMessage,
} from 'naive-ui'
import { PawPrint, Sparkles } from 'lucide-vue-next'
import {
  chapters,
  currentCourse,
  goBack,
  modeInfo,
  selectAllChapters,
  setView,
  startMode,
  state,
  toggleAutoDelete,
} from '../stores/app'

const message = useMessage()
const course = computed(() => currentCourse.value)
const gridBreakpoints = { xs: 0, s: 480, m: 760, l: 1024 }

const allSelected = computed(
  () => chapters.value.length > 0 && state.selectedChapters.length === chapters.value.length,
)
const canStart = computed(() => {
  if (!course.value) return false
  if (state.mode === 'incorrectReview') return true
  return state.selectedChapters.length > 0
})

async function start() {
  try {
    await startMode()
  } catch (err) {
    message.warning(err.message)
  }
}
</script>

<template>
  <n-flex vertical :size="16">
    <n-page-header :title="modeInfo?.name || '开始练习'" @back="goBack">
      <template #subtitle>
        <n-text depth="3">
          {{ course?.name || '未选择题库' }}
          <template v-if="course"> · 共 {{ course.question_count }} 题</template>
        </n-text>
      </template>
      <template #extra>
        <n-button size="small" secondary @click="setView('home', { push: false })">
          更换题库
        </n-button>
      </template>
    </n-page-header>

    <n-card v-if="state.mode !== 'incorrectReview'" size="medium">
      <n-flex vertical :size="12">
        <n-flex align="center" justify="space-between">
          <n-flex align="center" :size="8">
            <n-text strong>选择练习章节</n-text>
            <n-tag size="tiny" round :bordered="false" type="primary">
              已选 {{ state.selectedChapters.length }} / {{ chapters.length }}
            </n-tag>
          </n-flex>
          <n-button size="tiny" secondary type="primary" @click="selectAllChapters">
            {{ allSelected ? '取消全选' : '全选全部章节' }}
          </n-button>
        </n-flex>

        <n-checkbox-group v-model:value="state.selectedChapters">
          <n-grid
            :cols="'2 s:3 m:4'"
            :breakpoints="gridBreakpoints"
            :x-gap="10"
            :y-gap="12"
            responsive="screen"
            item-responsive
          >
            <n-gi v-for="chapter in chapters" :key="chapter.key">
              <n-checkbox :value="chapter.key" :label="chapter.name" />
            </n-gi>
          </n-grid>
        </n-checkbox-group>
      </n-flex>
    </n-card>

    <n-card v-else size="medium">
      <n-flex vertical :size="12">
        <n-flex align="center" :size="8">
          <n-icon :size="18" :color="state.darkMode ? '#F09252' : '#D97736'">
            <PawPrint :stroke-width="2" />
          </n-icon>
          <n-text strong>错题本范围说明</n-text>
        </n-flex>

        <n-alert
          :type="course?.incorrect_count > 0 ? 'info' : 'success'"
          :bordered="false"
        >
          <template v-if="course?.incorrect_count > 0">
            「{{ course?.name }}」当前共有 <strong>{{ course.incorrect_count }}</strong> 道错题，本轮将以随机乱序方式逐题抽查。
          </template>
          <template v-else>
            太棒啦！「{{ course?.name }}」目前没有待复习的错题喵 🎉
          </template>
        </n-alert>

        <n-flex align="center" justify="space-between" :size="12" style="padding-top: 4px">
          <n-flex vertical :size="2">
            <n-text strong>答对后自动移出错题本</n-text>
            <n-text depth="3" style="font-size: 12px">
              开启后，回顾时一次答对的题目会自动从错题本归档移除
            </n-text>
          </n-flex>
          <n-switch :value="state.autoDeleteIncorrect" @update:value="toggleAutoDelete" />
        </n-flex>
      </n-flex>
    </n-card>

    <n-card v-if="state.mode !== 'incorrectReview'" size="medium">
      <n-flex align="center" justify="space-between" :wrap="true" :size="12">
        <n-flex vertical :size="2">
          <n-text strong>出题顺序</n-text>
          <n-text depth="3" style="font-size: 12px">
            一刷建议按章节正序梳理脉络，考前自测推荐随机打乱防背位置
          </n-text>
        </n-flex>
        <n-radio-group v-model:value="state.order" size="medium">
          <n-radio-button value="sequential">章节正序</n-radio-button>
          <n-radio-button value="random">随机乱序</n-radio-button>
        </n-radio-group>
      </n-flex>
    </n-card>

    <n-button
      type="primary"
      size="large"
      block
      strong
      :disabled="!canStart || (state.mode === 'incorrectReview' && !course?.incorrect_count)"
      @click="start"
    >
      <template #icon>
        <n-icon :size="18"><Sparkles :stroke-width="2" /></n-icon>
      </template>
      开始{{ modeInfo?.name }}
    </n-button>
  </n-flex>
</template>
