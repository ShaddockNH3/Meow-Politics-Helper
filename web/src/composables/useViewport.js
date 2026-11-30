import { computed, onBeforeUnmount, onMounted, ref } from 'vue'

const viewportWidth = ref(typeof window !== 'undefined' ? window.innerWidth : 1280)

let listeners = 0
function onResize() {
  viewportWidth.value = window.innerWidth
}

export function useViewport() {
  onMounted(() => {
    if (listeners === 0) {
      viewportWidth.value = window.innerWidth
      window.addEventListener('resize', onResize, { passive: true })
    }
    listeners += 1
  })

  onBeforeUnmount(() => {
    listeners = Math.max(0, listeners - 1)
    if (listeners === 0) {
      window.removeEventListener('resize', onResize)
    }
  })

  const isMobile = computed(() => viewportWidth.value < 480)
  const isCompact = computed(() => viewportWidth.value < 768)

  return {
    viewportWidth,
    isMobile,
    isCompact,
  }
}
