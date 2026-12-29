<script setup lang="ts">
import { api } from '@/api'
import AppShell from '@/components/AppShell.vue'
import { coursesState, refreshCourses } from '@/stores/courses'
import { startIncorrectSession } from '@/stores/quiz'
import { sessionState, showToast } from '@/stores/session'
import type { IncorrectListItem } from '@/types/quiz'
import { Check, ChevronDown, ChevronUp, RotateCcw, Search, X } from 'lucide-vue-next'
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'

const router = useRouter()
const items = ref<IncorrectListItem[]>([])
const loading = ref(false)
const query = ref('')
const selectedCourse = ref('all')
const expanded = ref<Record<string, boolean>>({})

const itemKey = (it: IncorrectListItem) => `${it.course}:${it.original_chapter}:${it.question_number}`

async function loadList() {
  loading.value = true
  try {
    const resp = await api.listIncorrect(sessionState.userId)
    items.value = resp.items || []
    if (items.value.length && Object.keys(expanded.value).length === 0) {
      expanded.value[itemKey(items.value[0])] = true
    }
  } catch (err) {
    showToast(err instanceof Error ? err.message : '加载错题本失败', 'danger')
  } finally {
    loading.value = false
  }
}

onMounted(async () => {
  await refreshCourses()
  await loadList()
})

const courseTabs = computed(() => {
  const counts = new Map<string, number>()
  for (const it of items.value) {
    counts.set(it.course, (counts.get(it.course) || 0) + 1)
  }
  return coursesState.courses
    .filter((c) => counts.has(c.key))
    .map((c) => ({ key: c.key, name: c.name, count: counts.get(c.key) || 0 }))
})

const filtered = computed(() => {
  const q = query.value.trim().toLowerCase()
  return items.value.filter((it) => {
    if (selectedCourse.value !== 'all' && it.course !== selectedCourse.value) return false
    if (!q) return true
    return (
      it.question_text.toLowerCase().includes(q) ||
      it.chapter_name.toLowerCase().includes(q) ||
      it.course_name.toLowerCase().includes(q)
    )
  })
})

function toggleExpand(it: IncorrectListItem) {
  const k = itemKey(it)
  expanded.value[k] = !expanded.value[k]
}

async function markMastered(it: IncorrectListItem) {
  try {
    await api.deleteIncorrect({
      user_id: sessionState.userId,
      course: it.course,
      original_chapter: it.original_chapter,
      original_question_number: it.question_number,
    })
    items.value = items.value.filter((x) => itemKey(x) !== itemKey(it))
    await refreshCourses()
    showToast('已移出错题本', 'success')
  } catch (err) {
    showToast(err instanceof Error ? err.message : '移除错题失败', 'danger')
  }
}

async function practiceIncorrect() {
  const targetCourse =
    selectedCourse.value !== 'all' ? selectedCourse.value : courseTabs.value[0]?.key || ''
  if (!targetCourse) return
  const ok = await startIncorrectSession(targetCourse)
  if (ok) void router.push({ name: 'quiz', params: { course: targetCourse } })
}

function sortedOpts(options: Record<string, string>) {
  return Object.entries(options || {}).sort(([a], [b]) => a.localeCompare(b))
}
</script>

<template>
  <AppShell>
    <template #header-left>
      <h1 class="text-sm fw-emphasis m-0 truncate" style="color: var(--text-primary);">错题本</h1>
    </template>
    <template #header-right>
      <button
        type="button"
        class="btn-primary px-3 py-1.5 text-xs focus-ring"
        :disabled="!courseTabs.length"
        @click="practiceIncorrect"
      >
        <RotateCcw :size="13" />
        <span>重练错题</span>
      </button>
    </template>

    <div class="w-full max-w-[780px] mx-auto px-4 sm:px-7 py-6 flex flex-col gap-4">
      <div class="flex flex-col sm:flex-row sm:items-center gap-2.5">
        <div
          class="flex items-center gap-2 px-3 py-2 rounded-[9px] flex-1"
          style="background: var(--bg-card); border: 1px solid var(--border-subtle);"
        >
          <Search :size="14" style="color: var(--text-muted);" class="shrink-0" />
          <input
            v-model="query"
            type="text"
            placeholder="搜索错题题干、章节或课程…"
            class="flex-1 bg-transparent border-none outline-none text-sm min-w-0"
            style="color: var(--text-primary);"
          />
        </div>
      </div>

      <div v-if="courseTabs.length" class="flex items-center gap-1.5 flex-wrap">
        <button
          type="button"
          class="px-2.5 py-1 rounded-lg text-xs focus-ring tnum"
          :style="
            selectedCourse === 'all'
              ? 'background: var(--bg-active); color: var(--text-primary); font-weight: 550;'
              : 'color: var(--text-muted);'
          "
          @click="selectedCourse = 'all'"
        >
          全部 {{ items.length }}
        </button>
        <button
          v-for="tab in courseTabs"
          :key="tab.key"
          type="button"
          class="px-2.5 py-1 rounded-lg text-xs focus-ring tnum"
          :style="
            selectedCourse === tab.key
              ? 'background: var(--bg-active); color: var(--text-primary); font-weight: 550;'
              : 'color: var(--text-muted);'
          "
          @click="selectedCourse = tab.key"
        >
          {{ tab.name }} {{ tab.count }}
        </button>
      </div>

      <div v-if="loading" class="py-12 text-center text-sm" style="color: var(--text-muted);">
        正在加载错题…
      </div>

      <div
        v-else-if="!filtered.length"
        class="surface-card py-14 px-6 text-center text-sm"
        style="color: var(--text-muted);"
      >
        {{ items.length ? '没有匹配的错题' : '当前暂无错题记录' }}
      </div>

      <div v-else class="flex flex-col gap-2.5">
        <article
          v-for="it in filtered"
          :key="itemKey(it)"
          class="surface-card overflow-hidden"
        >
          <div class="px-4 py-3.5 flex items-start justify-between gap-3">
            <button
              type="button"
              class="flex-1 min-w-0 text-left focus-ring rounded-lg"
              @click="toggleExpand(it)"
            >
              <div class="flex items-center flex-wrap gap-2 text-xs mb-1.5" style="color: var(--text-muted);">
                <span>{{ it.course_name }}</span>
                <span>·</span>
                <span>{{ it.chapter_name }}</span>
                <span
                  class="px-1.5 py-0.5 rounded"
                  style="background: var(--bg-control); color: var(--text-secondary);"
                >
                  {{ it.question_type }}
                </span>
              </div>
              <div class="text-sm font-medium leading-relaxed" style="color: var(--text-primary);">
                {{ it.question_text }}
              </div>
            </button>

            <div class="flex items-center gap-1 shrink-0 pt-0.5">
              <button
                type="button"
                class="btn-secondary px-2.5 py-1 text-xs focus-ring"
                @click="markMastered(it)"
              >
                <Check :size="12" />
                <span>已掌握</span>
              </button>
              <button
                type="button"
                class="btn-ghost p-1.5 focus-ring"
                :aria-label="expanded[itemKey(it)] ? '收起' : '展开'"
                @click="toggleExpand(it)"
              >
                <ChevronUp v-if="expanded[itemKey(it)]" :size="15" />
                <ChevronDown v-else :size="15" />
              </button>
            </div>
          </div>

          <div v-if="expanded[itemKey(it)]" class="px-4 pb-4 pt-3 hairline-t flex flex-col gap-2">
            <div
              v-for="[k, text] in sortedOpts(it.options)"
              :key="k"
              class="px-3 py-2 rounded-lg text-sm flex items-start justify-between gap-2"
              :style="
                it.correct_answer.includes(k)
                  ? 'background: var(--status-success-bg); border: 1px solid var(--status-success-border); color: var(--status-success-fg);'
                  : (it.user_answer || '').includes(k)
                    ? 'background: var(--status-danger-bg); border: 1px solid var(--status-danger-border); color: var(--status-danger-fg);'
                    : 'background: var(--bg-canvas); border: 1px solid var(--border-subtle); color: var(--text-primary);'
              "
            >
              <span class="flex items-start gap-2.5 min-w-0">
                <span class="kbd-cap shrink-0">{{ k }}</span>
                <span style="color: var(--text-primary);">{{ text }}</span>
              </span>
              <Check v-if="it.correct_answer.includes(k)" :size="14" class="shrink-0 mt-0.5" />
              <X v-else-if="(it.user_answer || '').includes(k)" :size="14" class="shrink-0 mt-0.5" />
            </div>

            <div class="pt-1 text-xs flex flex-wrap gap-x-4 gap-y-1">
              <span style="color: var(--status-success-fg);">正确答案：{{ it.correct_answer }}</span>
              <span v-if="it.user_answer" style="color: var(--status-danger-fg);">
                上次选择：{{ it.user_answer }}
              </span>
            </div>
          </div>
        </article>
      </div>
    </div>
  </AppShell>
</template>
