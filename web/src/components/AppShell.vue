<script setup>
import { computed, defineAsyncComponent, onMounted } from 'vue'
import {
  NAlert,
  NButton,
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
import { Cat, Github, Moon, PawPrint, Sun } from 'lucide-vue-next'
import {
  initRouterSync,
  resetForHome,
  setError,
  setView,
  state,
  toggleDarkMode,
} from '../stores/app'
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
const contentMaxWidth = computed(() => (isNarrowPage.value ? '820px' : '1140px'))

function handleBrandClick() {
  if (!state.userId || state.view === 'home') return
  if (state.view === 'quiz') {
    dialog.warning({
      title: '返回主菜单',
      content: '正在练习中喵～答题模式的进度会自动保存在本地，确定先回到主菜单吗？',
      positiveText: '回主菜单',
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
  <n-layout style="min-height: 100vh">
    <n-layout-header
      bordered
      style="position: sticky; top: 0; z-index: 30; backdrop-filter: blur(10px)"
    >
      <n-flex
        align="center"
        justify="space-between"
        :wrap="false"
        style="max-width: 1140px; margin: 0 auto; padding: 12px 20px"
      >
        <n-flex
          align="center"
          :size="10"
          :wrap="false"
          :style="{ cursor: state.userId ? 'pointer' : 'default' }"
          @click="handleBrandClick"
        >
          <n-icon :size="24" :color="state.darkMode ? '#F09252' : '#D97736'">
            <Cat :stroke-width="2" />
          </n-icon>
          <n-text strong style="font-size: 16px; letter-spacing: 0.3px">喵喵学习小助手</n-text>
          <n-tag size="tiny" round :bordered="false" type="primary">v4.3</n-tag>
        </n-flex>

        <n-flex align="center" :size="6" :wrap="false">
          <n-tooltip trigger="hover">
            <template #trigger>
              <n-button
                quaternary
                circle
                size="small"
                :aria-label="state.darkMode ? '切换暖阳浅色模式' : '切换夜猫深色模式'"
                @click="toggleDarkMode"
              >
                <template #icon>
                  <n-icon :size="18">
                    <Sun v-if="state.darkMode" :stroke-width="1.9" />
                    <Moon v-else :stroke-width="1.9" />
                  </n-icon>
                </template>
              </n-button>
            </template>
            {{ state.darkMode ? '切换暖阳浅色模式' : '切换夜猫护眼深色模式' }}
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
                aria-label="GitHub 仓库"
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

          <n-tooltip v-if="state.userId" trigger="hover">
            <template #trigger>
              <n-button
                secondary
                round
                size="tiny"
                type="primary"
                @click="state.view !== 'quiz' && setView('settings')"
              >
                <template #icon>
                  <n-icon :size="13">
                    <PawPrint :stroke-width="2" />
                  </n-icon>
                </template>
                {{ state.userId }}
              </n-button>
            </template>
            账号与数据管理
          </n-tooltip>
        </n-flex>
      </n-flex>
    </n-layout-header>

    <n-layout-content :native-scrollbar="true" style="background: transparent">
      <n-spin
        :show="state.loading"
        :description="state.loadingText || '猫猫努力加载中…'"
        style="width: 100%"
      >
        <div
          :style="{
            width: '100%',
            maxWidth: contentMaxWidth,
            margin: '0 auto',
            padding: '24px 16px 64px',
          }"
        >
          <n-alert
            v-if="state.error"
            type="error"
            closable
            style="margin-bottom: 16px"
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
