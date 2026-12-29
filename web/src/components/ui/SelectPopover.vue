<script setup lang="ts">
import { Check, ChevronDown } from 'lucide-vue-next'
import { PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from 'reka-ui'
import { computed, ref } from 'vue'

export interface SelectOption {
  value: string
  label: string
  meta?: string
}

const props = withDefaults(
  defineProps<{
    modelValue: string
    options: SelectOption[]
    placeholder?: string
    disabled?: boolean
    widthClass?: string
  }>(),
  {
    placeholder: '请选择',
    disabled: false,
    widthClass: 'w-full',
  },
)

const emit = defineEmits<{
  'update:modelValue': [value: string]
}>()

const open = ref(false)

const currentLabel = computed(
  () => props.options.find((opt) => opt.value === props.modelValue)?.label || props.placeholder,
)

function choose(value: string) {
  emit('update:modelValue', value)
  open.value = false
}
</script>

<template>
  <PopoverRoot v-model:open="open">
    <PopoverTrigger as-child :disabled="disabled">
      <button
        type="button"
        class="btn-secondary justify-between px-3 py-2 text-sm focus-ring"
        :class="widthClass"
        :disabled="disabled"
      >
        <span
          class="truncate"
          :style="{ color: modelValue ? 'var(--text-primary)' : 'var(--text-muted)' }"
        >
          {{ currentLabel }}
        </span>
        <ChevronDown :size="14" class="shrink-0 opacity-60" />
      </button>
    </PopoverTrigger>
    <PopoverPortal>
      <PopoverContent
        align="start"
        :side-offset="6"
        class="surface-popover z-[60] p-1.5 min-w-[200px] max-w-[320px] max-h-72 overflow-y-auto focus:outline-none"
      >
        <button
          v-for="opt in options"
          :key="opt.value"
          type="button"
          class="nav-row focus-ring"
          :data-active="opt.value === modelValue"
          @click="choose(opt.value)"
        >
          <span class="truncate flex-1">{{ opt.label }}</span>
          <span class="inline-flex items-center gap-1.5 shrink-0">
            <span v-if="opt.meta" class="text-xs tnum" style="color: var(--text-muted);">
              {{ opt.meta }}
            </span>
            <Check v-if="opt.value === modelValue" :size="13" style="color: var(--text-primary);" />
          </span>
        </button>
        <p
          v-if="!options.length"
          class="text-xs text-center py-3 m-0"
          style="color: var(--text-muted);"
        >
          暂无可选项
        </p>
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
</template>
