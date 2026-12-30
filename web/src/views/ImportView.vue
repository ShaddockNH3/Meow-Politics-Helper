<script setup lang="ts">
import { api } from '@/api'
import { parseQuestionsJSON } from '@/api/local/domain'
import AppShell from '@/components/AppShell.vue'
import SelectPopover from '@/components/ui/SelectPopover.vue'
import { DEFAULT_PROMPT } from '@/constants/prompt'
import { customCourses, refreshCourses } from '@/stores/courses'
import { importBankFromShare, previewBankShare } from '@/stores/sync'
import { sessionState, showToast } from '@/stores/session'
import type { ShareBankPreview } from '@/types/sync'
import { Check, Copy, Download, Loader2, Upload, X } from 'lucide-vue-next'
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'

const route = useRoute()
const router = useRouter()
const importTab = ref<'json' | 'share'>('json')
const targetMode = ref<'new' | 'existing'>('new')
const targetCourse = ref('')
const courseName = ref('')
const chapterName = ref('')
const jsonText = ref('')
const submitting = ref(false)
const copied = ref(false)

const shareCodeInput = ref('')
const shareLoading = ref(false)
const shareImporting = ref(false)
const sharePreview = ref<ShareBankPreview | null>(null)
const shareError = ref('')

onMounted(async () => {
  await refreshCourses()
  if (customCourses.value.length) {
    targetCourse.value = customCourses.value[0].key
  }
  const shareQuery = typeof route.query.share === 'string' ? route.query.share : ''
  if (shareQuery) {
    importTab.value = 'share'
    shareCodeInput.value = shareQuery
    void handlePreviewShare()
  }
})

async function handlePreviewShare() {
  const code = shareCodeInput.value.trim().toUpperCase().replace(/[^A-Z0-9]/g, '')
  if (code.length !== 8) {
    shareError.value = '请输入 8 位分享码'
    sharePreview.value = null
    return
  }
  shareLoading.value = true
  shareError.value = ''
  sharePreview.value = null
  try {
    sharePreview.value = await previewBankShare(code)
  } catch (err) {
    shareError.value = err instanceof Error ? err.message : '未找到该分享码'
  } finally {
    shareLoading.value = false
  }
}

async function handleImportShare() {
  if (!sharePreview.value) return
  shareImporting.value = true
  shareError.value = ''
  try {
    const res = await importBankFromShare(sharePreview.value.code)
    showToast(`已导入「${res.course_name}」共 ${res.questions} 题`, 'success')
    void router.push({ name: 'banks' })
  } catch (err) {
    shareError.value = err instanceof Error ? err.message : '导入失败'
  } finally {
    shareImporting.value = false
  }
}

const existingOptions = computed(() =>
  customCourses.value.map((c) => ({
    value: c.key,
    label: c.name,
    meta: `${c.question_count} 题`,
  })),
)

// 实时 JSON 校验预览
const preview = computed(() => {
  const raw = jsonText.value.trim()
  if (!raw) return null
  try {
    const parsed = parseQuestionsJSON(raw)
    let single = 0
    let multi = 0
    let indef = 0
    for (const q of parsed) {
      if (q.question_type === '不定项') indef += 1
      else if (q.question_type === '多选题') multi += 1
      else single += 1
    }
    return { ok: true as const, count: parsed.length, single, multi, indef }
  } catch (err) {
    return { ok: false as const, error: err instanceof Error ? err.message : 'JSON 解析失败' }
  }
})

async function copyPrompt() {
  try {
    await navigator.clipboard.writeText(DEFAULT_PROMPT)
    copied.value = true
    showToast('提示词已复制', 'success')
    setTimeout(() => {
      copied.value = false
    }, 1800)
  } catch {
    showToast('复制失败，请手动选中复制', 'danger')
  }
}

async function handleImport() {
  if (!preview.value?.ok) return
  submitting.value = true
  try {
    await api.importJSON({
      user_id: sessionState.userId,
      target_mode: targetMode.value,
      target_course: targetMode.value === 'existing' ? targetCourse.value : undefined,
      course_name: targetMode.value === 'new' ? courseName.value.trim() || '自定义题库' : undefined,
      chapter_name: chapterName.value.trim() || undefined,
      json_text: jsonText.value,
    })
    await refreshCourses()
    showToast(`已导入 ${preview.value.count} 道题目`, 'success')
    void router.push({ name: 'banks' })
  } catch (err) {
    showToast(err instanceof Error ? err.message : '导入失败', 'danger')
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <AppShell>
    <template #header-left>
      <h1 class="text-sm fw-emphasis m-0 truncate" style="color: var(--text-primary);">导入题库</h1>
    </template>

    <div class="w-full max-w-[760px] mx-auto px-4 sm:px-7 py-6 flex flex-col gap-5">
      <!-- 导入方式切换 -->
      <div class="inline-flex p-0.5 rounded-lg self-start" style="background: var(--bg-hover);">
        <button
          type="button"
          class="px-3.5 py-1.5 rounded-md text-xs focus-ring"
          :style="
            importTab === 'json'
              ? 'background: var(--bg-card); color: var(--text-primary); box-shadow: 0 1px 2px rgba(0,0,0,0.05); font-weight: 550;'
              : 'color: var(--text-muted);'
          "
          @click="importTab = 'json'"
        >
          JSON 导入
        </button>
        <button
          type="button"
          class="px-3.5 py-1.5 rounded-md text-xs focus-ring"
          :style="
            importTab === 'share'
              ? 'background: var(--bg-card); color: var(--text-primary); box-shadow: 0 1px 2px rgba(0,0,0,0.05); font-weight: 550;'
              : 'color: var(--text-muted);'
          "
          @click="importTab = 'share'"
        >
          分享码导入
        </button>
      </div>

      <!-- 分享码导入 -->
      <section v-if="importTab === 'share'" class="surface-card p-5 flex flex-col gap-4">
        <div class="flex flex-col gap-1.5">
          <label class="text-xs font-medium" style="color: var(--text-secondary);">8 位题库分享码</label>
          <div class="flex flex-col sm:flex-row gap-2">
            <input
              v-model="shareCodeInput"
              type="text"
              placeholder="例如：M8K2-P9Q4"
              class="flex-1 px-3 py-2 rounded-[9px] text-sm font-mono uppercase tracking-wider outline-none focus-ring"
              style="background: var(--bg-canvas); border: 1px solid var(--border-subtle); color: var(--text-primary);"
              @keyup.enter="handlePreviewShare"
            />
            <button
              type="button"
              class="btn-secondary px-4 py-2 text-sm focus-ring shrink-0"
              :disabled="shareLoading"
              @click="handlePreviewShare"
            >
              <Loader2 v-if="shareLoading" :size="14" class="animate-spin" />
              <span>{{ shareLoading ? '查询中…' : '预览题库' }}</span>
            </button>
          </div>
        </div>

        <div
          v-if="sharePreview"
          class="p-4 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          style="background: var(--bg-canvas); border: 1px solid var(--border-subtle);"
        >
          <div class="min-w-0">
            <div class="text-sm fw-emphasis truncate" style="color: var(--text-primary);">
              {{ sharePreview.meta.course_name }}
            </div>
            <div class="text-xs mt-0.5 tnum" style="color: var(--text-muted);">
              {{ sharePreview.meta.question_count }} 题 · {{ sharePreview.meta.chapter_count }} 章
            </div>
          </div>
          <button
            type="button"
            class="btn-primary px-4 py-2 text-sm focus-ring shrink-0"
            :disabled="shareImporting"
            @click="handleImportShare"
          >
            <Loader2 v-if="shareImporting" :size="14" class="animate-spin" />
            <Download v-else :size="14" />
            <span>{{ shareImporting ? '导入中…' : '一键导入' }}</span>
          </button>
        </div>

        <div
          v-if="shareError"
          class="px-3 py-2 rounded-lg text-xs flex items-center gap-2"
          style="background: var(--status-danger-bg); border: 1px solid var(--status-danger-border); color: var(--status-danger-fg);"
        >
          <X :size="14" class="shrink-0" />
          <span>{{ shareError }}</span>
        </div>
      </section>

      <template v-else>
      <section class="surface-card p-5 flex flex-col gap-3">
        <div class="flex items-center justify-between gap-2">
          <h2 class="text-sm fw-emphasis m-0" style="color: var(--text-primary);">标准生成提示词</h2>
          <button type="button" class="btn-secondary px-3 py-1.5 text-xs focus-ring" @click="copyPrompt">
            <Check v-if="copied" :size="13" />
            <Copy v-else :size="13" />
            <span>{{ copied ? '已复制' : '复制提示词' }}</span>
          </button>
        </div>
        <pre
          class="m-0 p-3 rounded-lg text-xs leading-relaxed overflow-x-auto max-h-40 overflow-y-auto"
          style="background: var(--bg-canvas); border: 1px solid var(--border-subtle); color: var(--text-secondary);"
        >{{ DEFAULT_PROMPT }}</pre>
      </section>

      <section class="surface-card p-5 flex flex-col gap-4">
        <div class="inline-flex p-0.5 rounded-lg self-start" style="background: var(--bg-hover);">
          <button
            type="button"
            class="px-3 py-1 rounded-md text-xs focus-ring"
            :style="
              targetMode === 'new'
                ? 'background: var(--bg-card); color: var(--text-primary); box-shadow: 0 1px 2px rgba(0,0,0,0.05); font-weight: 550;'
                : 'color: var(--text-muted);'
            "
            @click="targetMode = 'new'"
          >
            新建自定义题库
          </button>
          <button
            type="button"
            class="px-3 py-1 rounded-md text-xs focus-ring"
            :disabled="!customCourses.length"
            :style="
              targetMode === 'existing'
                ? 'background: var(--bg-card); color: var(--text-primary); box-shadow: 0 1px 2px rgba(0,0,0,0.05); font-weight: 550;'
                : 'color: var(--text-muted);'
            "
            @click="targetMode = 'existing'"
          >
            追加到已有题库
          </button>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label v-if="targetMode === 'new'" class="flex flex-col gap-1.5">
            <span class="text-xs font-medium" style="color: var(--text-secondary);">题库名称</span>
            <input
              v-model="courseName"
              type="text"
              placeholder="例如：马原期末复习"
              class="px-3 py-2 rounded-[9px] text-sm outline-none focus-ring"
              style="background: var(--bg-canvas); border: 1px solid var(--border-subtle); color: var(--text-primary);"
            />
          </label>
          <div v-else class="flex flex-col gap-1.5">
            <span class="text-xs font-medium" style="color: var(--text-secondary);">目标自定义题库</span>
            <SelectPopover v-model="targetCourse" :options="existingOptions" placeholder="选择题库" />
          </div>

          <label class="flex flex-col gap-1.5">
            <span class="text-xs font-medium" style="color: var(--text-secondary);">章节名称（可选）</span>
            <input
              v-model="chapterName"
              type="text"
              placeholder="留空自动命名"
              class="px-3 py-2 rounded-[9px] text-sm outline-none focus-ring"
              style="background: var(--bg-canvas); border: 1px solid var(--border-subtle); color: var(--text-primary);"
            />
          </label>
        </div>

        <label class="flex flex-col gap-1.5">
          <span class="text-xs font-medium" style="color: var(--text-secondary);">题目 JSON 内容</span>
          <textarea
            v-model="jsonText"
            rows="9"
            placeholder='粘贴 JSON 数组，支持 "单选题"、"多选题" 与 "不定项"'
            class="w-full px-3 py-2.5 rounded-[10px] text-xs leading-relaxed outline-none focus-ring font-mono resize-y"
            style="background: var(--bg-canvas); border: 1px solid var(--border-subtle); color: var(--text-primary);"
          />
        </label>

        <div
          v-if="preview"
          class="px-3 py-2 rounded-lg text-xs flex items-center gap-2 tnum"
          :style="
            preview.ok
              ? 'background: var(--status-success-bg); border: 1px solid var(--status-success-border); color: var(--status-success-fg);'
              : 'background: var(--status-danger-bg); border: 1px solid var(--status-danger-border); color: var(--status-danger-fg);'
          "
        >
          <Check v-if="preview.ok" :size="14" class="shrink-0" />
          <X v-else :size="14" class="shrink-0" />
          <span v-if="preview.ok">
            校验通过：共 {{ preview.count }} 题（单选 {{ preview.single }} / 多选 {{ preview.multi }} / 不定项 {{ preview.indef }}）
          </span>
          <span v-else>{{ preview.error }}</span>
        </div>

        <div class="flex justify-end">
          <button
            type="button"
            class="btn-primary px-4 py-2 text-sm focus-ring"
            :disabled="!preview?.ok || submitting"
            @click="handleImport"
          >
            <Upload :size="14" />
            <span>{{ submitting ? '导入中…' : '导入题库' }}</span>
          </button>
        </div>
      </section>
      </template>
    </div>
  </AppShell>
</template>
