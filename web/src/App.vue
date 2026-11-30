<script setup>
import { computed } from 'vue'
import {
  NConfigProvider,
  NGlobalStyle,
  NMessageProvider,
  NDialogProvider,
  darkTheme,
  zhCN,
  dateZhCN,
} from 'naive-ui'
import { lightThemeOverrides, darkThemeOverrides } from './theme'
import { state } from './stores/app'
import AppShell from './components/AppShell.vue'

const activeTheme = computed(() => (state.darkMode ? darkTheme : null))
const activeOverrides = computed(() => (state.darkMode ? darkThemeOverrides : lightThemeOverrides))
const breakpoints = { xs: 0, s: 480, m: 768, l: 1024, xl: 1280, xxl: 1536 }
</script>

<template>
  <n-config-provider
    :theme="activeTheme"
    :theme-overrides="activeOverrides"
    :breakpoints="breakpoints"
    :locale="zhCN"
    :date-locale="dateZhCN"
  >
    <n-global-style />
    <n-message-provider placement="top">
      <n-dialog-provider>
        <AppShell />
      </n-dialog-provider>
    </n-message-provider>
  </n-config-provider>
</template>
