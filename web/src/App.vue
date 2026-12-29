<script setup lang="ts">
import CommandPalette from '@/components/ui/CommandPalette.vue'
import ToastHost from '@/components/ui/ToastHost.vue'
import { refreshCourses } from '@/stores/courses'
import { isAuthenticated, sessionState } from '@/stores/session'
import { onMounted, onUnmounted } from 'vue'
import { useRoute } from 'vue-router'

const route = useRoute()

function onGlobalKeydown(e: KeyboardEvent) {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault()
    sessionState.commandOpen = !sessionState.commandOpen
    return
  }
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'b' && route.name === 'quiz') {
    e.preventDefault()
    sessionState.rightPanelOpen = !sessionState.rightPanelOpen
  }
}

onMounted(() => {
  window.addEventListener('keydown', onGlobalKeydown)
  if (isAuthenticated.value) {
    void refreshCourses()
  }
})

onUnmounted(() => {
  window.removeEventListener('keydown', onGlobalKeydown)
})
</script>

<template>
  <RouterView />
  <CommandPalette />
  <ToastHost />
</template>
