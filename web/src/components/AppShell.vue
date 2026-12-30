<script setup lang="ts">
import { IS_STATIC_MODE } from '@/api'
import { GITHUB_REPO_URL } from '@/constants/links'
import { useViewport } from '@/composables/useViewport'
import { coursesState, totalIncorrectCount } from '@/stores/courses'
import { quizState, startCourseSession } from '@/stores/quiz'
import { openPairDialog, syncState } from '@/stores/sync'
import { logout, popOverlay, pushOverlay, sessionState, showToast } from '@/stores/session'
import {
  AlertCircle,
  ArrowUpRight,
  BookOpen,
  Cat,
  Cloud,
  CloudOff,
  FolderKanban,
  Github,
  Inbox,
  LayoutGrid,
  Loader2,
  LogOut,
  Menu,
  Plus,
  QrCode,
  Search,
  Settings,
  Share2,
  Smartphone,
  Upload,
  X,
} from 'lucide-vue-next'
import { computed, onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

const props = withDefaults(
  defineProps<{
    hasRightPanel?: boolean
  }>(),
  {
    hasRightPanel: false,
  },
)

const route = useRoute()
const router = useRouter()
const { isDesktop } = useViewport()

const leftDrawerOpen = ref(false)
const rightDrawerOpen = ref(false)

let trackedLeft = false
let trackedRight = false

watch(leftDrawerOpen, (open) => {
  if (open && !trackedLeft) {
    trackedLeft = true
    pushOverlay()
  } else if (!open && trackedLeft) {
    trackedLeft = false
    popOverlay()
  }
})

watch(rightDrawerOpen, (open) => {
  if (open && !trackedRight) {
    trackedRight = true
    pushOverlay()
  } else if (!open && trackedRight) {
    trackedRight = false
    popOverlay()
  }
})

watch(isDesktop, (desk) => {
  if (desk) {
    leftDrawerOpen.value = false
    rightDrawerOpen.value = false
  }
})

onUnmounted(() => {
  if (trackedLeft) popOverlay()
  if (trackedRight) popOverlay()
})

const currentView = computed(() => String(route.name || ''))

const syncBadgeText = computed(() => {
  if (syncState.phase === 'syncing') return '同步中'
  if (syncState.phase === 'offline') {
    return syncState.pendingCount > 0 ? `待传 ${syncState.pendingCount}` : '离线'
  }
  if (syncState.phase === 'error') return '受阻'
  return syncState.deviceCount > 0 ? `${syncState.deviceCount} 台` : '已同步'
})

function handleOpenPair() {
  closeDrawers()
  openPairDialog()
}

function closeDrawers() {
  leftDrawerOpen.value = false
  rightDrawerOpen.value = false
}

function go(name: string) {
  closeDrawers()
  void router.push({ name })
}

async function openCourse(courseKey: string) {
  closeDrawers()
  const ok = await startCourseSession(courseKey, { mode: 'quizMode' })
  if (ok) void router.push({ name: 'quiz', params: { course: courseKey } })
}

async function shareLink() {
  const url = window.location.origin + window.location.pathname
  try {
    await navigator.clipboard.writeText(url)
    showToast('访问链接已复制', 'success')
  } catch {
    showToast(`请手动复制：${url}`, 'neutral', 3200)
  }
}

function handleLogout() {
  closeDrawers()
  logout()
  void router.push({ name: 'login' })
}

defineExpose({
  openLeftDrawer: () => {
    leftDrawerOpen.value = true
  },
  openRightDrawer: () => {
    rightDrawerOpen.value = true
  },
  closeDrawers,
})
</script>

<template>
  <div class="h-screen w-full flex overflow-hidden" style="background-color: var(--bg-canvas);">
    <!-- 桌面常驻左侧栏 -->
    <aside
      v-if="isDesktop"
      class="w-[228px] shrink-0 flex flex-col hairline-r"
      style="background-color: var(--bg-sidebar);"
    >
      <div class="flex flex-col h-full justify-between px-2.5 py-3.5">
        <div class="flex flex-col gap-4 min-h-0 overflow-y-auto">
          <div class="flex items-center px-2">
            <button
              type="button"
              class="inline-flex items-center gap-2 min-w-0 focus-ring rounded-lg py-0.5"
              @click="go('overview')"
            >
              <Cat :size="17" style="color: var(--text-primary);" class="shrink-0" />
              <span
                class="text-sm fw-emphasis truncate"
                style="color: var(--text-primary); letter-spacing: -0.01em;"
              >
                喵喵学习小助手
              </span>
            </button>
          </div>

          <button
            type="button"
            class="w-full px-2.5 py-1.5 rounded-lg flex items-center justify-between text-xs focus-ring transition-colors"
            style="background: var(--bg-card); border: 1px solid var(--border-subtle); color: var(--text-muted); box-shadow: 0 1px 2px rgba(0, 0, 0, 0.025);"
            @click="sessionState.commandOpen = true"
          >
            <span class="inline-flex items-center gap-1.5">
              <Search :size="13" />
              <span>搜索</span>
            </span>
            <span class="kbd-cap h-[18px] min-w-0">⌘K</span>
          </button>

          <div class="flex flex-col gap-0.5">
            <button
              type="button"
              class="nav-row focus-ring"
              :data-active="currentView === 'overview'"
              @click="go('overview')"
            >
              <span class="inline-flex items-center gap-2">
                <LayoutGrid :size="14" />
                <span>概览</span>
              </span>
            </button>
            <button
              type="button"
              class="nav-row focus-ring"
              :data-active="currentView === 'errors'"
              @click="go('errors')"
            >
              <span class="inline-flex items-center gap-2">
                <Inbox :size="14" />
                <span>错题本</span>
              </span>
              <span
                class="px-1.5 py-0.5 rounded-full text-xs tnum leading-none"
                style="background: var(--bg-active); color: var(--text-secondary);"
              >
                {{ totalIncorrectCount }}
              </span>
            </button>
          </div>

          <div class="pt-0.5">
            <div class="px-2.5 pb-1.5 text-xs" style="color: var(--text-muted);">题库</div>
            <div class="flex flex-col gap-0.5">
              <button
                v-for="course in coursesState.courses"
                :key="course.key"
                type="button"
                class="nav-row focus-ring"
                :data-active="currentView === 'quiz' && quizState.courseKey === course.key"
                @click="openCourse(course.key)"
              >
                <span class="inline-flex items-center gap-2 min-w-0">
                  <BookOpen :size="14" class="shrink-0 opacity-70" />
                  <span class="truncate">{{ course.name }}</span>
                </span>
                <span class="text-xs tnum shrink-0" style="color: var(--text-muted);">
                  {{ course.question_count }}
                </span>
              </button>
              <button
                type="button"
                class="nav-row mt-1 focus-ring"
                style="color: var(--text-muted);"
                @click="go('import')"
              >
                <span class="inline-flex items-center gap-2">
                  <Plus :size="14" />
                  <span>新建题库</span>
                </span>
              </button>
            </div>
          </div>
        </div>

        <div class="pt-3 flex flex-col gap-0.5 hairline-t">
          <button type="button" class="nav-row focus-ring" @click="handleOpenPair">
            <span class="inline-flex items-center gap-2 min-w-0">
              <QrCode :size="14" class="shrink-0" />
              <span class="truncate">配对设备</span>
            </span>
            <span
              v-if="syncState.enabled"
              class="inline-flex items-center gap-1 text-xs tnum shrink-0"
              :style="syncState.phase === 'error' ? 'color: var(--status-danger-fg);' : 'color: var(--text-muted);'"
            >
              <Loader2 v-if="syncState.phase === 'syncing'" :size="11" class="animate-spin shrink-0" />
              <AlertCircle v-else-if="syncState.phase === 'error'" :size="11" class="shrink-0" />
              <CloudOff v-else-if="syncState.phase === 'offline'" :size="11" class="shrink-0" />
              <Cloud v-else :size="11" class="shrink-0" />
              <span>{{ syncBadgeText }}</span>
            </span>
          </button>
          <button
            type="button"
            class="nav-row focus-ring"
            :data-active="currentView === 'banks' || currentView === 'bankEditor'"
            @click="go('banks')"
          >
            <span class="inline-flex items-center gap-2">
              <FolderKanban :size="14" />
              <span>题库管理</span>
            </span>
          </button>
          <button
            type="button"
            class="nav-row focus-ring"
            :data-active="currentView === 'import'"
            @click="go('import')"
          >
            <span class="inline-flex items-center gap-2">
              <Upload :size="14" />
              <span>导入题库</span>
            </span>
          </button>
          <button
            type="button"
            class="nav-row focus-ring"
            :data-active="currentView === 'settings'"
            @click="go('settings')"
          >
            <span class="inline-flex items-center gap-2">
              <Settings :size="14" />
              <span>设置</span>
            </span>
          </button>

          <div class="mt-1 pt-1.5 flex flex-col gap-0.5 hairline-t">
            <button v-if="IS_STATIC_MODE" type="button" class="nav-row focus-ring" @click="shareLink">
              <span class="inline-flex items-center gap-2">
                <Share2 :size="14" />
                <span>分享链接</span>
              </span>
            </button>
            <button v-if="!IS_STATIC_MODE" type="button" class="nav-row focus-ring" @click="go('settings')">
              <span class="inline-flex items-center gap-2">
                <Smartphone :size="14" />
                <span>手机访问</span>
              </span>
            </button>
            <a
              :href="GITHUB_REPO_URL"
              target="_blank"
              rel="noopener noreferrer"
              class="nav-row focus-ring no-underline"
            >
              <span class="inline-flex items-center gap-2">
                <Github :size="14" />
                <span>GitHub</span>
              </span>
              <ArrowUpRight :size="12" style="color: var(--text-muted);" />
            </a>
            <button v-if="!IS_STATIC_MODE" type="button" class="nav-row focus-ring" @click="handleLogout">
              <span class="inline-flex items-center gap-2 truncate">
                <LogOut :size="14" class="shrink-0" />
                <span class="truncate">{{ sessionState.userId }}</span>
              </span>
              <span class="text-xs shrink-0" style="color: var(--text-muted);">切换</span>
            </button>
          </div>
        </div>
      </div>
    </aside>

    <!-- 中栏主区域 -->
    <div class="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
      <header
        class="h-12 shrink-0 flex items-center justify-between gap-2 px-3 sm:px-5 hairline-b"
        style="background-color: var(--bg-canvas);"
      >
        <div class="flex items-center gap-2 min-w-0">
          <button
            v-if="!isDesktop"
            type="button"
            class="btn-ghost p-1.5 focus-ring"
            aria-label="打开导航菜单"
            @click="leftDrawerOpen = true"
          >
            <Menu :size="17" />
          </button>
          <slot name="header-left" />
        </div>
        <div class="flex items-center gap-1.5 shrink-0">
          <slot name="header-right" />
        </div>
      </header>

      <main class="flex-1 min-h-0 flex flex-col overflow-y-auto overflow-x-hidden">
        <slot />
      </main>
    </div>

    <!-- 桌面可折叠右侧面板 -->
    <aside
      v-if="props.hasRightPanel && isDesktop && sessionState.rightPanelOpen"
      class="w-[280px] shrink-0 flex flex-col hairline-l h-full overflow-hidden"
      style="background-color: var(--bg-sidebar);"
    >
      <slot name="right-panel" />
    </aside>

    <!-- 平板 / 手机左侧抽屉 -->
    <div
      v-if="!isDesktop && leftDrawerOpen"
      class="fixed inset-0 z-50 flex"
      style="background-color: var(--bg-backdrop);"
      @click.self="leftDrawerOpen = false"
    >
      <aside
        class="w-[260px] max-w-[82vw] h-full flex flex-col hairline-r shadow-xl"
        style="background-color: var(--bg-sidebar);"
      >
        <div class="flex flex-col h-full justify-between px-2.5 py-3.5">
          <div class="flex flex-col gap-4 min-h-0 overflow-y-auto">
            <div class="flex items-center justify-between px-2">
              <button
                type="button"
                class="inline-flex items-center gap-2 min-w-0 focus-ring rounded-lg py-0.5"
                @click="go('overview')"
              >
                <Cat :size="17" style="color: var(--text-primary);" class="shrink-0" />
                <span class="text-sm fw-emphasis truncate" style="color: var(--text-primary);">
                  喵喵学习小助手
                </span>
              </button>
              <button
                type="button"
                class="btn-ghost p-1.5 focus-ring"
                aria-label="关闭菜单"
                @click="leftDrawerOpen = false"
              >
                <X :size="15" />
              </button>
            </div>

            <div class="flex flex-col gap-0.5">
              <button
                type="button"
                class="nav-row focus-ring"
                :data-active="currentView === 'overview'"
                @click="go('overview')"
              >
                <span class="inline-flex items-center gap-2">
                  <LayoutGrid :size="14" />
                  <span>概览</span>
                </span>
              </button>
              <button
                type="button"
                class="nav-row focus-ring"
                :data-active="currentView === 'errors'"
                @click="go('errors')"
              >
                <span class="inline-flex items-center gap-2">
                  <Inbox :size="14" />
                  <span>错题本</span>
                </span>
                <span
                  class="px-1.5 py-0.5 rounded-full text-xs tnum leading-none"
                  style="background: var(--bg-active); color: var(--text-secondary);"
                >
                  {{ totalIncorrectCount }}
                </span>
              </button>
            </div>

            <div class="pt-0.5">
              <div class="px-2.5 pb-1.5 text-xs" style="color: var(--text-muted);">题库</div>
              <div class="flex flex-col gap-0.5">
                <button
                  v-for="course in coursesState.courses"
                  :key="course.key"
                  type="button"
                  class="nav-row focus-ring"
                  :data-active="currentView === 'quiz' && quizState.courseKey === course.key"
                  @click="openCourse(course.key)"
                >
                  <span class="inline-flex items-center gap-2 min-w-0">
                    <BookOpen :size="14" class="shrink-0 opacity-70" />
                    <span class="truncate">{{ course.name }}</span>
                  </span>
                  <span class="text-xs tnum shrink-0" style="color: var(--text-muted);">
                    {{ course.question_count }}
                  </span>
                </button>
              </div>
            </div>
          </div>

          <div class="pt-3 flex flex-col gap-0.5 hairline-t">
            <button type="button" class="nav-row focus-ring" @click="handleOpenPair">
              <span class="inline-flex items-center gap-2 min-w-0">
                <QrCode :size="14" class="shrink-0" />
                <span class="truncate">配对设备</span>
              </span>
              <span
                v-if="syncState.enabled"
                class="inline-flex items-center gap-1 text-xs tnum shrink-0"
                :style="syncState.phase === 'error' ? 'color: var(--status-danger-fg);' : 'color: var(--text-muted);'"
              >
                <Loader2 v-if="syncState.phase === 'syncing'" :size="11" class="animate-spin shrink-0" />
                <AlertCircle v-else-if="syncState.phase === 'error'" :size="11" class="shrink-0" />
                <CloudOff v-else-if="syncState.phase === 'offline'" :size="11" class="shrink-0" />
                <Cloud v-else :size="11" class="shrink-0" />
                <span>{{ syncBadgeText }}</span>
              </span>
            </button>
            <button type="button" class="nav-row focus-ring" @click="go('banks')">
              <span class="inline-flex items-center gap-2">
                <FolderKanban :size="14" />
                <span>题库管理</span>
              </span>
            </button>
            <button type="button" class="nav-row focus-ring" @click="go('import')">
              <span class="inline-flex items-center gap-2">
                <Upload :size="14" />
                <span>导入题库</span>
              </span>
            </button>
            <button type="button" class="nav-row focus-ring" @click="go('settings')">
              <span class="inline-flex items-center gap-2">
                <Settings :size="14" />
                <span>设置</span>
              </span>
            </button>

            <div class="mt-1 pt-1.5 flex flex-col gap-0.5 hairline-t">
              <button v-if="IS_STATIC_MODE" type="button" class="nav-row focus-ring" @click="shareLink">
                <span class="inline-flex items-center gap-2">
                  <Share2 :size="14" />
                  <span>分享链接</span>
                </span>
              </button>
              <button v-if="!IS_STATIC_MODE" type="button" class="nav-row focus-ring" @click="go('settings')">
                <span class="inline-flex items-center gap-2">
                  <Smartphone :size="14" />
                  <span>手机访问</span>
                </span>
              </button>
              <a
                :href="GITHUB_REPO_URL"
                target="_blank"
                rel="noopener noreferrer"
                class="nav-row focus-ring no-underline"
              >
                <span class="inline-flex items-center gap-2">
                  <Github :size="14" />
                  <span>GitHub</span>
                </span>
                <ArrowUpRight :size="12" style="color: var(--text-muted);" />
              </a>
              <button v-if="!IS_STATIC_MODE" type="button" class="nav-row focus-ring" @click="handleLogout">
                <span class="inline-flex items-center gap-2 truncate">
                  <LogOut :size="14" class="shrink-0" />
                  <span class="truncate">切换账号（{{ sessionState.userId }}）</span>
                </span>
              </button>
            </div>
          </div>
        </div>
      </aside>
    </div>

    <!-- 平板 / 手机右侧答题卡抽屉（手机底部上拉 / 平板右侧滑出） -->
    <div
      v-if="props.hasRightPanel && !isDesktop && rightDrawerOpen"
      class="fixed inset-0 z-50 flex sm:justify-end items-end sm:items-stretch"
      style="background-color: var(--bg-backdrop);"
      @click.self="rightDrawerOpen = false"
    >
      <aside
        class="w-full sm:w-[300px] max-h-[82vh] sm:max-h-none sm:h-full flex flex-col rounded-t-2xl sm:rounded-none shadow-xl overflow-hidden"
        style="background-color: var(--bg-sidebar);"
      >
        <div class="px-4 py-3 flex items-center justify-between hairline-b shrink-0">
          <span class="text-sm fw-emphasis" style="color: var(--text-primary);">进度与答题卡</span>
          <button
            type="button"
            class="btn-ghost p-1 focus-ring"
            aria-label="关闭面板"
            @click="rightDrawerOpen = false"
          >
            <X :size="15" />
          </button>
        </div>
        <div class="flex-1 min-h-0 overflow-y-auto">
          <slot name="right-panel" />
        </div>
      </aside>
    </div>
  </div>
</template>
