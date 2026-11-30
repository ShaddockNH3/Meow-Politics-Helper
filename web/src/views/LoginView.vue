<script setup>
import { ref } from 'vue'
import {
  NAlert,
  NButton,
  NCard,
  NFlex,
  NH2,
  NIcon,
  NInput,
  NTag,
  NText,
} from 'naive-ui'
import { Cat } from 'lucide-vue-next'
import { login, state } from '../stores/app'

const id = ref('')
const busy = ref(false)
const error = ref('')

async function submit() {
  error.value = ''
  busy.value = true
  try {
    await login(id.value)
  } catch (err) {
    error.value = err.message
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <n-flex justify="center" align="center" style="min-height: 70vh">
    <n-card style="box-sizing: border-box; width: 100%; max-width: 390px" size="large">
      <n-flex vertical :size="16">
        <n-flex align="center" :size="12" :wrap="false">
          <n-tag
            round
            :bordered="false"
            type="primary"
            style="width: 42px; height: 42px; justify-content: center; flex-shrink: 0"
          >
            <n-icon :size="23" :color="state.darkMode ? '#F09252' : '#D97736'">
              <Cat :stroke-width="2" />
            </n-icon>
          </n-tag>
          <n-h2 style="margin: 0; font-size: 18px">欢迎来到喵喵学习小助手</n-h2>
        </n-flex>

        <n-input
          v-model:value="id"
          placeholder="输入用户 ID，例如 catLover123"
          size="large"
          clearable
          :maxlength="50"
          @keyup.enter="submit"
        />

        <n-alert v-if="error" type="error" :bordered="false">
          {{ error }}
        </n-alert>

        <n-button
          type="primary"
          size="large"
          block
          strong
          :loading="busy"
          @click="submit"
        >
          进入
        </n-button>

        <n-flex justify="center">
          <n-text depth="3" style="font-size: 12px">
            字母、数字、下划线或短横线，1–50 位
          </n-text>
        </n-flex>
      </n-flex>
    </n-card>
  </n-flex>
</template>
