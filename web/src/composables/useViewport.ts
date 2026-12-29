import { computed, onMounted, onUnmounted, ref } from 'vue'

export function useViewport() {
  const width = ref(typeof window !== 'undefined' ? window.innerWidth : 1280)

  const onResize = () => {
    width.value = window.innerWidth
  }

  onMounted(() => window.addEventListener('resize', onResize, { passive: true }))
  onUnmounted(() => window.removeEventListener('resize', onResize))

  const isMobile = computed(() => width.value <= 430)
  const isTablet = computed(() => width.value > 430 && width.value < 1024)
  const isDesktop = computed(() => width.value >= 1024)

  return { width, isMobile, isTablet, isDesktop }
}
