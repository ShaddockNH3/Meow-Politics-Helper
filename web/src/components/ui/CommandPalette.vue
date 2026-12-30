<script setup lang="ts">
import { coursesState } from '@/stores/courses'
import { startCourseSession } from '@/stores/quiz'
import { sessionState, showToast, updatePreferences } from '@/stores/session'
import { openPairDialog } from '@/stores/sync'
import { BookOpen, Inbox, LayoutGrid, PanelRight, QrCode, Search, Settings, SlidersHorizontal, Upload } from 'lucide-vue-next'
import { DialogContent, DialogDescription, DialogOverlay, DialogPortal, DialogRoot, DialogTitle } from 'reka-ui'
import { computed, nextTick, ref, watch } from 'vue'
import { useRouter } from 'vue-router'

const router = useRouter()
const query = ref('')
const inputRef = ref<HTMLInputElement | null>(null)

interface CmdItem {
  id: string
  label: string
  meta: string
  icon: any
  run: () => void
}

watch(
  () => sessionState.commandOpen,
  async (open) => {
    if (open) {
      query.value = ''
      await nextTick()
      inputRef.value?.focus()
    }
  },
)

const items = computed<CmdItem[]>(() => {
  const list: CmdItem[] = [
    ...coursesState.courses.map((c) => ({
      id: `course-${c.key}`,
      label: `切换题库：${c.name}`,
      meta: `${c.question_count} 题`,
      icon: BookOpen,
      run: async () => {
        sessionState.commandOpen = false
        const ok = await startCourseSession(c.key, { mode: 'quizMode' })
        if (ok) void router.push({ name: 'quiz', params: { course: c.key } })
      },
    })),
    {
      id: 'nav-overview',
      label: '打开概览',
      meta: '导航',
      icon: LayoutGrid,
      run: () => {
        sessionState.commandOpen = false
        void router.push({ name: 'overview' })
      },
    },
    {
      id: 'nav-errors',
      label: '打开错题本',
      meta: '导航',
      icon: Inbox,
      run: () => {
        sessionState.commandOpen = false
        void router.push({ name: 'errors' })
      },
    },
    {
      id: 'nav-import',
      label: '导入 JSON 题库',
      meta: '题库',
      icon: Upload,
      run: () => {
        sessionState.commandOpen = false
        void router.push({ name: 'import' })
      },
    },
    {
      id: 'sync-pair',
      label: '配对设备',
      meta: '同步',
      icon: QrCode,
      run: () => {
        sessionState.commandOpen = false
        openPairDialog()
      },
    },
    {
      id: 'nav-settings',
      label: '打开设置与快捷键',
      meta: '设置',
      icon: Settings,
      run: () => {
        sessionState.commandOpen = false
        void router.push({ name: 'settings' })
      },
    },
    {
      id: 'toggle-right',
      label: `${sessionState.rightPanelOpen ? '折叠' : '展开'}右侧答题卡面板`,
      meta: '⌘B',
      icon: PanelRight,
      run: () => {
        sessionState.rightPanelOpen = !sessionState.rightPanelOpen
        sessionState.commandOpen = false
      },
    },
    {
      id: 'toggle-instant',
      label: `${sessionState.preferences.instantSingle ? '关闭' : '开启'}单选即选即判`,
      meta: '偏好',
      icon: SlidersHorizontal,
      run: () => {
        const next = !sessionState.preferences.instantSingle
        updatePreferences({ instantSingle: next })
        sessionState.commandOpen = false
        showToast(next ? '已开启单选即选即判' : '已关闭单选即选即判')
      },
    },
  ]

  const q = query.value.trim().toLowerCase()
  if (!q) return list
  return list.filter(
    (item) => item.label.toLowerCase().includes(q) || item.meta.toLowerCase().includes(q),
  )
})
</script>

<template>
  <DialogRoot v-model:open="sessionState.commandOpen">
    <DialogPortal>
      <DialogOverlay
        class="fixed inset-0 z-50 backdrop-blur-[2px]"
        style="background-color: var(--bg-backdrop);"
      />
      <div class="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] px-4 pointer-events-none">
        <DialogContent
          class="surface-popover pointer-events-auto w-full max-w-lg overflow-hidden focus:outline-none"
        >
          <DialogTitle class="sr-only">全局命令搜索</DialogTitle>
          <DialogDescription class="sr-only">搜索题库、页面与常用偏好开关</DialogDescription>
          <div class="flex items-center gap-2.5 px-4 py-3 hairline-b">
            <Search :size="15" style="color: var(--text-muted);" />
            <input
              ref="inputRef"
              v-model="query"
              type="text"
              placeholder="搜索题库、页面或偏好…"
              class="flex-1 bg-transparent border-none outline-none text-sm"
              style="color: var(--text-primary);"
            />
            <span class="kbd-cap">Esc</span>
          </div>
          <div class="max-h-80 overflow-y-auto p-1.5 flex flex-col gap-0.5">
            <button
              v-for="item in items"
              :key="item.id"
              type="button"
              class="nav-row py-2 focus-ring"
              @click="item.run()"
            >
              <span class="inline-flex items-center gap-2.5 min-w-0">
                <component :is="item.icon" :size="14" class="shrink-0 opacity-70" />
                <span class="truncate">{{ item.label }}</span>
              </span>
              <span class="text-xs tnum shrink-0" style="color: var(--text-muted);">
                {{ item.meta }}
              </span>
            </button>
            <p
              v-if="!items.length"
              class="text-xs text-center py-6 m-0"
              style="color: var(--text-muted);"
            >
              没有匹配的命令
            </p>
          </div>
        </DialogContent>
      </div>
    </DialogPortal>
  </DialogRoot>
</template>
