<script setup>
import { computed, onMounted } from 'vue'
import {
  NAlert,
  NButton,
  NCard,
  NDivider,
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
  Zap,
} from 'lucide-vue-next'
import {
  MODES,
  builtinCourseList,
  chaptersOf,
  chooseMode,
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
const gridBreakpoints = { xs: 0, s: 520, m: 820, l: 1080, xl: 1280, '2xl': 1536 }

const quickTools = [
  { key: 'import', label: '导入题库', icon: Upload, action: () => setView('import') },
  { key: 'banks', label: '题库管理', icon: Library, action: () => setView('banks') },
  { key: 'network', label: '手机访问', icon: Smartphone, action: () => setView('network') },
  { key: 'shortcuts', label: '快捷键', icon: Keyboard, action: () => setView('shortcuts') },
  { key: 'guide', label: '使用指南', icon: BookOpen, action: () => setView('guide') },
  { key: 'settings', label: '账号设置', icon: Settings, action: () => setView('settings') },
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
  if (!resumeQuiz()) message.info('没有找到可继续的答题进度')
}
</script>

<template>
  <n-flex vertical :size="18">
    <n-alert v-if="state.canResume" type="warning" :bordered="false" closable>
      <n-flex align="center" justify="space-between" :size="12">
        <n-text>🐾 猫猫帮你留着书签呢：上次有一轮答题还没做完，要接着往下刷吗？</n-text>
        <n-button size="small" type="primary" strong @click="continueLast">继续上次答题</n-button>
      </n-flex>
    </n-alert>

    <n-grid
      :cols="'1 m:12'"
      :breakpoints="gridBreakpoints"
      :x-gap="20"
      :y-gap="20"
      responsive="screen"
      item-responsive
    >
      <!-- 左栏：课程题库选择 -->
      <n-gi :span="'1 m:7'">
        <n-flex vertical :size="12">
          <n-flex align="center" justify="space-between">
            <n-flex align="center" :size="8">
              <n-text strong style="font-size: 15px">第一步 · 选择课程题库</n-text>
              <n-tag size="tiny" round :bordered="false">
                共 {{ builtin.length + custom.length }} 门
              </n-tag>
            </n-flex>
            <n-button text size="tiny" type="primary" @click="setView('import')">
              <template #icon>
                <n-icon :size="14"><Plus :stroke-width="2" /></n-icon>
              </template>
              粘贴 JSON 导入
            </n-button>
          </n-flex>

          <n-grid
            v-if="builtin.length || custom.length"
            :cols="'1 s:2'"
            :breakpoints="gridBreakpoints"
            :x-gap="12"
            :y-gap="12"
            responsive="screen"
            item-responsive
          >
            <n-gi v-for="course in [...builtin, ...custom]" :key="course.key">
              <n-card
                size="small"
                hoverable
                style="cursor: pointer; height: 100%"
                :theme-overrides="
                  courseCardOverrides(state.darkMode, state.selectedCourse === course.key)
                "
                @click="selectCourse(course.key)"
              >
                <n-flex vertical :size="10">
                  <n-flex align="flex-start" justify="space-between" :wrap="false" :size="8">
                    <n-text strong style="font-size: 14px; line-height: 1.45">
                      {{ course.name }}
                    </n-text>
                    <n-icon
                      v-if="state.selectedCourse === course.key"
                      :size="17"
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
            <n-empty description="还没有加载到可用题库，请稍候或刷新重试" />
          </n-card>

          <n-button dashed block size="medium" @click="setView('import')">
            <template #icon>
              <n-icon :size="15"><Plus :stroke-width="2" /></n-icon>
            </template>
            新建 / 导入自定义题库（支持 AI 生成提示词）
          </n-button>
        </n-flex>
      </n-gi>

      <!-- 右栏：核心学习模式 + 快捷工具栏 -->
      <n-gi :span="'1 m:5'">
        <n-flex vertical :size="12">
          <n-flex align="center" justify="space-between">
            <n-text strong style="font-size: 15px">第二步 · 选择学习模式</n-text>
            <n-tag v-if="activeCourse" size="small" round :bordered="false" type="primary">
              当前：{{ activeCourse.name }}
            </n-tag>
          </n-flex>

          <n-flex vertical :size="10">
            <n-card
              v-for="mode in MODES"
              :key="mode.key"
              size="small"
              hoverable
              style="cursor: pointer"
              @click="chooseMode(mode.key)"
            >
              <n-flex align="center" justify="space-between" :wrap="false" :size="12">
                <n-flex align="center" :size="12" :wrap="false">
                  <n-tag
                    round
                    :bordered="false"
                    :type="mode.tagType"
                    style="width: 38px; height: 38px; justify-content: center"
                  >
                    <n-icon :size="19" :component="modeIcons[mode.icon]" />
                  </n-tag>
                  <n-flex vertical :size="2">
                    <n-flex align="center" :size="8">
                      <n-text strong style="font-size: 14px">{{ mode.name }}</n-text>
                      <n-tag
                        v-if="mode.key === 'incorrectReview' && activeCourse"
                        size="tiny"
                        round
                        :bordered="false"
                        :type="activeCourse.incorrect_count > 0 ? 'error' : 'success'"
                      >
                        {{
                          activeCourse.incorrect_count > 0
                            ? `${activeCourse.incorrect_count} 道待攻克`
                            : '零错题 🎉'
                        }}
                      </n-tag>
                    </n-flex>
                    <n-text depth="3" style="font-size: 12px">{{ mode.desc }}</n-text>
                  </n-flex>
                </n-flex>

                <n-icon :size="16" depth="3">
                  <ChevronRight :stroke-width="1.9" />
                </n-icon>
              </n-flex>
            </n-card>
          </n-flex>

          <n-divider style="margin: 6px 0 2px">
            <n-text depth="3" style="font-size: 12px">百宝箱与设置</n-text>
          </n-divider>

          <n-grid
            :cols="'2 s:3'"
            :breakpoints="gridBreakpoints"
            :x-gap="10"
            :y-gap="10"
            responsive="screen"
            item-responsive
          >
            <n-gi v-for="tool in quickTools" :key="tool.key">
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
