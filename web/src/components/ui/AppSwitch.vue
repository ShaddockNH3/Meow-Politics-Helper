<script setup lang="ts">
import { SwitchRoot, SwitchThumb } from 'reka-ui'

withDefaults(
  defineProps<{
    modelValue: boolean
    disabled?: boolean
    ariaLabel?: string
  }>(),
  {
    disabled: false,
    ariaLabel: '切换开关',
  },
)

const emit = defineEmits<{
  'update:modelValue': [value: boolean]
}>()
</script>

<template>
  <SwitchRoot
    :model-value="modelValue"
    :disabled="disabled"
    :aria-label="ariaLabel"
    class="relative inline-flex h-5 w-[34px] shrink-0 items-center rounded-full transition-colors focus-ring disabled:opacity-40"
    :style="{ backgroundColor: modelValue ? 'var(--control-active)' : 'var(--control-off)' }"
    @update:model-value="(v: boolean) => emit('update:modelValue', v)"
  >
    <SwitchThumb
      class="pointer-events-none block h-4 w-4 rounded-full bg-white transition-transform"
      style="box-shadow: 0 1px 2px rgba(0, 0, 0, 0.16);"
      :class="modelValue ? 'translate-x-[16px]' : 'translate-x-[2px]'"
    />
  </SwitchRoot>
</template>
