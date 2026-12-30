<script setup lang="ts">
import { IS_STATIC_MODE, api } from '@/api'
import AppShell from '@/components/AppShell.vue'
import ShareBankDialog from '@/components/sync/ShareBankDialog.vue'
import ConfirmDialog from '@/components/ui/ConfirmDialog.vue'
import { builtinCourses, customCourses, refreshCourses } from '@/stores/courses'
import { getCourseResumeSummary, openCourseWithPrompt, sessionExternalVersion } from '@/stores/quiz'
import { sessionState, showToast } from '@/stores/session'
import type { BankInfo } from '@/types/quiz'
import { BookOpen, Pencil, Play, Plus, Share2, Trash2 } from 'lucide-vue-next'
import { onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'

const router = useRouter()
const deleteTarget = ref<BankInfo | null>(null)
const deleteOpen = ref(false)
const deleting = ref(false)
const shareTarget = ref<BankInfo | null>(null)
const shareOpen = ref(false)

function openShare(course: BankInfo) {
  shareTarget.value = course
  shareOpen.value = true
}

onMounted(async () => {
  await refreshCourses()
})

function askDelete(course: BankInfo) {
  deleteTarget.value = course
  deleteOpen.value = true
}

async function confirmDelete() {
  if (!deleteTarget.value) return
  deleting.value = true
  try {
    await api.deleteCourse({
      user_id: sessionState.userId,
      course: deleteTarget.value.key,
    })
    deleteOpen.value = false
    deleteTarget.value = null
    await refreshCourses()
    showToast('自定义题库已删除', 'success')
  } catch (err) {
    showToast(err instanceof Error ? err.message : '删除失败', 'danger')
  } finally {
    deleting.value = false
  }
}

function progressOf(courseKey: string) {
  void sessionExternalVersion.count
  return getCourseResumeSummary(courseKey)
}

async function startCourse(courseKey: string) {
  await openCourseWithPrompt(courseKey, router)
}
</script>

<template>
  <AppShell>
    <template #header-left>
      <h1 class="text-sm fw-emphasis m-0 truncate" style="color: var(--text-primary);">题库管理</h1>
    </template>
    <template #header-right>
      <button
        type="button"
        class="btn-primary px-3 py-1.5 text-xs focus-ring"
        @click="router.push({ name: 'import' })"
      >
        <Plus :size="13" />
        <span>导入题库</span>
      </button>
    </template>

    <div class="w-full max-w-[780px] mx-auto px-4 sm:px-7 py-6 flex flex-col gap-6">
      <section class="flex flex-col gap-2.5">
        <h2 class="text-xs font-medium m-0 px-0.5" style="color: var(--text-muted);">
          自定义题库（{{ customCourses.length }}）
        </h2>
        <div
          v-if="!customCourses.length"
          class="surface-card py-10 px-6 text-center text-sm"
          style="color: var(--text-muted);"
        >
          暂无自定义题库，点击右上角「导入题库」添加
        </div>
        <div v-else class="surface-card overflow-hidden">
          <div
            v-for="(course, idx) in customCourses"
            :key="course.key"
            class="px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            :class="idx > 0 ? 'hairline-t' : ''"
          >
            <div class="flex items-center gap-3 min-w-0">
              <BookOpen :size="16" class="shrink-0" style="color: var(--text-muted);" />
              <div class="min-w-0">
                <div class="text-sm fw-emphasis truncate" style="color: var(--text-primary);">
                  {{ course.name }}
                </div>
                <div class="text-xs mt-0.5 tnum" style="color: var(--text-muted);">
                  {{ course.question_count }} 题 · {{ (course.max_chapter ?? 0) + 1 }} 章
                  <span v-if="progressOf(course.key)" style="color: var(--text-secondary);">
                    · 已答 {{ progressOf(course.key)!.answered }}/{{ progressOf(course.key)!.total }}
                  </span>
                </div>
              </div>
            </div>
            <div class="flex items-center gap-1.5 shrink-0 self-end sm:self-center">
              <button
                type="button"
                class="btn-secondary px-2.5 py-1.5 text-xs focus-ring"
                @click="openShare(course)"
              >
                <Share2 :size="12" />
                <span>分享</span>
              </button>
              <button
                type="button"
                class="btn-secondary px-2.5 py-1.5 text-xs focus-ring"
                @click="router.push({ name: 'bankEditor', params: { course: course.key } })"
              >
                <Pencil :size="12" />
                <span>编辑</span>
              </button>
              <button
                type="button"
                class="btn-ghost px-2.5 py-1.5 text-xs focus-ring"
                style="color: var(--status-danger-fg);"
                @click="askDelete(course)"
              >
                <Trash2 :size="12" />
                <span>删除</span>
              </button>
              <button
                type="button"
                class="btn-primary px-3 py-1.5 text-xs focus-ring"
                @click="startCourse(course.key)"
              >
                <Play :size="12" />
                <span>练习</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      <section class="flex flex-col gap-2.5">
        <h2 class="text-xs font-medium m-0 px-0.5" style="color: var(--text-muted);">
          内置题库（只读）
        </h2>
        <div class="surface-card overflow-hidden">
          <div
            v-for="(course, idx) in builtinCourses"
            :key="course.key"
            class="px-4 py-3.5 flex items-center justify-between gap-3"
            :class="idx > 0 ? 'hairline-t' : ''"
          >
            <div class="flex items-center gap-3 min-w-0">
              <BookOpen :size="16" class="shrink-0" style="color: var(--text-muted);" />
              <div class="min-w-0">
                <div class="text-sm fw-emphasis truncate" style="color: var(--text-primary);">
                  {{ course.name }}
                </div>
                <div class="text-xs mt-0.5 tnum" style="color: var(--text-muted);">
                  {{ course.question_count }} 题 · {{ (course.max_chapter ?? 0) + 1 }} 章
                  <span v-if="progressOf(course.key)" style="color: var(--text-secondary);">
                    · 已答 {{ progressOf(course.key)!.answered }}/{{ progressOf(course.key)!.total }}
                  </span>
                </div>
              </div>
            </div>
            <button
              type="button"
              class="btn-secondary px-3 py-1.5 text-xs focus-ring shrink-0"
              @click="startCourse(course.key)"
            >
              <Play :size="12" />
              <span>练习</span>
            </button>
          </div>
        </div>
      </section>
    </div>

    <!-- 按运行模式区分删除文案，杜绝静态版虚构备份归档 -->
    <ConfirmDialog
      v-model:open="deleteOpen"
      title="删除自定义题库"
      :message="
        IS_STATIC_MODE
          ? `确认删除「${deleteTarget?.name || ''}」？该题库及关联错题记录将从当前浏览器中移除，无法恢复。`
          : `确认删除「${deleteTarget?.name || ''}」？该题库与关联错题记录将被归档备份后从列表中移除。`
      "
      confirm-text="删除"
      danger
      :loading="deleting"
      @confirm="confirmDelete"
    />

    <ShareBankDialog v-model:open="shareOpen" :course="shareTarget" />
  </AppShell>
</template>
