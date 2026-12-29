import { type Ref, onMounted, onUnmounted } from 'vue'

interface SwipeHandlers {
  onSwipeLeft?: () => void
  onSwipeRight?: () => void
  threshold?: number
}

// 移动端水平滑动手势切题，忽略明显的垂直滚动与表单操作
export function useSwipe(elRef: Ref<HTMLElement | null>, handlers: SwipeHandlers) {
  let startX = 0
  let startY = 0
  let tracking = false
  const threshold = handlers.threshold ?? 56

  const onTouchStart = (e: TouchEvent) => {
    if (e.touches.length !== 1) return
    const target = e.target as HTMLElement | null
    if (target && ['INPUT', 'TEXTAREA', 'BUTTON'].includes(target.tagName)) {
      tracking = false
      return
    }
    startX = e.touches[0].clientX
    startY = e.touches[0].clientY
    tracking = true
  }

  const onTouchEnd = (e: TouchEvent) => {
    if (!tracking || e.changedTouches.length !== 1) return
    tracking = false
    const dx = e.changedTouches[0].clientX - startX
    const dy = e.changedTouches[0].clientY - startY
    if (Math.abs(dx) < threshold || Math.abs(dx) < Math.abs(dy) * 1.4) return
    if (dx < 0) handlers.onSwipeLeft?.()
    else handlers.onSwipeRight?.()
  }

  onMounted(() => {
    const el = elRef.value
    if (!el) return
    el.addEventListener('touchstart', onTouchStart, { passive: true })
    el.addEventListener('touchend', onTouchEnd, { passive: true })
  })

  onUnmounted(() => {
    const el = elRef.value
    if (!el) return
    el.removeEventListener('touchstart', onTouchStart)
    el.removeEventListener('touchend', onTouchEnd)
  })
}
