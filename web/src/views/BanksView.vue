<script setup>
import { computed, onMounted, ref } from 'vue'
import {
  NButton,
  NCard,
  NEmpty,
  NFlex,
  NIcon,
  NList,
  NListItem,
  NPageHeader,
  NPopconfirm,
  NSpace,
  NTag,
  NText,
  NThing,
  useMessage,
} from 'naive-ui'
import { Pencil, Plus, Trash2 } from 'lucide-vue-next'
import { api } from '../api'
import { customCourseList, goBack, refreshCourses, setView, state } from '../stores/app'

const message = useMessage()
const busy = ref('')

const banks = computed(() => customCourseList())

onMounted(async () => {
  try {
    await refreshCourses()
  } catch (err) {
    message.error(err.message)
  }
})

function edit(course) {
  state.bankDraft = course.key
  setView('bankEditor')
}

async function remove(course) {
  busy.value = course.key
  try {
    await api.deleteCourse({ user_id: state.userId, course: course.key })
    message.success('已删除')
    await refreshCourses()
  } catch (err) {
    message.error(err.message)
  } finally {
    busy.value = ''
  }
}
</script>

<template>
  <n-flex vertical :size="14" style="min-width: 0">
    <n-page-header
      title="自定义题库"
      :subtitle="`共 ${banks.length} 个`"
      @back="goBack"
    >
      <template #extra>
        <n-button size="small" type="primary" @click="setView('import')">
          <template #icon>
            <n-icon :size="15"><Plus :stroke-width="2" /></n-icon>
          </template>
          新建 / 导入
        </n-button>
      </template>
    </n-page-header>

    <n-card size="medium" style="box-sizing: border-box">
      <n-empty v-if="!banks.length" description="还没有自定义题库">
        <template #extra>
          <n-flex vertical align="center" :size="10">
            <n-text depth="3" style="font-size: 13px">
              可在「导入题库」中粘贴 JSON，或复制提示词让 AI 生成后导入
            </n-text>
            <n-button type="primary" secondary size="small" @click="setView('import')">
              去导入题库
            </n-button>
          </n-flex>
        </template>
      </n-empty>

      <n-list v-else hoverable>
        <n-list-item v-for="course in banks" :key="course.key">
          <n-thing :title="course.name">
            <template #description>
              <n-space :size="8" style="margin-top: 4px">
                <n-tag size="small" :bordered="false">
                  {{ course.max_chapter + 1 }} 章 · {{ course.question_count }} 题
                </n-tag>
                <n-tag
                  v-if="course.incorrect_count > 0"
                  size="small"
                  round
                  :bordered="false"
                  type="error"
                >
                  错题 {{ course.incorrect_count }}
                </n-tag>
              </n-space>
            </template>
          </n-thing>

          <template #suffix>
            <n-space :size="6" :wrap="false">
              <n-button
                size="small"
                secondary
                :disabled="busy === course.key"
                @click="edit(course)"
              >
                <template #icon>
                  <n-icon :size="14"><Pencil :stroke-width="2" /></n-icon>
                </template>
                编辑
              </n-button>

              <n-popconfirm
                positive-text="删除"
                negative-text="取消"
                @positive-click="remove(course)"
              >
                <template #trigger>
                  <n-button
                    size="small"
                    secondary
                    type="error"
                    :loading="busy === course.key"
                  >
                    <template #icon>
                      <n-icon :size="14"><Trash2 :stroke-width="2" /></n-icon>
                    </template>
                    删除
                  </n-button>
                </template>
                删除题库「{{ course.name }}」？关联错题记录会同步备份归档。
              </n-popconfirm>
            </n-space>
          </template>
        </n-list-item>
      </n-list>
    </n-card>
  </n-flex>
</template>
