<script setup>
import { computed, reactive, ref } from 'vue'
import {
  NButton,
  NCard,
  NCode,
  NCollapse,
  NCollapseItem,
  NFlex,
  NForm,
  NFormItem,
  NGi,
  NGrid,
  NIcon,
  NInput,
  NPageHeader,
  NRadioButton,
  NRadioGroup,
  NSelect,
  NText,
  useMessage,
} from 'naive-ui'
import { Copy, CopyCheck, Upload } from 'lucide-vue-next'
import { api } from '../api'
import { customCourseList, goBack, refreshCourses, setView, state } from '../stores/app'
import { DEFAULT_PROMPT } from '../prompt'

const message = useMessage()
const copied = ref(false)
const submitting = ref(false)
const gridBreakpoints = { xs: 0, s: 560 }

const custom = computed(() => customCourseList())

const form = reactive({
  target_mode: 'new',
  target_course: '',
  course_name: '',
  course_key: '',
  chapter_key: '',
  chapter_name: '第一单元',
  json_text: '',
})

async function copyPrompt() {
  try {
    await navigator.clipboard.writeText(DEFAULT_PROMPT)
    copied.value = true
    message.success('AI 出题提示词已复制到剪贴板')
    setTimeout(() => {
      copied.value = false
    }, 2000)
  } catch {
    message.warning('自动复制受限，请展开下方提示词全文手动复制')
  }
}

async function submit() {
  if (!form.json_text.trim()) {
    message.warning('请先粘贴需要导入的题库 JSON 内容')
    return
  }
  if (form.target_mode === 'existing' && !form.target_course) {
    message.warning('请先选择一个已有的自定义题库')
    return
  }
  submitting.value = true
  try {
    const data = await api.importJSON({
      user_id: state.userId,
      target_mode: form.target_mode,
      target_course: form.target_course,
      course_key: form.course_key,
      course_name: form.course_name || '自定义题库',
      chapter_key: form.chapter_key,
      chapter_name: form.chapter_name,
      json_text: form.json_text,
    })
    message.success(`导入成功！共写入 ${data.questions || 0} 道题目 🎉`)
    form.json_text = ''
    await refreshCourses()
    if (data.course?.course_key) {
      state.selectedCourse = data.course.course_key
    }
    setView('banks', { push: false })
  } catch (err) {
    message.error(err.message)
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <n-flex vertical :size="16">
    <n-page-header
      title="导入自定义题库"
      subtitle="复制提示词交给任意 AI 生成 JSON，粘贴即可一键建库"
      @back="goBack"
    />

    <n-card size="medium">
      <n-flex vertical :size="12">
        <n-flex align="center" justify="space-between" :wrap="true" :size="12">
          <n-flex vertical :size="2">
            <n-text strong>第一步 · 复制外部 AI 出题提示词</n-text>
            <n-text depth="3" style="font-size: 12px">
              把提示词连同复习讲义发给 Gemini / ChatGPT / DeepSeek 等网页端，将生成的 JSON 粘贴到下方
            </n-text>
          </n-flex>
          <n-button
            size="small"
            :type="copied ? 'success' : 'primary'"
            secondary
            @click="copyPrompt"
          >
            <template #icon>
              <n-icon :size="15">
                <CopyCheck v-if="copied" :stroke-width="2" />
                <Copy v-else :stroke-width="2" />
              </n-icon>
            </template>
            {{ copied ? '已复制提示词' : '一键复制提示词' }}
          </n-button>
        </n-flex>

        <n-collapse>
          <n-collapse-item title="展开查看提示词全文" name="prompt">
            <n-card size="small" embedded>
              <n-code :code="DEFAULT_PROMPT" word-wrap />
            </n-card>
          </n-collapse-item>
        </n-collapse>
      </n-flex>
    </n-card>

    <n-card size="medium">
      <n-form label-placement="top" :show-require-mark="false">
        <n-form-item label="导入目标位置">
          <n-radio-group v-model:value="form.target_mode">
            <n-radio-button value="new">创建全新题库</n-radio-button>
            <n-radio-button value="existing" :disabled="!custom.length">
              追加到已有自定义题库
            </n-radio-button>
          </n-radio-group>
        </n-form-item>

        <n-form-item v-if="form.target_mode === 'existing'" label="选择已有自定义题库">
          <n-select
            v-model:value="form.target_course"
            :options="custom.map((c) => ({ label: `${c.name}（${c.question_count} 题）`, value: c.key }))"
            placeholder="请选择要追加章节的题库"
          />
        </n-form-item>

        <n-grid
          v-else
          :cols="'1 s:2'"
          :breakpoints="gridBreakpoints"
          :x-gap="12"
          responsive="screen"
          item-responsive
        >
          <n-gi>
            <n-form-item label="题库展示名称">
              <n-input v-model:value="form.course_name" placeholder="例如：2026 马原期末重点" />
            </n-form-item>
          </n-gi>
          <n-gi>
            <n-form-item label="自定义英文标识（选填，留空自动生成）">
              <n-input v-model:value="form.course_key" placeholder="例如：mayuan_2026" />
            </n-form-item>
          </n-gi>
        </n-grid>

        <n-grid
          :cols="'1 s:2'"
          :breakpoints="gridBreakpoints"
          :x-gap="12"
          responsive="screen"
          item-responsive
        >
          <n-gi>
            <n-form-item label="章节名称">
              <n-input v-model:value="form.chapter_name" placeholder="例如：第一章 唯物论" />
            </n-form-item>
          </n-gi>
          <n-gi>
            <n-form-item label="指定章节序号（选填，留空自动顺延）">
              <n-input v-model:value="form.chapter_key" placeholder="留空自动分配新章节" />
            </n-form-item>
          </n-gi>
        </n-grid>

        <n-form-item label="题库 JSON 内容（支持标准数组或代码块包裹）">
          <n-input
            v-model:value="form.json_text"
            type="textarea"
            :rows="10"
            placeholder='[
  {
    "question_number": "1",
    "question_type": "单选题",
    "question_text": "题干内容",
    "options": { "A": "选项A", "B": "选项B", "C": "选项C", "D": "选项D" },
    "correct_answer": "A"
  }
]'
          />
        </n-form-item>

        <n-button
          type="primary"
          size="large"
          block
          strong
          :loading="submitting"
          @click="submit"
        >
          <template #icon>
            <n-icon :size="17"><Upload :stroke-width="2" /></n-icon>
          </template>
          解析并导入题库
        </n-button>
      </n-form>
    </n-card>
  </n-flex>
</template>
