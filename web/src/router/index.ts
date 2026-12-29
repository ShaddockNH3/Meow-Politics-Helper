import { IS_STATIC_MODE } from '@/api'
import { quizState, resumeSavedSession } from '@/stores/quiz'
import { isAuthenticated } from '@/stores/session'
import { createRouter, createWebHashHistory } from 'vue-router'

const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    {
      path: '/login',
      name: 'login',
      component: () => import('@/views/LoginView.vue'),
      meta: { public: true },
    },
    {
      path: '/',
      name: 'overview',
      component: () => import('@/views/OverviewView.vue'),
    },
    {
      path: '/quiz/:course?',
      name: 'quiz',
      component: () => import('@/views/QuizView.vue'),
    },
    {
      path: '/errors',
      name: 'errors',
      component: () => import('@/views/ErrorsView.vue'),
    },
    {
      path: '/result',
      name: 'result',
      component: () => import('@/views/ResultView.vue'),
    },
    {
      path: '/banks',
      name: 'banks',
      component: () => import('@/views/BanksView.vue'),
    },
    {
      path: '/banks/:course/edit',
      name: 'bankEditor',
      component: () => import('@/views/BankEditorView.vue'),
    },
    {
      path: '/import',
      name: 'import',
      component: () => import('@/views/ImportView.vue'),
    },
    {
      path: '/settings',
      name: 'settings',
      component: () => import('@/views/SettingsView.vue'),
    },
    // 兼容旧版书签路径
    { path: '/home', redirect: '/' },
    { path: '/setup', redirect: '/' },
    { path: '/shortcuts', redirect: '/settings' },
    { path: '/network', redirect: '/settings' },
    { path: '/guide', redirect: '/settings' },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
})

router.beforeEach((to) => {
  if (!IS_STATIC_MODE && !to.meta.public && !isAuthenticated.value) {
    return { name: 'login' }
  }
  if (to.name === 'login' && (IS_STATIC_MODE || isAuthenticated.value)) {
    return { name: 'overview' }
  }
  if (to.name === 'result' && !quizState.questions.length) {
    return { name: 'overview' }
  }
  if (to.name === 'quiz' && !to.params.course && !quizState.questions.length) {
    if (resumeSavedSession()) return true
    return { name: 'overview' }
  }
  return true
})

export default router
