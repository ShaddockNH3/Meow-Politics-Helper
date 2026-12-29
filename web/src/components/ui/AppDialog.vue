<script setup lang="ts">
import { popOverlay, pushOverlay } from '@/stores/session'
import { X } from 'lucide-vue-next'
import {
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogOverlay,
  DialogPortal,
  DialogRoot,
  DialogTitle,
} from 'reka-ui'
import { onUnmounted, watch } from 'vue'

const props = withDefaults(
  defineProps<{
    open: boolean
    title: string
    description?: string
    maxWidthClass?: string
    showClose?: boolean
  }>(),
  {
    description: '',
    maxWidthClass: 'max-w-md',
    showClose: true,
  },
)

const emit = defineEmits<{
  'update:open': [value: boolean]
}>()

let tracked = false
watch(
  () => props.open,
  (isOpen) => {
    if (isOpen && !tracked) {
      tracked = true
      pushOverlay()
    } else if (!isOpen && tracked) {
      tracked = false
      popOverlay()
    }
  },
  { immediate: true },
)

onUnmounted(() => {
  if (tracked) {
    tracked = false
    popOverlay()
  }
})
</script>

<template>
  <DialogRoot :open="open" @update:open="(v) => emit('update:open', v)">
    <DialogPortal>
      <DialogOverlay
        class="fixed inset-0 z-50 backdrop-blur-[2px]"
        style="background-color: var(--bg-backdrop);"
      />
      <div class="fixed inset-0 z-50 overflow-y-auto pointer-events-none">
        <div class="min-h-full flex items-center justify-center p-4">
          <DialogContent
            class="surface-popover pointer-events-auto w-full flex flex-col max-h-[86vh] overflow-hidden focus:outline-none"
            :class="maxWidthClass"
          >
            <div class="px-4 py-3 flex items-center justify-between gap-3 hairline-b shrink-0">
              <div class="min-w-0">
                <DialogTitle class="text-sm fw-emphasis m-0 truncate" style="color: var(--text-primary);">
                  {{ title }}
                </DialogTitle>
                <DialogDescription
                  v-if="description"
                  class="text-xs m-0 mt-0.5"
                  style="color: var(--text-muted);"
                >
                  {{ description }}
                </DialogDescription>
                <DialogDescription v-else class="sr-only">{{ title }}</DialogDescription>
              </div>
              <DialogClose v-if="showClose" as-child>
                <button type="button" class="btn-ghost p-1.5 focus-ring" aria-label="关闭">
                  <X :size="15" />
                </button>
              </DialogClose>
            </div>
            <div class="flex-1 min-h-0 overflow-y-auto">
              <slot />
            </div>
            <div v-if="$slots.footer" class="px-4 py-3 hairline-t shrink-0 flex items-center justify-end gap-2">
              <slot name="footer" />
            </div>
          </DialogContent>
        </div>
      </div>
    </DialogPortal>
  </DialogRoot>
</template>
