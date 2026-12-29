<script setup lang="ts">
import { sessionState } from '@/stores/session'
import { Check, X } from 'lucide-vue-next'
</script>

<template>
  <Transition
    enter-active-class="transition duration-150 ease-out"
    enter-from-class="opacity-0 translate-y-2"
    enter-to-class="opacity-100 translate-y-0"
    leave-active-class="transition duration-120 ease-in"
    leave-from-class="opacity-100 translate-y-0"
    leave-to-class="opacity-0 translate-y-2"
  >
    <div
      v-if="sessionState.toast"
      class="fixed bottom-6 left-1/2 -translate-x-1/2 z-[80] pointer-events-none px-3.5 py-2 rounded-full text-xs fw-emphasis inline-flex items-center gap-1.5 whitespace-nowrap"
      :style="
        sessionState.toast.tone === 'success'
          ? 'background: var(--status-success-bg); color: var(--status-success-fg); border: 1px solid var(--status-success-border); box-shadow: var(--shadow-popover);'
          : sessionState.toast.tone === 'danger'
            ? 'background: var(--status-danger-bg); color: var(--status-danger-fg); border: 1px solid var(--status-danger-border); box-shadow: var(--shadow-popover);'
            : 'background: var(--action-primary); color: var(--action-primary-fg); box-shadow: var(--shadow-popover);'
      "
    >
      <Check v-if="sessionState.toast.tone === 'success'" :size="13" />
      <X v-else-if="sessionState.toast.tone === 'danger'" :size="13" />
      <span>{{ sessionState.toast.message }}</span>
    </div>
  </Transition>
</template>
