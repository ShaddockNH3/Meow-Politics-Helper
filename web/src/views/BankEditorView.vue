<script setup lang="ts">
import { api } from '@/api'
import AppShell from '@/components/AppShell.vue'
import ConfirmDialog from '@/components/ui/ConfirmDialog.vue'
import SelectPopover from '@/components/ui/SelectPopover.vue'
import { refreshCourses } from '@/stores/courses'
import { sessionState, showToast } from '@/stores/session'
import type { Question } from '@/types/quiz'
import { ArrowLeft, Plus, Save, Trash2 } from 'lucide-vue-next'
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { onBeforeRouteLeave, useRoute, useRouter } from 'vue-router'

interface EditableQuestion extends Question {
  _uid: string
}

interface EditableChapter {
  _uid: string
  key: string
  name: string
  questions: EditableQuestion[]
}

const route = useRoute()
const router = useRouter()
const courseKey = computed(() => String(route.params.course || ''))

let uidSeq = 0
const nextUid = (prefix: string) => `${prefix}-${++uidSeq}`

const loading = ref(false)
const saving = ref(false)
const courseName = ref('')
const chapters = ref<EditableChapter[]>([])
const activeChapterUid = ref('')
const snapshot = ref('')

const leaveDialogOpen = ref(false)
let pendingResolve: ((allow: boolean) => void) | null = null

const TYPE_OPTIONS = [
  { value: '单选题', label: '单选题' },
  { value: '多选题', label: '多选题' },
  { value: '不定项', label: '不定项' },
]

function serializeState() {
  return JSON.stringify({
    name: courseName.value,
    chapters: chapters.value.map((ch) => ({
      name: ch.name,
      questions: ch.questions.map((q) => ({
        question_number: q.question_number,
        question_type: q.question_type,
        question_text: q.question_text,
        options: q.options,
        correct_answer: q.correct_answer,
      })),
    })),
  })
}

const isDirty = computed(() => snapshot.value !== '' && serializeState() !== snapshot.value)
const activeChapter = computed(
  () => chapters.value.find((ch) => ch._uid === activeChapterUid.value) || chapters.value[0] || null,
)

async function loadDetail() {
  loading.value = true
  try {
    const detail = await api.courseDetail(sessionState.userId, courseKey.value)
    courseName.value = detail.meta?.course_name || '自定义题库'
    const keys = Object.keys(detail.chapters || {}).sort((a, b) => Number(a) - Number(b))
    chapters.value = keys.map((k, idx) => ({
      _uid: nextUid('ch'),
      key: k,
      name: detail.meta?.chapter_names?.[k] || `第 ${idx + 1} 章`,
      questions: (detail.chapters[k] || []).map((q) => ({
        ...q,
        options: { ...q.options },
        _uid: nextUid('q'),
      })),
    }))
    activeChapterUid.value = chapters.value[0]?._uid || ''
    snapshot.value = serializeState()
  } catch (err) {
    showToast(err instanceof Error ? err.message : '加载题库详情失败', 'danger')
    void router.replace({ name: 'banks' })
  } finally {
    loading.value = false
  }
}

function addChapter() {
  const idx = chapters.value.length
  const ch: EditableChapter = {
    _uid: nextUid('ch'),
    key: String(idx),
    name: `第 ${idx + 1} 章`,
    questions: [
      {
        _uid: nextUid('q'),
        question_number: 'NEW-001',
        question_type: '单选题',
        question_text: '',
        options: { A: '', B: '', C: '', D: '' },
        correct_answer: 'A',
      },
    ],
  }
  chapters.value.push(ch)
  activeChapterUid.value = ch._uid
}

function removeChapter(uid: string) {
  if (chapters.value.length <= 1) {
    showToast('至少保留一个章节', 'neutral')
    return
  }
  chapters.value = chapters.value.filter((ch) => ch._uid !== uid)
  if (activeChapterUid.value === uid) {
    activeChapterUid.value = chapters.value[0]?._uid || ''
  }
}

function addQuestion() {
  const ch = activeChapter.value
  if (!ch) return
  ch.questions.push({
    _uid: nextUid('q'),
    question_number: `NEW-${String(ch.questions.length + 1).padStart(3, '0')}`,
    question_type: '单选题',
    question_text: '',
    options: { A: '', B: '', C: '', D: '' },
    correct_answer: 'A',
  })
}

function removeQuestion(uid: string) {
  const ch = activeChapter.value
  if (!ch) return
  ch.questions = ch.questions.filter((q) => q._uid !== uid)
}

async function handleSave() {
  saving.value = true
  try {
    const outChapters: Record<string, Question[]> = {}
    const outNames: Record<string, string> = {}
    chapters.value.forEach((ch, idx) => {
      const k = String(idx)
      outNames[k] = ch.name.trim() || `第 ${idx + 1} 章`
      outChapters[k] = ch.questions.map(({ _uid, ...rest }) => rest)
    })
    await api.saveCourse({
      user_id: sessionState.userId,
      course: courseKey.value,
      course_name: courseName.value.trim(),
      chapter_names: outNames,
      chapters: outChapters,
    })
    snapshot.value = serializeState()
    await refreshCourses()
    showToast('题库已保存', 'success')
  } catch (err) {
    showToast(err instanceof Error ? err.message : '保存失败', 'danger')
  } finally {
    saving.value = false
  }
}

// 修复 P1-5：脏状态离开拦截
onBeforeRouteLeave(() => {
  if (!isDirty.value) return true
  leaveDialogOpen.value = true
  return new Promise<boolean>((resolve) => {
    pendingResolve = resolve
  })
})

function resolveLeave(allow: boolean) {
  leaveDialogOpen.value = false
  const fn = pendingResolve
  pendingResolve = null
  fn?.(allow)
}

function onBeforeUnload(e: BeforeUnloadEvent) {
  if (!isDirty.value) return
  e.preventDefault()
  e.returnValue = ''
}

onMounted(() => {
  void loadDetail()
  window.addEventListener('beforeunload', onBeforeUnload)
})

onUnmounted(() => {
  window.removeEventListener('beforeunload', onBeforeUnload)
})
</script>

<template>
  <AppShell>
    <template #header-left>
      <div class="flex items-center gap-2 min-w-0">
        <button
          type="button"
          class="btn-ghost p-1.5 focus-ring"
          aria-label="返回题库管理"
          @click="router.push({ name: 'banks' })"
        >
          <ArrowLeft :size="15" />
        </button>
        <h1 class="text-sm fw-emphasis m-0 truncate" style="color: var(--text-primary);">
          编辑题库
          <span v-if="isDirty" class="text-xs font-normal ml-1" style="color: var(--status-danger-fg);">
            未保存
          </span>
        </h1>
      </div>
    </template>
    <template #header-right>
      <button
        type="button"
        class="btn-primary px-3.5 py-1.5 text-xs focus-ring"
        :disabled="saving || loading"
        @click="handleSave"
      >
        <Save :size="13" />
        <span>{{ saving ? '保存中…' : '保存' }}</span>
      </button>
    </template>

    <div v-if="loading" class="py-12 text-center text-sm" style="color: var(--text-muted);">
      正在加载题库…
    </div>

    <div v-else class="w-full max-w-[820px] mx-auto px-4 sm:px-7 py-6 flex flex-col gap-5">
      <div class="surface-card p-4 flex flex-col gap-3">
        <label class="flex flex-col gap-1.5">
          <span class="text-xs font-medium" style="color: var(--text-secondary);">题库名称</span>
          <input
            v-model="courseName"
            type="text"
            class="px-3 py-2 rounded-[9px] text-sm outline-none focus-ring"
            style="background: var(--bg-canvas); border: 1px solid var(--border-subtle); color: var(--text-primary);"
          />
        </label>

        <div class="flex items-center gap-1.5 flex-wrap pt-1">
          <button
            v-for="ch in chapters"
            :key="ch._uid"
            type="button"
            class="px-3 py-1 rounded-lg text-xs focus-ring"
            :style="
              activeChapter?._uid === ch._uid
                ? 'background: var(--bg-active); color: var(--text-primary); font-weight: 550;'
                : 'color: var(--text-muted);'
            "
            @click="activeChapterUid = ch._uid"
          >
            {{ ch.name }}（{{ ch.questions.length }}）
          </button>
          <button type="button" class="btn-ghost px-2 py-1 text-xs focus-ring" @click="addChapter">
            <Plus :size="12" />
            <span>新增章节</span>
          </button>
        </div>
      </div>

      <div v-if="activeChapter" class="flex flex-col gap-3">
        <div class="flex items-center justify-between gap-2">
          <input
            v-model="activeChapter.name"
            type="text"
            aria-label="章节名称"
            class="px-3 py-1.5 rounded-lg text-sm fw-emphasis outline-none focus-ring max-w-xs flex-1"
            style="background: var(--bg-card); border: 1px solid var(--border-subtle); color: var(--text-primary);"
          />
          <div class="flex items-center gap-1.5 shrink-0">
            <button type="button" class="btn-secondary px-2.5 py-1.5 text-xs focus-ring" @click="addQuestion">
              <Plus :size="12" />
              <span>新增题目</span>
            </button>
            <button
              type="button"
              class="btn-ghost px-2 py-1.5 text-xs focus-ring"
              style="color: var(--status-danger-fg);"
              @click="removeChapter(activeChapter._uid)"
            >
              <Trash2 :size="13" />
            </button>
          </div>
        </div>

        <article
          v-for="(q, idx) in activeChapter.questions"
          :key="q._uid"
          class="surface-card p-4 flex flex-col gap-3"
        >
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex items-center gap-2">
              <span class="text-xs tnum" style="color: var(--text-muted);">#{{ idx + 1 }}</span>
              <input
                v-model="q.question_number"
                type="text"
                placeholder="题号"
                class="w-24 px-2 py-1 rounded-md text-xs outline-none focus-ring tnum"
                style="background: var(--bg-canvas); border: 1px solid var(--border-subtle); color: var(--text-primary);"
              />
              <SelectPopover
                v-model="q.question_type"
                :options="TYPE_OPTIONS"
                width-class="w-28"
              />
            </div>
            <button
              type="button"
              class="btn-ghost p-1.5 focus-ring"
              style="color: var(--status-danger-fg);"
              aria-label="删除题目"
              @click="removeQuestion(q._uid)"
            >
              <Trash2 :size="14" />
            </button>
          </div>

          <textarea
            v-model="q.question_text"
            rows="2"
            placeholder="请输入题干"
            class="w-full px-3 py-2 rounded-lg text-sm outline-none focus-ring resize-y"
            style="background: var(--bg-canvas); border: 1px solid var(--border-subtle); color: var(--text-primary);"
          />

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <label
              v-for="optKey in ['A', 'B', 'C', 'D']"
              :key="optKey"
              class="flex items-center gap-2"
            >
              <span class="kbd-cap shrink-0">{{ optKey }}</span>
              <input
                v-model="q.options[optKey]"
                type="text"
                :placeholder="`选项 ${optKey}`"
                class="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg text-sm outline-none focus-ring"
                style="background: var(--bg-canvas); border: 1px solid var(--border-subtle); color: var(--text-primary);"
              />
            </label>
          </div>

          <label class="flex items-center gap-2">
            <span class="text-xs shrink-0" style="color: var(--text-muted);">正确答案</span>
            <input
              v-model="q.correct_answer"
              type="text"
              placeholder="如 A 或 ABC"
              class="w-28 px-2.5 py-1 rounded-md text-xs outline-none focus-ring uppercase"
              style="background: var(--bg-canvas); border: 1px solid var(--border-subtle); color: var(--text-primary);"
            />
          </label>
        </article>
      </div>
    </div>

    <ConfirmDialog
      v-model:open="leaveDialogOpen"
      title="放弃未保存的更改"
      message="当前题库有未保存的修改，离开页面后这些更改将丢失。"
      confirm-text="放弃离开"
      cancel-text="继续编辑"
      danger
      @confirm="resolveLeave(true)"
      @update:open="(v) => { if (!v && pendingResolve) resolveLeave(false) }"
    />
  </AppShell>
</template>
