<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import {
  NAlert,
  NButton,
  NCard,
  NDrawer,
  NDrawerContent,
  NFlex,
  NGi,
  NGrid,
  NIcon,
  NInputGroup,
  NInputNumber,
  NProgress,
  NScrollbar,
  NSpace,
  NStatistic,
  NTag,
  NText,
  useDialog,
  useMessage,
} from 'naive-ui'
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Flag,
  LayoutGrid,
  X,
} from 'lucide-vue-next'
import {
  accuracy,
  chapterLabelOf,
  currentAnswerRecord,
  currentCourse,
  currentQuestion,
  finish,
  isLastQuestion,
  isMultiChoice,
  jumpToQuestion,
  modeInfo,
  nextQuestion,
  pickOption,
  prevQuestion,
  progressPercent,
  resetForHome,
  state,
  submitAnswer,
  totalQuestions,
} from '../stores/app'
import { loadShortcuts, normalizeKey } from '../composables/useShortcuts'
import { useViewport } from '../composables/useViewport'
import { optionCardOverrides } from '../theme'

const message = useMessage()
const dialog = useDialog()
const { viewportWidth, isMobile, isCompact } = useViewport()

const question = computed(() => currentQuestion.value)
const record = computed(() => currentAnswerRecord.value)
const isQuick = computed(() => state.mode === 'quickReview')
const showAnswer = computed(() => isQuick.value || Boolean(record.value?.submitted))

const activeSelections = computed(() =>
  record.value?.submitted ? record.value.selections : state.draftSelections,
)

const resolvedCorrectAnswer = computed(() =>
  String(record.value?.correctAnswer || question.value?.correct_answer || '').toUpperCase(),
)

const correctKeys = computed(() => resolvedCorrectAnswer.value.split('').filter(Boolean))

const sortedOptions = computed(() => {
  const opts = question.value?.options || {}
  return Object.entries(opts).sort(([a], [b]) => a.localeCompare(b))
})

const chapterText = computed(() =>
  chapterLabelOf(
    currentCourse.value,
    question.value?.original_chapter,
    question.value?.chapter_name,
  ),
)

const questionTypeTag = computed(() => {
  const t = String(question.value?.question_type || '单选题')
  if (t.includes('不定项')) return { type: 'primary', label: '不定项' }
  if (t.includes('多选')) return { type: 'warning', label: '多选题' }
  return { type: 'info', label: '单选题' }
})

const shortcuts = ref(loadShortcuts(state.userId))
const jumpInput = ref(null)
const paletteDrawer = ref(false)
const gridBreakpoints = { xs: 0, s: 480, m: 768, l: 1080 }

const drawerWidth = computed(() => Math.min(320, Math.max(260, viewportWidth.value - 36)))

function optionStatus(key) {
  const selected = activeSelections.value.includes(key)
  if (!showAnswer.value) {
    return selected ? 'selected' : 'default'
  }
  if (correctKeys.value.includes(key)) return 'correct'
  if (selected) return 'wrong'
  return 'default'
}

function optionBadgeType(key) {
  const status = optionStatus(key)
  if (status === 'correct') return 'success'
  if (status === 'wrong') return 'error'
  if (status === 'selected') return 'primary'
  return 'default'
}

function paletteButtonProps(index) {
  if (index === state.index) {
    return { type: 'primary', secondary: false, tertiary: false }
  }
  const ans = state.answers[index]
  if (ans?.submitted) {
    return { type: ans.correct ? 'success' : 'error', secondary: true, tertiary: false }
  }
  return { type: 'default', secondary: false, tertiary: true }
}

async function handleSubmit() {
  try {
    await submitAnswer()
  } catch (err) {
    message.warning(err.message)
  }
}

function primaryAction() {
  if (isQuick.value || showAnswer.value) {
    if (isLastQuestion.value) finish()
    else nextQuestion()
    return
  }
  handleSubmit()
}

function goNext() {
  if (isLastQuestion.value) finish()
  else nextQuestion()
}

function doJump() {
  if (jumpInput.value == null) return
  const idx = Math.min(Math.max(1, jumpInput.value), totalQuestions.value) - 1
  jumpToQuestion(idx)
  paletteDrawer.value = false
}

function selectPaletteIndex(index) {
  jumpToQuestion(index)
  paletteDrawer.value = false
}

function confirmExit() {
  dialog.warning({
    title: '结束本次练习',
    content:
      state.mode === 'quizMode'
        ? '当前进度会自动保留在本地，下次可继续作答。确定离开吗？'
        : '确定结束本次练习并返回主菜单吗？',
    positiveText: '结束',
    negativeText: '继续做题',
    onPositiveClick: () => resetForHome(),
  })
}

function onKeydown(event) {
  const tag = (document.activeElement?.tagName || '').toLowerCase()
  if (tag === 'input' || tag === 'textarea' || tag === 'select') return
  const key = normalizeKey(event.key)

  const optionEntry = Object.entries(shortcuts.value.options).find(
    ([, bound]) => normalizeKey(bound) === key,
  )
  if (optionEntry && !showAnswer.value) {
    const optKey = optionEntry[0]
    if (question.value?.options?.[optKey] != null) {
      pickOption(optKey)
      event.preventDefault()
      return
    }
  }

  if (key === normalizeKey(shortcuts.value.submit)) {
    primaryAction()
    event.preventDefault()
    return
  }
  if (key === normalizeKey(shortcuts.value.next)) {
    goNext()
    event.preventDefault()
    return
  }
  if (key === normalizeKey(shortcuts.value.previous)) {
    prevQuestion()
    event.preventDefault()
    return
  }
  if (key === normalizeKey(shortcuts.value.back)) {
    confirmExit()
    event.preventDefault()
  }
}

onMounted(() => window.addEventListener('keydown', onKeydown))
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))
</script>

<template>
  <n-flex v-if="question" vertical :size="12" style="min-width: 0">
    <n-flex align="center" justify="space-between" :wrap="true" :size="8">
      <n-space align="center" :size="6">
        <n-tag size="small" round :bordered="false" type="primary">
          {{ modeInfo?.name }}
        </n-tag>
        <n-text strong style="font-size: 14px">
          {{ state.index + 1 }} / {{ totalQuestions }}
        </n-text>
        <n-text v-if="chapterText" depth="3" style="font-size: 12px">
          · {{ chapterText }}
        </n-text>
        <n-text
          v-if="!isMobile && question.original_question_number"
          depth="3"
          style="font-size: 12px"
        >
          （原题 {{ question.original_question_number }}）
        </n-text>
      </n-space>

      <n-flex align="center" :size="6">
        <n-button v-if="isCompact" size="tiny" secondary @click="paletteDrawer = true">
          <template #icon>
            <n-icon :size="14"><LayoutGrid :stroke-width="1.9" /></n-icon>
          </template>
          答题卡
        </n-button>
        <n-button size="tiny" quaternary type="error" @click="confirmExit">
          <template #icon>
            <n-icon :size="14"><Flag :stroke-width="1.9" /></n-icon>
          </template>
          结束
        </n-button>
      </n-flex>
    </n-flex>

    <!-- 窄屏/手机端顶部紧凑进度条 -->
    <n-progress
      v-if="isCompact"
      type="line"
      :percentage="progressPercent"
      :show-indicator="false"
      :height="5"
    />

    <n-grid
      :cols="'1 m:12'"
      :breakpoints="gridBreakpoints"
      :x-gap="18"
      :y-gap="14"
      responsive="screen"
      item-responsive
    >
      <n-gi :span="'1 m:8'" style="min-width: 0">
        <n-flex vertical :size="12" style="min-width: 0">
          <n-card :size="isMobile ? 'small' : 'medium'" style="box-sizing: border-box">
            <n-flex vertical :size="14" style="min-width: 0">
              <n-space align="center" :size="8">
                <n-tag size="small" round :bordered="false" :type="questionTypeTag.type">
                  {{ questionTypeTag.label }}
                </n-tag>
                <n-tag
                  v-if="showAnswer && !isQuick"
                  size="small"
                  round
                  :bordered="false"
                  :type="record?.correct ? 'success' : 'error'"
                >
                  {{ record?.correct ? '答对' : '答错' }}
                </n-tag>
                <n-tag
                  v-if="record?.autoDeleted"
                  size="small"
                  round
                  :bordered="false"
                  type="success"
                >
                  已移出错题本
                </n-tag>
              </n-space>

              <n-text
                :style="{
                  fontSize: isMobile ? '15px' : '16px',
                  lineHeight: '1.75',
                  whiteSpace: 'pre-wrap',
                  wordBreak: 'break-word',
                }"
              >
                {{ question.question_text }}
              </n-text>

              <n-flex vertical :size="8" style="min-width: 0">
                <n-card
                  v-for="[key, text] in sortedOptions"
                  :key="key"
                  size="small"
                  :hoverable="!showAnswer"
                  :style="{
                    boxSizing: 'border-box',
                    cursor: showAnswer ? 'default' : 'pointer',
                  }"
                  :theme-overrides="optionCardOverrides(state.darkMode, optionStatus(key))"
                  @click="pickOption(key)"
                >
                  <n-flex align="flex-start" justify="space-between" :wrap="false" :size="10">
                    <n-flex
                      align="flex-start"
                      :wrap="false"
                      :size="10"
                      style="flex: 1; min-width: 0"
                    >
                      <n-tag
                        round
                        size="small"
                        :type="optionBadgeType(key)"
                        :bordered="optionStatus(key) === 'default'"
                        style="min-width: 24px; justify-content: center; font-weight: 600; flex-shrink: 0"
                      >
                        {{ key }}
                      </n-tag>
                      <n-text
                        style="
                          flex: 1;
                          min-width: 0;
                          font-size: 14px;
                          line-height: 1.65;
                          word-break: break-word;
                        "
                      >
                        {{ text }}
                      </n-text>
                    </n-flex>

                    <n-icon
                      v-if="showAnswer && optionStatus(key) === 'correct'"
                      :size="17"
                      style="flex-shrink: 0"
                      :color="state.darkMode ? '#5BB381' : '#3D8B62'"
                    >
                      <Check :stroke-width="2.4" />
                    </n-icon>
                    <n-icon
                      v-else-if="showAnswer && optionStatus(key) === 'wrong'"
                      :size="17"
                      style="flex-shrink: 0"
                      :color="state.darkMode ? '#E06C5A' : '#C94A38'"
                    >
                      <X :stroke-width="2.4" />
                    </n-icon>
                  </n-flex>
                </n-card>
              </n-flex>

              <n-alert
                v-if="showAnswer && resolvedCorrectAnswer"
                :type="isQuick ? 'warning' : record?.correct ? 'success' : 'error'"
                :bordered="false"
              >
                <template v-if="isQuick">
                  正确答案：<strong>{{ resolvedCorrectAnswer }}</strong>
                </template>
                <template v-else>
                  你的答案：<strong>{{ activeSelections.join('') }}</strong> · 正确答案：<strong
                    >{{ resolvedCorrectAnswer }}</strong
                  >
                </template>
              </n-alert>
            </n-flex>
          </n-card>

          <n-card
            size="small"
            :style="
              isMobile
                ? 'box-sizing: border-box; position: sticky; bottom: 8px; z-index: 15'
                : 'box-sizing: border-box'
            "
          >
            <n-flex align="center" justify="space-between" :wrap="false" :size="8">
              <n-button
                secondary
                :size="isMobile ? 'medium' : 'large'"
                :disabled="state.index === 0"
                @click="prevQuestion"
              >
                <template #icon>
                  <n-icon :size="16"><ChevronLeft :stroke-width="2" /></n-icon>
                </template>
                <span v-if="!isMobile">上一题</span>
              </n-button>

              <n-button
                v-if="!isQuick && !showAnswer"
                type="primary"
                :size="isMobile ? 'medium' : 'large'"
                strong
                style="flex: 1; max-width: 320px"
                :loading="state.submittingAnswer"
                :disabled="!state.draftSelections.length"
                @click="handleSubmit"
              >
                提交答案
              </n-button>
              <n-button
                v-else
                type="primary"
                :size="isMobile ? 'medium' : 'large'"
                strong
                style="flex: 1; max-width: 320px"
                @click="primaryAction"
              >
                {{ isLastQuestion ? '查看总结' : '下一题' }}
              </n-button>

              <n-button secondary :size="isMobile ? 'medium' : 'large'" @click="goNext">
                <span v-if="!isMobile">{{ isLastQuestion ? '总结' : '下一题' }}</span>
                <template #icon>
                  <n-icon :size="16"><ChevronRight :stroke-width="2" /></n-icon>
                </template>
              </n-button>
            </n-flex>
          </n-card>
        </n-flex>
      </n-gi>

      <!-- 宽屏右侧边栏（窄屏与手机端收纳进顶部「答题卡」抽屉，保持页面清爽不冗长） -->
      <n-gi v-if="!isCompact" :span="'1 m:4'" style="min-width: 0">
        <n-flex vertical :size="14">
          <n-card size="small">
            <n-flex vertical :size="12">
              <n-flex align="baseline" justify="space-between">
                <n-text strong>本次进度</n-text>
                <n-text depth="3" style="font-size: 12px">{{ progressPercent }}%</n-text>
              </n-flex>
              <n-progress
                type="line"
                :percentage="progressPercent"
                :show-indicator="false"
                :height="7"
              />

              <n-grid v-if="!isQuick" :cols="2" :x-gap="12">
                <n-gi>
                  <n-statistic label="已作答" :value="`${state.results.answered} / ${totalQuestions}`" />
                </n-gi>
                <n-gi>
                  <n-statistic
                    label="正确率"
                    :value="state.results.answered ? `${accuracy}%` : '—'"
                  />
                </n-gi>
              </n-grid>
            </n-flex>
          </n-card>

          <n-card size="small">
            <n-flex vertical :size="10">
              <n-flex align="center" justify="space-between">
                <n-text strong>答题卡</n-text>
                <n-space :size="6">
                  <n-tag size="tiny" :bordered="false" type="success">对</n-tag>
                  <n-tag size="tiny" :bordered="false" type="error">错</n-tag>
                  <n-tag size="tiny" :bordered="false">未答</n-tag>
                </n-space>
              </n-flex>

              <n-input-group>
                <n-input-number
                  v-model:value="jumpInput"
                  size="small"
                  :min="1"
                  :max="totalQuestions"
                  placeholder="题号"
                  style="flex: 1"
                  @keyup.enter="doJump"
                />
                <n-button size="small" type="primary" secondary @click="doJump">跳转</n-button>
              </n-input-group>

              <n-scrollbar style="max-height: 256px">
                <n-grid :cols="6" :x-gap="6" :y-gap="6" style="padding-right: 4px">
                  <n-gi
                    v-for="(item, idx) in state.questions"
                    :key="item.quiz_question_id"
                  >
                    <n-button
                      size="tiny"
                      block
                      v-bind="paletteButtonProps(idx)"
                      @click="selectPaletteIndex(idx)"
                    >
                      {{ idx + 1 }}
                    </n-button>
                  </n-gi>
                </n-grid>
              </n-scrollbar>
            </n-flex>
          </n-card>
        </n-flex>
      </n-gi>
    </n-grid>

    <n-drawer v-model:show="paletteDrawer" :width="drawerWidth" placement="right">
      <n-drawer-content title="答题卡" closable>
        <n-flex vertical :size="12">
          <n-grid v-if="!isQuick" :cols="2" :x-gap="10">
            <n-gi>
              <n-statistic label="已作答" :value="`${state.results.answered} / ${totalQuestions}`" />
            </n-gi>
            <n-gi>
              <n-statistic label="正确率" :value="state.results.answered ? `${accuracy}%` : '—'" />
            </n-gi>
          </n-grid>

          <n-space :size="6">
            <n-tag size="small" :bordered="false" type="primary">当前</n-tag>
            <n-tag size="small" :bordered="false" type="success">答对</n-tag>
            <n-tag size="small" :bordered="false" type="error">答错</n-tag>
          </n-space>

          <n-input-group>
            <n-input-number
              v-model:value="jumpInput"
              size="small"
              :min="1"
              :max="totalQuestions"
              placeholder="输入题号"
              style="flex: 1"
              @keyup.enter="doJump"
            />
            <n-button size="small" type="primary" secondary @click="doJump">跳转</n-button>
          </n-input-group>

          <n-grid :cols="5" :x-gap="8" :y-gap="8">
            <n-gi v-for="(item, idx) in state.questions" :key="item.quiz_question_id">
              <n-button
                size="small"
                block
                v-bind="paletteButtonProps(idx)"
                @click="selectPaletteIndex(idx)"
              >
                {{ idx + 1 }}
              </n-button>
            </n-gi>
          </n-grid>
        </n-flex>
      </n-drawer-content>
    </n-drawer>
  </n-flex>
</template>
