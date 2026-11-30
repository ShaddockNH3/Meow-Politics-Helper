<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue'
import {
  NButton,
  NCard,
  NCheckbox,
  NCheckboxGroup,
  NEmpty,
  NFlex,
  NForm,
  NFormItem,
  NGi,
  NGrid,
  NIcon,
  NInput,
  NPageHeader,
  NPagination,
  NPopconfirm,
  NRadioButton,
  NRadioGroup,
  NSelect,
  NSpace,
  NSpin,
  NTabPane,
  NTabs,
  NTag,
  NText,
  useDialog,
  useMessage,
} from 'naive-ui'
import { Plus, Search, Trash2 } from 'lucide-vue-next'
import { api } from '../api'
import { isMultiChoice, refreshCourses, setView, state } from '../stores/app'

const message = useMessage()
const dialog = useDialog()

const loading = ref(true)
const saving = ref(false)
const draft = reactive({ courseName: '', chapters: {}, chapterNames: {} })
const activeChapter = ref('')
const keyword = ref('')
const page = ref(1)
const pageSize = 8
const gridBreakpoints = { xs: 0, s: 560 }

const chapterKeys = computed(() =>
  Object.keys(draft.chapters).sort((a, b) => Number(a) - Number(b)),
)
const currentList = computed(() => draft.chapters[activeChapter.value] || [])

const filteredEntries = computed(() => {
  const q = keyword.value.trim().toLowerCase()
  return currentList.value
    .map((item, realIndex) => ({ item, realIndex }))
    .filter(({ item }) => {
      if (!q) return true
      return (
        String(item.question_text || '')
          .toLowerCase()
          .includes(q) ||
        String(item.question_number || '')
          .toLowerCase()
          .includes(q)
      )
    })
})

const pagedEntries = computed(() => {
  const start = (page.value - 1) * pageSize
  return filteredEntries.value.slice(start, start + pageSize)
})

watch([activeChapter, keyword], () => {
  page.value = 1
})

onMounted(load)

async function load() {
  loading.value = true
  try {
    const data = await api.courseDetail(state.userId, state.bankDraft)
    draft.courseName = data.meta?.course_name || '自定义题库'
    draft.chapters = normalizeChapters(data.chapters || {})
    draft.chapterNames = { ...(data.meta?.chapter_names || {}) }
    const keys = Object.keys(draft.chapters).sort((a, b) => Number(a) - Number(b))
    activeChapter.value = keys[0] || ''
  } catch (err) {
    message.error(err.message)
    setView('banks', { push: false })
  } finally {
    loading.value = false
  }
}

function normalizeChapters(chapters) {
  const result = {}
  Object.keys(chapters).forEach((key) => {
    result[key] = (chapters[key] || []).map((q) => {
      const opts = { A: '', B: '', C: '', D: '', ...(q.options || {}) }
      return {
        question_number: q.question_number || '',
        question_type: q.question_type || '单选题',
        question_text: q.question_text || '',
        options: opts,
        hasOptionE: Boolean(q.options?.E),
        correct_answer: String(q.correct_answer || '').toUpperCase(),
      }
    })
  })
  return result
}

function serializeChapters() {
  const out = {}
  Object.keys(draft.chapters).forEach((key) => {
    out[key] = (draft.chapters[key] || []).map((q) => {
      const options = {}
      ;['A', 'B', 'C', 'D', 'E'].forEach((optKey) => {
        if (optKey === 'E' && !q.hasOptionE) return
        const val = String(q.options?.[optKey] || '').trim()
        if (val) options[optKey] = val
      })
      return {
        question_number: q.question_number,
        question_type: q.question_type,
        question_text: q.question_text,
        options,
        correct_answer: q.correct_answer,
      }
    })
  })
  return out
}

function chapterLabel(key) {
  return draft.chapterNames[key] || `第 ${Number(key) + 1} 章`
}

function optionKeysOf(question) {
  return question.hasOptionE ? ['A', 'B', 'C', 'D', 'E'] : ['A', 'B', 'C', 'D']
}

function toggleOptionE(question) {
  question.hasOptionE = !question.hasOptionE
  if (!question.hasOptionE) {
    question.options.E = ''
    question.correct_answer = String(question.correct_answer || '')
      .replace(/E/gi, '')
  } else if (question.options.E == null) {
    question.options.E = ''
  }
}

function splitMultiAnswer(ans) {
  return String(ans || '')
    .toUpperCase()
    .split('')
    .filter(Boolean)
}

function updateMultiAnswer(question, values) {
  question.correct_answer = [...values].sort().join('')
}

function onQuestionTypeChange(question, newType) {
  question.question_type = newType
  if (!isMultiChoice(newType) && question.correct_answer.length > 1) {
    question.correct_answer = question.correct_answer[0]
  }
}

function addChapter() {
  const next = chapterKeys.value.length
    ? Number(chapterKeys.value[chapterKeys.value.length - 1]) + 1
    : 0
  const key = String(next)
  draft.chapters[key] = [
    {
      question_number: '1',
      question_type: '单选题',
      question_text: '',
      options: { A: '', B: '', C: '', D: '' },
      hasOptionE: false,
      correct_answer: 'A',
    },
  ]
  draft.chapterNames[key] = `第 ${next + 1} 章`
  activeChapter.value = key
}

function confirmCloseChapter(targetKey) {
  if (chapterKeys.value.length <= 1) {
    message.warning('题库至少需要保留一个章节')
    return
  }
  dialog.warning({
    title: '删除章节确认',
    content: `确定删除「${chapterLabel(targetKey)}」及其中的 ${draft.chapters[targetKey]?.length || 0} 道题目吗？保存前可通过放弃编辑恢复。`,
    positiveText: '删除该章',
    negativeText: '取消',
    onPositiveClick: () => {
      delete draft.chapters[targetKey]
      delete draft.chapterNames[targetKey]
      if (activeChapter.value === targetKey) {
        activeChapter.value = chapterKeys.value[0] || ''
      }
    },
  })
}

function addQuestion() {
  const list = draft.chapters[activeChapter.value]
  if (!list) return
  list.push({
    question_number: String(list.length + 1),
    question_type: '单选题',
    question_text: '',
    options: { A: '', B: '', C: '', D: '' },
    hasOptionE: false,
    correct_answer: 'A',
  })
  keyword.value = ''
  page.value = Math.max(1, Math.ceil(list.length / pageSize))
}

function removeQuestion(realIndex) {
  draft.chapters[activeChapter.value].splice(realIndex, 1)
  const maxPage = Math.max(1, Math.ceil(filteredEntries.value.length / pageSize))
  if (page.value > maxPage) page.value = maxPage
}

async function save() {
  if (!draft.courseName.trim()) {
    message.warning('题库名称不能为空')
    return
  }
  saving.value = true
  try {
    const data = await api.saveCourse({
      user_id: state.userId,
      course: state.bankDraft,
      course_name: draft.courseName.trim(),
      chapter_names: draft.chapterNames,
      chapters: serializeChapters(),
    })
    message.success(`保存成功！当前共 ${data.questions ?? 0} 道有效题目`)
    await refreshCourses()
    await load()
  } catch (err) {
    message.error(err.message)
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <n-flex vertical :size="16">
    <n-page-header
      title="可视化题库编辑器"
      :subtitle="draft.courseName || '自定义题库'"
      @back="setView('banks', { push: false })"
    >
      <template #extra>
        <n-space :size="8">
          <n-button size="medium" type="primary" strong :loading="saving" @click="save">
            保存全部修改
          </n-button>
        </n-space>
      </template>
    </n-page-header>

    <n-spin v-if="loading" size="large" style="padding: 48px 0" />

    <template v-else>
      <n-card size="medium">
        <n-grid
          :cols="'1 s:2'"
          :breakpoints="gridBreakpoints"
          :x-gap="14"
          responsive="screen"
          item-responsive
        >
          <n-gi>
            <n-form-item label="题库名称" :show-feedback="false">
              <n-input v-model:value="draft.courseName" placeholder="例如：马原期末冲刺" />
            </n-form-item>
          </n-gi>
          <n-gi>
            <n-form-item label="当前选中章节显示名称" :show-feedback="false">
              <n-input
                :value="draft.chapterNames[activeChapter] || ''"
                placeholder="例如：第一章 世界的物质性"
                @update:value="(v) => (draft.chapterNames[activeChapter] = v)"
              />
            </n-form-item>
          </n-gi>
        </n-grid>
      </n-card>

      <n-card size="medium">
        <n-flex vertical :size="14">
          <n-tabs
            v-model:value="activeChapter"
            type="card"
            addable
            :closable="chapterKeys.length > 1"
            @add="addChapter"
            @close="confirmCloseChapter"
          >
            <n-tab-pane
              v-for="key in chapterKeys"
              :key="key"
              :name="key"
              :tab="`${chapterLabel(key)} (${draft.chapters[key]?.length || 0})`"
            />
          </n-tabs>

          <n-flex align="center" justify="space-between" :wrap="true" :size="10">
            <n-input
              v-model:value="keyword"
              clearable
              size="small"
              placeholder="按题干或题号搜索本章题目…"
              style="max-width: 280px"
            >
              <template #prefix>
                <n-icon :size="14"><Search :stroke-width="2" /></n-icon>
              </template>
            </n-input>

            <n-button size="small" type="primary" secondary @click="addQuestion">
              <template #icon>
                <n-icon :size="14"><Plus :stroke-width="2" /></n-icon>
              </template>
              在本章末尾新增一题
            </n-button>
          </n-flex>

          <n-empty v-if="!filteredEntries.length" description="当前没有匹配的题目" />

          <n-flex v-else vertical :size="12">
            <n-card
              v-for="{ item: question, realIndex } in pagedEntries"
              :key="realIndex"
              size="small"
              embedded
            >
              <n-flex vertical :size="10">
                <n-flex align="center" justify="space-between" :size="8">
                  <n-space align="center" :size="8">
                    <n-tag size="small" round :bordered="false" type="primary">
                      #{{ realIndex + 1 }}
                    </n-tag>
                    <n-input
                      v-model:value="question.question_number"
                      size="small"
                      placeholder="题号"
                      style="width: 96px"
                    />
                    <n-select
                      :value="question.question_type"
                      size="small"
                      :options="[
                        { label: '单选题', value: '单选题' },
                        { label: '多选题', value: '多选题' },
                        { label: '不定项', value: '不定项' },
                      ]"
                      style="width: 108px"
                      @update:value="(v) => onQuestionTypeChange(question, v)"
                    />
                  </n-space>

                  <n-space align="center" :size="6">
                    <n-button size="tiny" quaternary @click="toggleOptionE(question)">
                      {{ question.hasOptionE ? '移除选项 E' : '+ 选项 E' }}
                    </n-button>
                    <n-popconfirm
                      positive-text="删除此题"
                      negative-text="取消"
                      @positive-click="removeQuestion(realIndex)"
                    >
                      <template #trigger>
                        <n-button size="tiny" quaternary type="error">
                          <template #icon>
                            <n-icon :size="13"><Trash2 :stroke-width="2" /></n-icon>
                          </template>
                          删除
                        </n-button>
                      </template>
                      确定删除本章第 {{ realIndex + 1 }} 题吗？
                    </n-popconfirm>
                  </n-space>
                </n-flex>

                <n-input
                  v-model:value="question.question_text"
                  type="textarea"
                  :rows="2"
                  placeholder="请输入题干内容…"
                />

                <n-grid
                  :cols="'1 s:2'"
                  :breakpoints="gridBreakpoints"
                  :x-gap="10"
                  :y-gap="8"
                  responsive="screen"
                  item-responsive
                >
                  <n-gi v-for="optKey in optionKeysOf(question)" :key="optKey">
                    <n-input
                      v-model:value="question.options[optKey]"
                      size="small"
                      :placeholder="`选项 ${optKey} 内容`"
                    >
                      <template #prefix>
                        <n-text strong type="primary" style="margin-right: 4px">
                          {{ optKey }}
                        </n-text>
                      </template>
                    </n-input>
                  </n-gi>
                </n-grid>

                <n-flex align="center" :size="10" :wrap="true">
                  <n-text depth="2" style="font-size: 13px">点击设定正确答案：</n-text>
                  <n-radio-group
                    v-if="!isMultiChoice(question.question_type)"
                    v-model:value="question.correct_answer"
                    size="small"
                  >
                    <n-radio-button v-for="k in optionKeysOf(question)" :key="k" :value="k">
                      {{ k }}
                    </n-radio-button>
                  </n-radio-group>

                  <n-checkbox-group
                    v-else
                    :value="splitMultiAnswer(question.correct_answer)"
                    @update:value="(vals) => updateMultiAnswer(question, vals)"
                  >
                    <n-space :size="10">
                      <n-checkbox
                        v-for="k in optionKeysOf(question)"
                        :key="k"
                        :value="k"
                        :label="k"
                      />
                    </n-space>
                  </n-checkbox-group>
                </n-flex>
              </n-flex>
            </n-card>
          </n-flex>

          <n-flex v-if="filteredEntries.length > pageSize" justify="center">
            <n-pagination
              v-model:page="page"
              :page-size="pageSize"
              :item-count="filteredEntries.length"
            />
          </n-flex>
        </n-flex>
      </n-card>
    </template>
  </n-flex>
</template>
