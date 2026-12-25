<script setup>
import { ref } from 'vue'
import {
  NButton,
  NCard,
  NFlex,
  NIcon,
  NPageHeader,
  NSwitch,
  NTag,
  NText,
  useDialog,
  useMessage,
} from 'naive-ui'
import { LogOut, Moon, PawPrint, Sun, Trash2 } from 'lucide-vue-next'
import { IS_STATIC_MODE } from '../api'
import { clearUserData, goBack, logout, state, toggleDarkMode } from '../stores/app'

const dialog = useDialog()
const message = useMessage()
const busy = ref(false)

function confirmClear() {
  dialog.warning({
    title: IS_STATIC_MODE ? '清理本地练习记录' : '清理当前账号练习记录',
    content: IS_STATIC_MODE
      ? '将清空当前浏览器中的错题本与累计答题统计，你的自定义题库不会受影响。确定继续吗？'
      : '将清空该账号下的错题本与累计答题统计（原文件会自动重命名备份为 .bak），你的私有自定义题库不会受影响。确定继续吗？',
    positiveText: IS_STATIC_MODE ? '确定清空' : '确定备份并清理',
    negativeText: '取消',
    onPositiveClick: async () => {
      busy.value = true
      try {
        await clearUserData()
        message.success(IS_STATIC_MODE ? '本地练习记录已清空' : '练习记录已备份并清空')
      } catch (err) {
        message.error(err.message)
      } finally {
        busy.value = false
      }
    },
  })
}

function confirmLogout() {
  dialog.info({
    title: '切换学习账号',
    content: '退出后将返回欢迎页，保存在本机的错题本与自定义题库不会丢失。',
    positiveText: '切换账号',
    negativeText: '取消',
    onPositiveClick: () => logout(),
  })
}
</script>

<template>
  <n-flex vertical :size="16">
    <n-page-header
      :title="IS_STATIC_MODE ? '偏好设置' : '账号与偏好设置'"
      :subtitle="
        IS_STATIC_MODE
          ? '管理外观模式与浏览器本地存储数据'
          : '管理外观模式、当前学习身份与本地持久化数据'
      "
      @back="goBack"
    />

    <n-card size="medium">
      <n-flex align="center" justify="space-between" :size="12">
        <n-flex vertical :size="2">
          <n-text strong>{{ IS_STATIC_MODE ? '数据存储方式' : '当前学习账号' }}</n-text>
          <n-text v-if="IS_STATIC_MODE" depth="3" style="font-size: 12px">
            纯前端网页版，所有错题、统计与自定义题库仅保存在当前浏览器 <n-text code>localStorage</n-text> 中
          </n-text>
          <n-text v-else depth="3" style="font-size: 12px">
            存储目录：<n-text code>user_data/{{ state.userId }}/</n-text>
          </n-text>
        </n-flex>
        <n-tag round :bordered="false" type="primary" size="medium">
          <template #icon>
            <n-icon :size="14"><PawPrint :stroke-width="2" /></n-icon>
          </template>
          {{ IS_STATIC_MODE ? '浏览器本地' : state.userId }}
        </n-tag>
      </n-flex>
    </n-card>

    <n-card size="medium">
      <n-flex align="center" justify="space-between" :size="12">
        <n-flex vertical :size="2">
          <n-text strong>夜猫护眼深色模式</n-text>
          <n-text depth="3" style="font-size: 12px">
            也可随时点击顶部导航栏右上角的太阳 / 月亮图标一键切换
          </n-text>
        </n-flex>
        <n-switch :value="state.darkMode" @update:value="toggleDarkMode">
          <template #checked-icon>
            <n-icon :component="Moon" />
          </template>
          <template #unchecked-icon>
            <n-icon :component="Sun" />
          </template>
        </n-switch>
      </n-flex>
    </n-card>

    <n-card size="medium">
      <n-flex vertical :size="12">
        <n-flex vertical :size="2">
          <n-text strong>练习数据重置</n-text>
          <n-text v-if="IS_STATIC_MODE" depth="3" style="font-size: 12px">
            清空浏览器中的错题本与历史统计，自定义题库完整保留。
          </n-text>
          <n-text v-else depth="3" style="font-size: 12px">
            清空错题本与历史统计前会自动生成时间戳 <n-text code>.bak</n-text> 备份文件，自定义题库完整保留。
          </n-text>
        </n-flex>
        <n-flex :size="10">
          <n-button type="error" secondary :loading="busy" @click="confirmClear">
            <template #icon>
              <n-icon :size="15"><Trash2 :stroke-width="2" /></n-icon>
            </template>
            清理错题本与统计数据
          </n-button>

          <n-button v-if="!IS_STATIC_MODE" secondary @click="confirmLogout">
            <template #icon>
              <n-icon :size="15"><LogOut :stroke-width="2" /></n-icon>
            </template>
            退出当前账号 / 切换用户
          </n-button>
        </n-flex>
      </n-flex>
    </n-card>
  </n-flex>
</template>
