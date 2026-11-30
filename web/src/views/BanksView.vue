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
    message.success(`已删除题库「${course.name}」`)
    await refreshCourses()
  } catch (err) {
    message.error(err.message)
  } finally {
    busy.value = ''
  }
}
</script>

<template>
  <n-flex vertical :size="16">
    <n-page-header
      title="自定义题库管理"
      :subtitle="`当前账号共拥有 ${banks.length} 个私有自定义题库（与其他账号隔离保存）`"
      @back="goBack"
    >
      <template #extra>
        <n-button size="small" type="primary" @click="setView('import')">
          <template #icon>
            <n-icon :size="15"><Plus :stroke-width="2" /></n-icon>
          </template>
          导入新题库
        </n-button>
      </template>
    </n-page-header>

    <n-card size="medium">
      <n-empty v-if="!banks.length" description="还没有创建自定义题库喵">
        <template #extra>
          <n-flex vertical align="center" :size="10">
            <n-text depth="3" style="font-size: 13px">
              可复制提示词让 AI 根据讲义自动生成选择题 JSON，粘贴即可导入并随时可视化编辑
            </n-text>
            <n-button type="primary" secondary size="small" @click="setView('import')">
              去导入第一个题库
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
                positive-text="确认删除"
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
                确定删除自定义题库「{{ course.name }}」吗？关联错题本会自动备份归档。
              </n-popconfirm>
            </n-space>
          </template>
        </n-list-item>
      </n-list>
    </n-card>
  </n-flex>
</template>
