<script setup lang="ts">
import { GITHUB_REPO_LABEL, GITHUB_REPO_URL } from '@/constants/links'
import { refreshCourses } from '@/stores/courses'
import { getRecentUsers, login } from '@/stores/session'
import { ArrowUpRight, Cat, Github } from 'lucide-vue-next'
import { onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'

const router = useRouter()
const userId = ref('')
const errorMsg = ref('')
const submitting = ref(false)
const recentUsers = ref<string[]>([])

onMounted(() => {
  recentUsers.value = getRecentUsers()
})

async function enterWith(id: string) {
  userId.value = id
  errorMsg.value = ''
  submitting.value = true
  try {
    await login(id)
    await refreshCourses()
    void router.replace({ name: 'overview' })
  } catch (err) {
    errorMsg.value = err instanceof Error ? err.message : '进入失败'
  } finally {
    submitting.value = false
  }
}

async function handleSubmit() {
  await enterWith(userId.value)
}
</script>

<template>
  <!-- 外层滚动容器 + 内层 min-h-full 居中，防矮视口裁切顶部 -->
  <div class="h-screen w-full overflow-y-auto" style="background-color: var(--bg-canvas);">
    <div class="min-h-full flex flex-col items-center justify-center p-4 sm:p-6 gap-4">
      <div class="surface-card w-full max-w-[384px] p-6 sm:p-7 flex flex-col gap-5">
        <div class="flex items-center gap-2.5">
          <Cat :size="20" style="color: var(--text-primary);" class="shrink-0" />
          <h1
            class="text-lg fw-emphasis m-0"
            style="color: var(--text-primary); letter-spacing: -0.015em;"
          >
            喵喵学习小助手
          </h1>
        </div>

        <form class="flex flex-col gap-3.5" @submit.prevent="handleSubmit">
          <label class="flex flex-col gap-1.5">
            <span class="text-xs font-medium" style="color: var(--text-secondary);">用户 ID</span>
            <input
              v-model="userId"
              type="text"
              autocomplete="username"
              placeholder="字母、数字、下划线或短横线"
              class="px-3 py-2 rounded-[9px] text-sm outline-none focus-ring"
              style="
                background: var(--bg-canvas);
                border: 1px solid var(--border-subtle);
                color: var(--text-primary);
              "
            />
          </label>

          <p v-if="errorMsg" class="text-xs m-0" style="color: var(--status-danger-fg);">
            {{ errorMsg }}
          </p>

          <button type="submit" class="btn-primary py-2 text-sm focus-ring" :disabled="submitting">
            {{ submitting ? '正在进入…' : '进入' }}
          </button>
        </form>

        <div v-if="recentUsers.length" class="flex flex-col gap-2 pt-3 dashed-divider">
          <span class="text-xs" style="color: var(--text-muted);">最近使用</span>
          <div class="flex flex-wrap gap-1.5">
            <button
              v-for="id in recentUsers"
              :key="id"
              type="button"
              class="btn-secondary px-2.5 py-1 text-xs focus-ring"
              :disabled="submitting"
              @click="enterWith(id)"
            >
              {{ id }}
            </button>
          </div>
        </div>
      </div>

      <!-- 克制居中的开源仓库链接，紧随卡片下方 16px -->
      <a
        :href="GITHUB_REPO_URL"
        target="_blank"
        rel="noopener noreferrer"
        class="inline-flex items-center gap-1.5 text-xs py-1 px-2 rounded-md focus-ring no-underline transition-colors text-[var(--text-muted)] hover:text-[var(--text-primary)]"
      >
        <Github :size="13" />
        <span>{{ GITHUB_REPO_LABEL }}</span>
        <ArrowUpRight :size="11" />
      </a>
    </div>
  </div>
</template>
