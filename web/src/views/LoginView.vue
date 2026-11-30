<script setup>
import { ref } from 'vue'
import {
  NAlert,
  NButton,
  NCard,
  NFlex,
  NForm,
  NFormItem,
  NH2,
  NIcon,
  NInput,
  NTag,
  NText,
} from 'naive-ui'
import { Cat, PawPrint, Sparkles } from 'lucide-vue-next'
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
  <n-flex justify="center" align="center" style="min-height: 72vh">
    <n-card style="width: 100%; max-width: 420px" size="large">
      <n-flex vertical :size="18">
        <n-flex align="center" :size="14" :wrap="false">
          <n-tag
            round
            :bordered="false"
            type="primary"
            style="width: 48px; height: 48px; justify-content: center"
          >
            <n-icon :size="26" :color="state.darkMode ? '#F09252' : '#D97736'">
              <Cat :stroke-width="2" />
            </n-icon>
          </n-tag>
          <n-flex vertical :size="2">
            <n-h2 style="margin: 0; font-size: 20px">欢迎来到喵喵自习室</n-h2>
            <n-text depth="3" style="font-size: 13px">
              无需注册密码，输入专属昵称即可开启本地刷题记录
            </n-text>
          </n-flex>
        </n-flex>

        <n-form :show-require-mark="false" @submit.prevent="submit">
          <n-form-item label="你的学习代号（User ID）">
            <n-input
              v-model:value="id"
              placeholder="例如 orange_cat_01"
              size="large"
              clearable
              :maxlength="50"
              @keyup.enter="submit"
            >
              <template #prefix>
                <n-icon :size="16" style="margin-right: 4px">
                  <PawPrint :stroke-width="1.9" />
                </n-icon>
              </template>
            </n-input>
          </n-form-item>

          <n-alert v-if="error" type="error" :bordered="false" style="margin-bottom: 14px">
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
            <template #icon>
              <n-icon :size="17">
                <Sparkles :stroke-width="2" />
              </n-icon>
            </template>
            伸个懒腰，开始刷题
          </n-button>
        </n-form>

        <n-flex justify="center">
          <n-text depth="3" style="font-size: 12px">
            支持 1–50 位字母、数字、下划线或短横线 · 数据仅保存在本机 user_data/
          </n-text>
        </n-flex>
      </n-flex>
    </n-card>
  </n-flex>
</template>
