<script setup>
import { computed, defineAsyncComponent, onMounted } from 'vue'
import {
  NAlert,
  NButton,
  NEllipsis,
  NFlex,
  NIcon,
  NLayout,
  NLayoutContent,
  NLayoutHeader,
  NSpin,
  NTag,
  NText,
  NTooltip,
  useDialog,
} from 'naive-ui'
import { Cat, Github, Moon, Sun } from 'lucide-vue-next'
import { IS_STATIC_MODE } from '../api'
import {
  initRouterSync,
  resetForHome,
  setError,
  setView,
  state,
  toggleDarkMode,
} from '../stores/app'
import { layoutBackgroundStyle } from '../background'
import { useViewport } from '../composables/useViewport'
import LoginView from '../views/LoginView.vue'
import HomeView from '../views/HomeView.vue'
import SetupView from '../views/SetupView.vue'
import QuizView from '../views/QuizView.vue'

const ResultView = defineAsyncComponent(() => import('../views/ResultView.vue'))
const ImportView = defineAsyncComponent(() => import('../views/ImportView.vue'))
const BanksView = defineAsyncComponent(() => import('../views/BanksView.vue'))
const BankEditorView = defineAsyncComponent(() => import('../views/BankEditorView.vue'))
const NetworkView = defineAsyncComponent(() => import('../views/NetworkView.vue'))
const GuideView = defineAsyncComponent(() => import('../views/GuideView.vue'))
const ShortcutsView = defineAsyncComponent(() => import('../views/ShortcutsView.vue'))
const SettingsView = defineAsyncComponent(() => import('../views/SettingsView.vue'))

const PROJECT_URL = 'https://github.com/ShaddockNH3/Meow-Politics-Helper'
const dialog = useDialog()
const { isMobile } = useViewport()

const views = {
  home: HomeView,
  setup: SetupView,
  quiz: QuizView,
  result: ResultView,
  import: ImportView,
  banks: BanksView,
  bankEditor: BankEditorView,
  network: NetworkView,
  guide: GuideView,
  shortcuts: ShortcutsView,
  settings: SettingsView,
}

const currentView = computed(() => (state.userId ? views[state.view] || HomeView : LoginView))
const isNarrowPage = computed(() =>
  ['setup', 'import', 'banks', 'network', 'guide', 'shortcuts', 'settings', 'result'].includes(
    state.view,
  ),
)
const contentMaxWidth = computed(() => (isNarrowPage.value ? '800px' : '1120px'))

function handleBrandClick() {
  if (!state.userId || state.view === 'home') return
  if (state.view === 'quiz') {
    dialog.warning({
      title: '返回主菜单',
      content: '当前进度已自动保留在本地，确定返回主菜单吗？',
      positiveText: '返回',
      negativeText: '继续做题',
      onPositiveClick: () => resetForHome(),
    })
    return
  }
  setView('home', { push: false })
}

onMounted(() => {
  initRouterSync()
})
</script>

<template>
  <n-layout :style="layoutBackgroundStyle(state.darkMode)">
    <n-layout-header
      bordered
      style="position: sticky; top: 0; z-index: 30; backdrop-filter: blur(10px)"
    >
      <n-flex
        align="center"
        justify="space-between"
        :wrap="false"
        :style="{
          boxSizing: 'border-box',
          maxWidth: '1120px',
          margin: '0 auto',
          padding: isMobile ? '10px 12px' : '12px 20px',
          gap: '8px',
        }"
      >
        <n-flex
          align="center"
          :size="8"
          :wrap="false"
          :style="{ cursor: state.userId ? 'pointer' : 'default', minWidth: 0 }"
          @click="handleBrandClick"
        >
          <n-icon :size="isMobile ? 20 : 22" :color="state.darkMode ? '#F09252' : '#D97736'">
            <Cat :stroke-width="2" />
          </n-icon>
          <n-text
            strong
            :style="{
              fontSize: isMobile ? '14px' : '15px',
              whiteSpace: 'nowrap',
            }"
          >
            喵喵学习小助手
          </n-text>
          <n-tag v-if="!isMobile" size="tiny" round :bordered="false" type="primary">v4.3</n-tag>
        </n-flex>

        <n-flex align="center" :size="4" :wrap="false" style="flex-shrink: 0">
          <n-tooltip trigger="hover">
            <template #trigger>
              <n-button
                quaternary
                circle
                size="small"
                :aria-label="state.darkMode ? '切换浅色模式' : '切换深色模式'"
                @click="toggleDarkMode"
              >
                <template #icon>
                  <n-icon :size="17">
                    <Sun v-if="state.darkMode" :stroke-width="1.9" />
                    <Moon v-else :stroke-width="1.9" />
                  </n-icon>
                </template>
              </n-button>
            </template>
            {{ state.darkMode ? '切换浅色模式' : '切换深色模式' }}
          </n-tooltip>

          <n-tooltip trigger="hover">
            <template #trigger>
              <n-button
                quaternary
                circle
                size="small"
                tag="a"
                :href="PROJECT_URL"
                target="_blank"
                rel="noopener"
                aria-label="GitHub"
              >
                <template #icon>
                  <n-icon :size="17">
                    <Github :stroke-width="1.9" />
                  </n-icon>
                </template>
              </n-button>
            </template>
            项目源码（GitHub）
          </n-tooltip>

          <n-button
            v-if="state.userId && !IS_STATIC_MODE"
            secondary
            round
            size="tiny"
            type="primary"
            style="max-width: 120px"
            @click="state.view !== 'quiz' && setView('settings')"
          >
            <n-ellipsis style="max-width: 96px">{{ state.userId }}</n-ellipsis>
          </n-button>
        </n-flex>
      </n-flex>
    </n-layout-header>

    <n-layout-content style="background: transparent">
      <n-spin :show="state.loading" :description="state.loadingText || '处理中…'">
        <div
          :style="{
            boxSizing: 'border-box',
            width: '100%',
            maxWidth: contentMaxWidth,
            margin: '0 auto',
            padding: isMobile ? '14px 12px 56px' : '22px 20px 64px',
          }"
        >
          <n-alert
            v-if="state.error"
            type="error"
            closable
            style="margin-bottom: 14px"
            @close="setError('')"
          >
            {{ state.error }}
          </n-alert>

          <component :is="currentView" />
        </div>
      </n-spin>
    </n-layout-content>
  </n-layout>
</template>
