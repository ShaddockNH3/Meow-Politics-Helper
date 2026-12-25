<script setup>
import { computed, onMounted } from 'vue'
import {
  NButton,
  NCard,
  NEmpty,
  NFlex,
  NGi,
  NGrid,
  NIcon,
  NSpace,
  NTag,
  NText,
  useMessage,
} from 'naive-ui'
import {
  BookOpen,
  ChevronRight,
  Keyboard,
  Library,
  PawPrint,
  PenLine,
  Plus,
  RotateCcw,
  Settings,
  Smartphone,
  Upload,
  X,
  Zap,
} from 'lucide-vue-next'
import { IS_STATIC_MODE } from '../api'
import {
  MODES,
  builtinCourseList,
  chaptersOf,
  chooseMode,
  clearSession,
  currentCourse,
  customCourseList,
  detectResume,
  refreshCourses,
  resumeQuiz,
  selectCourse,
  setView,
  state,
} from '../stores/app'
import { courseCardOverrides } from '../theme'

const message = useMessage()

const builtin = computed(() => builtinCourseList())
const custom = computed(() => customCourseList())
const activeCourse = computed(() => currentCourse.value)

const modeIcons = { zap: Zap, pen: PenLine, rotate: RotateCcw }
const gridBreakpoints = { xs: 0, s: 440, m: 768, l: 1024, xl: 1280, '2xl': 1536 }

const quickTools = [
  { key: 'import', label: '导入题库', icon: Upload, action: () => setView('import') },
  { key: 'banks', label: '题库管理', icon: Library, action: () => setView('banks') },
  {
    key: 'network',
    label: IS_STATIC_MODE ? '分享链接' : '手机访问',
    icon: Smartphone,
    action: () => setView('network'),
  },
  { key: 'shortcuts', label: '快捷键', icon: Keyboard, action: () => setView('shortcuts') },
  { key: 'guide', label: '使用指南', icon: BookOpen, action: () => setView('guide') },
  { key: 'settings', label: '设置', icon: Settings, action: () => setView('settings') },
]

onMounted(async () => {
  try {
    await refreshCourses()
    detectResume()
  } catch (err) {
    message.error(err.message)
  }
})

function chapterSummary(course) {
  const list = chaptersOf(course)
  return `${list.length} 章 · ${course.question_count} 题`
}

function categoryTagType(course) {
  if (course.custom) return 'warning'
  if (course.category === '毛概') return 'primary'
  return 'info'
}

function continueLast() {
  if (!resumeQuiz()) message.info('没有可继续的答题记录')
}
</script>

<template>
  <n-flex vertical :size="16" style="min-width: 0">
    <n-grid
      :cols="'1 m:12'"
      :breakpoints="gridBreakpoints"
      :x-gap="18"
      :y-gap="18"
      responsive="screen"
      item-responsive
    >
      <n-gi :span="'1 m:7'" style="min-width: 0">
        <n-flex vertical :size="10" style="min-width: 0">
          <n-text depth="2" style="font-size: 13px">选择课程</n-text>

          <n-grid
            v-if="builtin.length || custom.length"
            :cols="'1 s:2'"
            :breakpoints="gridBreakpoints"
            :x-gap="10"
            :y-gap="10"
            responsive="screen"
            item-responsive
          >
            <n-gi
              v-for="course in [...builtin, ...custom]"
              :key="course.key"
              style="min-width: 0"
            >
              <n-card
                size="small"
                hoverable
                style="box-sizing: border-box; cursor: pointer; height: 100%"
                :theme-overrides="
                  courseCardOverrides(state.darkMode, state.selectedCourse === course.key)
                "
                @click="selectCourse(course.key)"
              >
                <n-flex vertical :size="8" style="min-width: 0">
                  <n-flex align="flex-start" justify="space-between" :wrap="false" :size="8">
                    <n-text
                      strong
                      style="font-size: 14px; line-height: 1.45; word-break: break-word"
                    >
                      {{ course.name }}
                    </n-text>
                    <n-icon
                      v-if="state.selectedCourse === course.key"
                      :size="16"
                      style="flex-shrink: 0"
                      :color="state.darkMode ? '#F09252' : '#D97736'"
                    >
                      <PawPrint :stroke-width="2.1" />
                    </n-icon>
                  </n-flex>

                  <n-space :size="6" align="center">
                    <n-tag size="small" round :bordered="false" :type="categoryTagType(course)">
                      {{ course.category || (course.custom ? '自定义' : '内置') }}
                    </n-tag>
                    <n-tag size="small" :bordered="false">
                      {{ chapterSummary(course) }}
                    </n-tag>
                    <n-tag
                      v-if="course.incorrect_count > 0"
                      size="small"
                      round
                      :bordered="false"
                      type="error"
                    >
                      错题 {{ course.incorrect_count }}
                    </n-tag>
                  </n-space>
                </n-flex>
              </n-card>
            </n-gi>
          </n-grid>

          <n-card v-else size="small">
            <n-empty description="暂无可用题库，请刷新重试" />
          </n-card>

          <n-button dashed block size="medium" @click="setView('import')">
            <template #icon>
              <n-icon :size="15"><Plus :stroke-width="2" /></n-icon>
            </template>
            新建自定义题库
          </n-button>
        </n-flex>
      </n-gi>

      <n-gi :span="'1 m:5'" style="min-width: 0">
        <n-flex vertical :size="10" style="min-width: 0">
          <n-text depth="2" style="font-size: 13px">选择学习模式</n-text>

          <n-card
            v-if="state.canResume"
            size="small"
            style="box-sizing: border-box"
            :theme-overrides="courseCardOverrides(state.darkMode, true)"
          >
            <n-flex align="center" justify="space-between" :wrap="false" :size="10">
              <n-text style="font-size: 13px">上次的答题还没做完</n-text>
              <n-flex align="center" :size="4" :wrap="false" style="flex-shrink: 0">
                <n-button size="tiny" secondary type="primary" strong @click="continueLast">
                  继续作答
                </n-button>
                <n-button
                  size="tiny"
                  quaternary
                  circle
                  aria-label="忽略上次进度"
                  @click="clearSession"
                >
                  <template #icon>
                    <n-icon :size="14"><X :stroke-width="2" /></n-icon>
                  </template>
                </n-button>
              </n-flex>
            </n-flex>
          </n-card>

          <n-flex vertical :size="10">
            <n-card
              v-for="mode in MODES"
              :key="mode.key"
              size="small"
              hoverable
              style="box-sizing: border-box; cursor: pointer"
              @click="chooseMode(mode.key)"
            >
              <n-flex align="center" justify="space-between" :wrap="false" :size="10">
                <n-flex align="center" :size="12" :wrap="false" style="min-width: 0">
                  <n-tag
                    round
                    :bordered="false"
                    :type="mode.tagType"
                    style="width: 36px; height: 36px; justify-content: center; flex-shrink: 0"
                  >
                    <n-icon :size="18" :component="modeIcons[mode.icon]" />
                  </n-tag>
                  <n-flex vertical :size="2" style="min-width: 0">
                    <n-flex align="center" :size="6" :wrap="true">
                      <n-text strong style="font-size: 14px">{{ mode.name }}</n-text>
                      <n-tag
                        v-if="mode.key === 'incorrectReview' && activeCourse?.incorrect_count > 0"
                        size="tiny"
                        round
                        :bordered="false"
                        type="error"
                      >
                        {{ activeCourse.incorrect_count }} 题
                      </n-tag>
                    </n-flex>
                    <n-text depth="3" style="font-size: 12px">{{ mode.desc }}</n-text>
                  </n-flex>
                </n-flex>

                <n-icon :size="16" depth="3" style="flex-shrink: 0">
                  <ChevronRight :stroke-width="1.9" />
                </n-icon>
              </n-flex>
            </n-card>
          </n-flex>

          <n-grid
            :cols="'2 s:3'"
            :breakpoints="gridBreakpoints"
            :x-gap="10"
            :y-gap="10"
            responsive="screen"
            item-responsive
            style="margin-top: 4px"
          >
            <n-gi v-for="tool in quickTools" :key="tool.key" style="min-width: 0">
              <n-button secondary block size="medium" @click="tool.action">
                <template #icon>
                  <n-icon :size="15" :component="tool.icon" />
                </template>
                {{ tool.label }}
              </n-button>
            </n-gi>
          </n-grid>
        </n-flex>
      </n-gi>
    </n-grid>
  </n-flex>
</template>
