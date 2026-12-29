<script setup lang="ts">
import AppDialog from './AppDialog.vue'

withDefaults(
  defineProps<{
    open: boolean
    title: string
    message: string
    confirmText?: string
    cancelText?: string
    danger?: boolean
    loading?: boolean
  }>(),
  {
    confirmText: '确认',
    cancelText: '取消',
    danger: false,
    loading: false,
  },
)

const emit = defineEmits<{
  'update:open': [value: boolean]
  confirm: []
}>()
</script>

<template>
  <AppDialog
    :open="open"
    :title="title"
    max-width-class="max-w-sm"
    @update:open="(v) => emit('update:open', v)"
  >
    <p class="px-4 py-4 m-0 text-sm leading-relaxed" style="color: var(--text-secondary);">
      {{ message }}
    </p>
    <template #footer>
      <button
        type="button"
        class="btn-secondary px-3.5 py-1.5 text-xs focus-ring"
        @click="emit('update:open', false)"
      >
        {{ cancelText }}
      </button>
      <button
        type="button"
        class="px-3.5 py-1.5 text-xs focus-ring rounded-[9px] fw-emphasis transition-opacity disabled:opacity-40"
        :class="danger ? '' : 'btn-primary'"
        :style="
          danger
            ? 'background-color: var(--status-danger-fg); color: #ffffff; border: 1px solid var(--status-danger-border);'
            : undefined
        "
        :disabled="loading"
        @click="emit('confirm')"
      >
        {{ confirmText }}
      </button>
    </template>
  </AppDialog>
</template>
