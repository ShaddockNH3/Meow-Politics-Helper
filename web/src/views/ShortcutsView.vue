<script setup>
import { onBeforeUnmount, onMounted, ref } from 'vue'
import {
  NAlert,
  NButton,
  NCard,
  NFlex,
  NGi,
  NGrid,
  NPageHeader,
  NText,
  useMessage,
} from 'naive-ui'
import {
  defaultShortcuts,
  loadShortcuts,
  normalizeKey,
  resetShortcuts,
  saveShortcuts,
} from '../composables/useShortcuts'
import { goBack, state } from '../stores/app'

const message = useMessage()
const shortcuts = ref(loadShortcuts(state.userId))
const capturing = ref(null)
const optionKeys = ['A', 'B', 'C', 'D', 'E']
const gridBreakpoints = { xs: 0, s: 520 }

const navItems = [
  { key: 'submit', label: '提交答案 / 下一题' },
  { key: 'previous', label: '上一题' },
  { key: 'next', label: '下一题' },
  { key: 'back', label: '结束并返回' },
]

function startCapture(kind, key) {
  capturing.value = { kind, key }
}

function isCapturing(kind, key) {
  return capturing.value?.kind === kind && capturing.value?.key === key
}

function onKeydown(event) {
  if (!capturing.value) return
  event.preventDefault()
  const key = normalizeKey(event.key)
  if (!key) return
  if (capturing.value.kind === 'option') {
    shortcuts.value.options[capturing.value.key] = key
  } else {
    shortcuts.value[capturing.value.kind] = key
  }
  capturing.value = null
}

function save() {
  saveShortcuts(state.userId, shortcuts.value)
  message.success('快捷键配置已保存')
}

function restore() {
  shortcuts.value = resetShortcuts(state.userId)
  message.success('已恢复默认键位')
}

onMounted(() => window.addEventListener('keydown', onKeydown))
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))
</script>

<template>
  <n-flex vertical :size="16">
    <n-page-header
      title="键盘快捷键设置"
      subtitle="点击任意按键槽位后，直接敲击键盘即可改绑"
      @back="goBack"
    />

    <n-alert :type="capturing ? 'warning' : 'info'" :bordered="false">
      {{
        capturing
          ? '⌨️ 正在等待按键输入…请敲击你想绑定的新按键'
          : '单手刷题推荐将选项改为 1/2/3/4 或 Q/W/E/R，提交保留 Enter 或 Space。'
      }}
    </n-alert>

    <n-card title="选项快捷键" size="medium">
      <n-grid
        :cols="'2 s:3'"
        :breakpoints="gridBreakpoints"
        :x-gap="10"
        :y-gap="10"
        responsive="screen"
        item-responsive
      >
        <n-gi v-for="key in optionKeys" :key="key">
          <n-button
            block
            size="large"
            :secondary="!isCapturing('option', key)"
            :type="isCapturing('option', key) ? 'primary' : 'default'"
            @click="startCapture('option', key)"
          >
            <n-flex justify="space-between" align="center" style="width: 100%; gap: 12px">
              <n-text>{{ key }} 选项</n-text>
              <n-text code>{{ shortcuts.options[key] }}</n-text>
            </n-flex>
          </n-button>
        </n-gi>
      </n-grid>
    </n-card>

    <n-card title="流程导航键" size="medium">
      <n-grid
        :cols="'1 s:2'"
        :breakpoints="gridBreakpoints"
        :x-gap="10"
        :y-gap="10"
        responsive="screen"
        item-responsive
      >
        <n-gi v-for="item in navItems" :key="item.key">
          <n-button
            block
            size="large"
            :secondary="!isCapturing('action', item.key)"
            :type="isCapturing('action', item.key) ? 'primary' : 'default'"
            @click="startCapture('action', item.key)"
          >
            <n-flex justify="space-between" align="center" style="width: 100%; gap: 12px">
              <n-text>{{ item.label }}</n-text>
              <n-text code>{{ shortcuts[item.key] }}</n-text>
            </n-flex>
          </n-button>
        </n-gi>
      </n-grid>
    </n-card>

    <n-flex justify="end" :size="10">
      <n-button secondary size="large" @click="restore">
        恢复默认（{{ defaultShortcuts.submit }} / {{ defaultShortcuts.back }}）
      </n-button>
      <n-button type="primary" size="large" strong @click="save">保存快捷键</n-button>
    </n-flex>
  </n-flex>
</template>
