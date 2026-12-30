<script setup lang="ts">
import AppDialog from '@/components/ui/AppDialog.vue'
import {
  enableNewVault,
  pairApprove,
  pairClaim,
  pairCreate,
  pairPollGuest,
  pairPollHost,
  pairReject,
  syncState,
} from '@/stores/sync'
import { showToast } from '@/stores/session'
import { extractPairCodeFromQr } from '@/sync/qr'
import type { PairGuestState, PairHostState } from '@/types/sync'
import { Camera, Check, Copy, Laptop, Loader2, RefreshCw, ShieldCheck, Smartphone, X } from 'lucide-vue-next'
import QRCode from 'qrcode'
import { computed, nextTick, onUnmounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'

const props = withDefaults(
  defineProps<{
    open: boolean
    initialTab?: 'host' | 'guest'
    initialCode?: string
    serverUrl?: string
  }>(),
  {
    initialTab: 'host',
    initialCode: '',
    serverUrl: '',
  },
)

const emit = defineEmits<{
  'update:open': [value: boolean]
  paired: []
}>()

const router = useRouter()
const tab = ref<'host' | 'guest'>(props.initialTab)
const hostState = ref<PairHostState | null>(null)
const guestState = ref<PairGuestState | null>(null)
const digits = ref<string[]>(['', '', '', '', '', ''])
const inputRefs = ref<(HTMLInputElement | null)[]>([])
const busy = ref(false)
const errorMsg = ref('')
const copied = ref(false)
const nowTick = ref(Date.now())
const qrCanvas = ref<HTMLCanvasElement | null>(null)
const scanning = ref(false)
const scanVideoRef = ref<HTMLVideoElement | null>(null)
const canScanCamera =
  typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia)

let pollTimer: ReturnType<typeof setInterval> | null = null
let tickTimer: ReturnType<typeof setInterval> | null = null
let mediaStream: MediaStream | null = null
let scanRafId: number | null = null
let scanOffscreenCanvas: HTMLCanvasElement | null = null

const effectiveServerUrl = computed(
  () => props.serverUrl || syncState.serverUrl || syncState.defaultServerUrl || '',
)

const formattedHostCode = computed(() => {
  const c = hostState.value?.code || ''
  if (c.length !== 6) return c
  return `${c.slice(0, 3)} ${c.slice(3)}`
})

const remainingSec = computed(() => {
  const exp = hostState.value?.expiresAt || guestState.value?.expiresAt || 0
  return Math.max(0, Math.ceil((exp - nowTick.value) / 1000))
})

const remainingLabel = computed(() => {
  const s = remainingSec.value
  const mm = String(Math.floor(s / 60)).padStart(2, '0')
  const ss = String(s % 60).padStart(2, '0')
  return `${mm}:${ss}`
})

const remainingPercent = computed(() => Math.min(100, (remainingSec.value / 300) * 100))

function stopCamera() {
  if (scanRafId !== null) {
    cancelAnimationFrame(scanRafId)
    scanRafId = null
  }
  if (mediaStream) {
    for (const track of mediaStream.getTracks()) {
      track.stop()
    }
    mediaStream = null
  }
  if (scanVideoRef.value) {
    scanVideoRef.value.srcObject = null
  }
  scanning.value = false
}

function stopTimers() {
  stopCamera()
  if (pollTimer) {
    clearInterval(pollTimer)
    pollTimer = null
  }
  if (tickTimer) {
    clearInterval(tickTimer)
    tickTimer = null
  }
}

async function startCameraScan() {
  if (!canScanCamera) {
    errorMsg.value = '当前浏览器不支持调用摄像头，请手动输入 6 位配对码'
    return
  }
  stopCamera()
  errorMsg.value = ''
  scanning.value = true
  try {
    const [{ default: jsQR }, stream] = await Promise.all([
      import('jsqr'),
      navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      }),
    ])
    if (!scanning.value) {
      for (const t of stream.getTracks()) t.stop()
      return
    }
    mediaStream = stream
    await nextTick()
    const video = scanVideoRef.value
    if (!video) {
      stopCamera()
      return
    }
    video.srcObject = stream
    await video.play()
    if (!scanOffscreenCanvas) {
      scanOffscreenCanvas = document.createElement('canvas')
    }
    const tick = () => {
      if (!scanning.value || !scanVideoRef.value || !scanOffscreenCanvas) return
      const v = scanVideoRef.value
      if (v.readyState >= v.HAVE_ENOUGH_DATA && v.videoWidth > 0 && v.videoHeight > 0) {
        scanOffscreenCanvas.width = v.videoWidth
        scanOffscreenCanvas.height = v.videoHeight
        const ctx = scanOffscreenCanvas.getContext('2d', { willReadFrequently: true })
        if (ctx) {
          ctx.drawImage(v, 0, 0, v.videoWidth, v.videoHeight)
          const img = ctx.getImageData(0, 0, v.videoWidth, v.videoHeight)
          const decoded = jsQR(img.data, img.width, img.height, {
            inversionAttempts: 'dontInvert',
          })
          if (decoded?.data) {
            const code = extractPairCodeFromQr(decoded.data)
            if (code) {
              stopCamera()
              for (let i = 0; i < 6; i++) digits.value[i] = code[i] || ''
              void submitGuestCode()
              return
            }
          }
        }
      }
      scanRafId = requestAnimationFrame(tick)
    }
    scanRafId = requestAnimationFrame(tick)
  } catch {
    stopCamera()
    errorMsg.value = '无法打开摄像头，请检查浏览器相机权限或手动输入 6 位配对码'
  }
}

function startTick() {
  if (tickTimer) clearInterval(tickTimer)
  nowTick.value = Date.now()
  tickTimer = setInterval(() => {
    nowTick.value = Date.now()
  }, 1000)
}

async function renderQr(code: string) {
  await nextTick()
  if (!qrCanvas.value) return
  const base = effectiveServerUrl.value || window.location.origin
  const url = `${base.replace(/\/+$/, '')}/#/settings?pair=${code}`
  try {
    await QRCode.toCanvas(qrCanvas.value, url, {
      width: 148,
      margin: 1,
      color: { dark: '#171717', light: '#ffffff' },
    })
  } catch {
    /* ignore */
  }
}

async function startHost() {
  stopTimers()
  errorMsg.value = ''
  busy.value = true
  try {
    const state = await pairCreate()
    hostState.value = state
    startTick()
    void renderQr(state.code)
    pollTimer = setInterval(async () => {
      if (!hostState.value || hostState.value.status !== 'waiting') return
      try {
        const next = await pairPollHost(hostState.value)
        hostState.value = next
        if (next.status === 'expired' || next.status === 'rejected') {
          stopTimers()
        }
      } catch {
        /* ignore transient poll error */
      }
    }, 1500)
  } catch (err) {
    errorMsg.value = err instanceof Error ? err.message : '生成配对码失败'
  } finally {
    busy.value = false
  }
}

async function handleApprove() {
  if (!hostState.value) return
  busy.value = true
  errorMsg.value = ''
  try {
    await pairApprove(hostState.value)
    hostState.value = { ...hostState.value, status: 'approved' }
    stopTimers()
    showToast('已允许设备加入同步', 'success')
    emit('paired')
    setTimeout(() => emit('update:open', false), 600)
  } catch (err) {
    errorMsg.value = err instanceof Error ? err.message : '授权失败'
  } finally {
    busy.value = false
  }
}

async function handleReject() {
  if (!hostState.value) return
  busy.value = true
  try {
    await pairReject(hostState.value)
    hostState.value = { ...hostState.value, status: 'rejected' }
    stopTimers()
  } catch {
    /* ignore */
  } finally {
    busy.value = false
  }
}

async function copyCode() {
  if (!hostState.value?.code) return
  try {
    await navigator.clipboard.writeText(hostState.value.code)
    copied.value = true
    showToast('配对码已复制', 'success')
    setTimeout(() => {
      copied.value = false
    }, 1600)
  } catch {
    showToast('复制失败', 'danger')
  }
}

function setInputRef(el: unknown, idx: number) {
  inputRefs.value[idx] = el as HTMLInputElement | null
}

function onDigitInput(idx: number, e: Event) {
  const target = e.target as HTMLInputElement
  const raw = target.value.replace(/\D/g, '')
  if (raw.length > 1) {
    const chars = raw.slice(0, 6).split('')
    for (let i = 0; i < 6; i++) digits.value[i] = chars[i] || ''
    const nextIdx = Math.min(chars.length, 5)
    inputRefs.value[nextIdx]?.focus()
    if (chars.length >= 6) void submitGuestCode()
    return
  }
  digits.value[idx] = raw
  if (raw && idx < 5) {
    inputRefs.value[idx + 1]?.focus()
  }
  if (digits.value.every((d) => d.length === 1)) {
    void submitGuestCode()
  }
}

function onDigitKeydown(idx: number, e: KeyboardEvent) {
  if (e.key === 'Backspace' && !digits.value[idx] && idx > 0) {
    inputRefs.value[idx - 1]?.focus()
  }
}

function onDigitPaste(e: ClipboardEvent) {
  const text = e.clipboardData?.getData('text') || ''
  const clean = text.replace(/\D/g, '').slice(0, 6)
  if (!clean) return
  e.preventDefault()
  for (let i = 0; i < 6; i++) digits.value[i] = clean[i] || ''
  inputRefs.value[Math.min(clean.length - 1, 5)]?.focus()
  if (clean.length === 6) void submitGuestCode()
}

async function submitGuestCode() {
  const code = digits.value.join('')
  if (code.length !== 6) {
    errorMsg.value = '请输入完整的 6 位数字配对码'
    return
  }
  stopTimers()
  busy.value = true
  errorMsg.value = ''
  try {
    const state = await pairClaim(code, effectiveServerUrl.value)
    guestState.value = state
    startTick()
    pollTimer = setInterval(async () => {
      if (!guestState.value || guestState.value.status !== 'waiting') return
      try {
        const next = await pairPollGuest(guestState.value)
        guestState.value = next
        if (next.status === 'approved') {
          stopTimers()
          showToast('已完成设备配对并同步', 'success')
          emit('paired')
          setTimeout(() => emit('update:open', false), 600)
        } else if (next.status === 'rejected' || next.status === 'expired') {
          stopTimers()
        }
      } catch (err) {
        errorMsg.value = err instanceof Error ? err.message : '等待确认失败'
        stopTimers()
      }
    }, 1500)
  } catch (err) {
    errorMsg.value = err instanceof Error ? err.message : '配对码无效或已过期'
  } finally {
    busy.value = false
  }
}

async function enableAndStartHost() {
  busy.value = true
  errorMsg.value = ''
  try {
    await enableNewVault(effectiveServerUrl.value)
    await startHost()
  } catch (err) {
    errorMsg.value = err instanceof Error ? err.message : '开启同步失败'
    busy.value = false
  }
}

function goSyncSettings() {
  emit('update:open', false)
  void router.push({ name: 'settings' })
}

function switchTab(next: 'host' | 'guest') {
  stopTimers()
  errorMsg.value = ''
  hostState.value = null
  guestState.value = null
  tab.value = next
  if (next === 'host' && syncState.enabled) {
    void startHost()
  } else if (next === 'guest') {
    void nextTick(() => inputRefs.value[0]?.focus())
  }
}

watch(
  () => props.open,
  (isOpen) => {
    if (!isOpen) {
      stopTimers()
      hostState.value = null
      guestState.value = null
      errorMsg.value = ''
      return
    }
    const targetTab = props.initialTab
    tab.value = targetTab
    if (props.initialCode) {
      const clean = props.initialCode.replace(/\D/g, '').slice(0, 6)
      for (let i = 0; i < 6; i++) digits.value[i] = clean[i] || ''
    } else {
      digits.value = ['', '', '', '', '', '']
    }
    if (targetTab === 'host') {
      if (syncState.enabled) void startHost()
    } else if (props.initialCode && props.initialCode.replace(/\D/g, '').length === 6) {
      void submitGuestCode()
    } else {
      void nextTick(() => inputRefs.value[0]?.focus())
    }
  },
)

onUnmounted(stopTimers)
</script>

<template>
  <AppDialog
    :open="open"
    title="配对设备"
    description="使用 6 位配对码在多台设备间建立端到端加密同步"
    max-width-class="max-w-lg"
    @update:open="(v) => emit('update:open', v)"
  >
    <div class="p-5 flex flex-col gap-5">
      <!-- 分段切换 -->
      <div class="inline-flex p-0.5 rounded-lg self-start" style="background: var(--bg-hover);">
        <button
          type="button"
          class="px-3 py-1 rounded-md text-xs focus-ring"
          :style="
            tab === 'host'
              ? 'background: var(--bg-card); color: var(--text-primary); box-shadow: 0 1px 2px rgba(0,0,0,0.05); font-weight: 550;'
              : 'color: var(--text-muted);'
          "
          @click="switchTab('host')"
        >
          本机生成配对码
        </button>
        <button
          type="button"
          class="px-3 py-1 rounded-md text-xs focus-ring"
          :style="
            tab === 'guest'
              ? 'background: var(--bg-card); color: var(--text-primary); box-shadow: 0 1px 2px rgba(0,0,0,0.05); font-weight: 550;'
              : 'color: var(--text-muted);'
          "
          @click="switchTab('guest')"
        >
          输入配对码
        </button>
      </div>

      <!-- Host 生成模式 -->
      <div v-if="tab === 'host'" class="flex flex-col gap-4">
        <div
          v-if="!syncState.enabled"
          class="py-6 flex flex-col items-center gap-3 text-center"
        >
          <p class="text-xs m-0" style="color: var(--text-muted);">
            当前尚未开启跨设备同步，开启后将生成 6 位配对码与二维码
          </p>
          <button
            type="button"
            class="btn-primary px-4 py-2 text-sm focus-ring"
            :disabled="busy"
            @click="enableAndStartHost"
          >
            <Loader2 v-if="busy" :size="14" class="animate-spin" />
            <span>{{ busy ? '正在开启…' : '开启同步并生成配对码' }}</span>
          </button>
        </div>

        <div
          v-else-if="busy && !hostState"
          class="py-10 flex items-center justify-center gap-2 text-sm"
          style="color: var(--text-muted);"
        >
          <Loader2 :size="16" class="animate-spin" />
          <span>正在生成配对码…</span>
        </div>

        <!-- 收到对端认领：授权确认态 -->
        <div
          v-else-if="hostState?.status === 'claimed'"
          class="flex flex-col gap-4 py-2"
        >
          <div
            class="p-4 rounded-xl flex items-center gap-3"
            style="background: var(--bg-canvas); border: 1px solid var(--border-subtle);"
          >
            <Smartphone v-if="hostState.guestPlatform === 'mobile'" :size="20" style="color: var(--text-secondary);" />
            <Laptop v-else :size="20" style="color: var(--text-secondary);" />
            <div class="min-w-0 flex-1">
              <div class="text-sm fw-emphasis truncate" style="color: var(--text-primary);">
                {{ hostState.guestDeviceName || '新设备' }} 请求加入同步
              </div>
              <div class="text-xs mt-0.5 flex items-center gap-1.5" style="color: var(--text-muted);">
                <ShieldCheck :size="13" />
                <span>请核对两端校验码：</span>
                <span class="font-mono fw-emphasis tnum" style="color: var(--text-primary);">
                  {{ hostState.sasCode || '----' }}
                </span>
              </div>
            </div>
          </div>

          <div class="flex items-center justify-end gap-2">
            <button type="button" class="btn-secondary px-4 py-2 text-sm focus-ring" :disabled="busy" @click="handleReject">
              <X :size="14" />
              <span>拒绝</span>
            </button>
            <button type="button" class="btn-primary px-4 py-2 text-sm focus-ring" :disabled="busy" @click="handleApprove">
              <Check :size="14" />
              <span>{{ busy ? '授权中…' : '允许同步' }}</span>
            </button>
          </div>
        </div>

        <!-- 等待态：3+3 大数字 + 二维码 -->
        <div
          v-else-if="hostState?.status === 'waiting'"
          class="grid grid-cols-1 sm:grid-cols-[1fr_164px] gap-5 items-center"
        >
          <div class="flex flex-col gap-3">
            <div class="text-xs" style="color: var(--text-muted);">
              在另一台设备的「设置 → 跨设备同步」中输入此配对码
            </div>
            <div class="flex items-center gap-3">
              <span
                class="text-[34px] sm:text-[40px] leading-none font-mono fw-emphasis tnum tracking-wider select-all"
                style="color: var(--text-primary);"
              >
                {{ formattedHostCode }}
              </span>
              <button
                type="button"
                class="btn-secondary p-2 focus-ring shrink-0"
                :aria-label="copied ? '已复制' : '复制配对码'"
                @click="copyCode"
              >
                <Check v-if="copied" :size="14" />
                <Copy v-else :size="14" />
              </button>
            </div>
            <div class="flex flex-col gap-1.5">
              <div class="h-1 rounded-full overflow-hidden" style="background: var(--bg-control);">
                <div
                  class="h-full transition-all duration-1000"
                  :style="{ width: `${remainingPercent}%`, background: 'var(--control-active)' }"
                />
              </div>
              <div class="flex items-center justify-between text-xs tnum" style="color: var(--text-muted);">
                <span>有效时间 {{ remainingLabel }}</span>
                <button type="button" class="btn-ghost px-1.5 py-0.5 text-xs focus-ring" @click="startHost">
                  <RefreshCw :size="12" />
                  <span>刷新</span>
                </button>
              </div>
            </div>
          </div>

          <div class="flex flex-col items-center gap-1.5">
            <div
              class="p-2 rounded-xl"
              style="background: var(--bg-card); border: 1px solid var(--border-subtle);"
            >
              <canvas ref="qrCanvas" class="block w-[148px] h-[148px]" />
            </div>
            <span class="text-xs" style="color: var(--text-muted);">相机或页内「扫码配对」扫描</span>
          </div>
        </div>

        <!-- 授权完成 / 过期 / 拒绝 -->
        <div
          v-else-if="hostState?.status === 'approved'"
          class="py-8 flex flex-col items-center gap-2 text-sm"
          style="color: var(--status-success-fg);"
        >
          <Check :size="22" />
          <span>设备已成功加入同步</span>
        </div>

        <div
          v-else-if="hostState?.status === 'expired' || hostState?.status === 'rejected'"
          class="py-6 flex flex-col items-center gap-3 text-sm"
          style="color: var(--text-secondary);"
        >
          <span>{{ hostState.status === 'rejected' ? '已拒绝该配对请求' : '配对码已过期' }}</span>
          <button type="button" class="btn-secondary px-3.5 py-1.5 text-xs focus-ring" @click="startHost">
            <RefreshCw :size="13" />
            <span>重新生成</span>
          </button>
        </div>
      </div>

      <!-- Guest 输入模式 -->
      <div v-else class="flex flex-col gap-4">
        <div v-if="!guestState && scanning" class="flex flex-col items-center gap-3">
          <div
            class="w-full max-w-[260px] aspect-square rounded-xl overflow-hidden"
            style="background: var(--bg-canvas); border: 1px solid var(--border-subtle);"
          >
            <video
              ref="scanVideoRef"
              playsinline
              autoplay
              muted
              class="w-full h-full object-cover"
            />
          </div>
          <div class="text-xs" style="color: var(--text-muted);">
            对准另一台设备的配对二维码
          </div>
          <button
            type="button"
            class="btn-secondary px-4 py-1.5 text-xs focus-ring"
            @click="stopCamera"
          >
            取消扫码
          </button>
        </div>

        <div v-else-if="!guestState" class="flex flex-col gap-4">
          <div class="text-xs" style="color: var(--text-muted);">
            输入已开启同步设备上显示的 6 位数字配对码，或直接扫码
          </div>
          <div class="flex items-center justify-center gap-2 sm:gap-2.5">
            <input
              v-for="(_, idx) in 6"
              :key="idx"
              :ref="(el) => setInputRef(el, idx)"
              v-model="digits[idx]"
              type="text"
              inputmode="numeric"
              maxlength="6"
              autocomplete="one-time-code"
              class="w-11 h-13 sm:w-12 sm:h-14 text-center text-xl font-mono fw-emphasis tnum rounded-[10px] outline-none focus-ring"
              style="background: var(--bg-canvas); border: 1px solid var(--border-strong); color: var(--text-primary);"
              :aria-label="`配对码第 ${idx + 1} 位`"
              @input="(e) => onDigitInput(idx, e)"
              @keydown="(e) => onDigitKeydown(idx, e)"
              @paste="onDigitPaste"
            />
          </div>
          <div class="flex items-center justify-between gap-2">
            <button
              v-if="canScanCamera"
              type="button"
              class="btn-secondary px-3.5 py-2 text-sm focus-ring"
              :disabled="busy"
              @click="startCameraScan"
            >
              <Camera :size="14" />
              <span>扫码配对</span>
            </button>
            <span v-else />
            <button
              type="button"
              class="btn-primary px-4 py-2 text-sm focus-ring"
              :disabled="busy || digits.join('').length !== 6"
              @click="submitGuestCode"
            >
              <Loader2 v-if="busy" :size="14" class="animate-spin" />
              <span>{{ busy ? '连接中…' : '发起配对' }}</span>
            </button>
          </div>
        </div>

        <div v-else-if="guestState.status === 'waiting'" class="py-5 flex flex-col items-center gap-3 text-center">
          <Loader2 :size="20" class="animate-spin" style="color: var(--text-secondary);" />
          <div class="text-sm fw-emphasis" style="color: var(--text-primary);">
            等待「{{ guestState.hostDeviceName || '原设备' }}」确认…
          </div>
          <div class="text-xs flex items-center gap-1.5" style="color: var(--text-muted);">
            <ShieldCheck :size="13" />
            <span>校验码：</span>
            <span class="font-mono fw-emphasis tnum" style="color: var(--text-primary);">
              {{ guestState.sasCode || '----' }}
            </span>
            <span class="tnum">· {{ remainingLabel }}</span>
          </div>
        </div>

        <div
          v-else-if="guestState.status === 'approved'"
          class="py-8 flex flex-col items-center gap-2 text-sm"
          style="color: var(--status-success-fg);"
        >
          <Check :size="22" />
          <span>配对成功，正在同步数据</span>
        </div>

        <div v-else class="py-6 flex flex-col items-center gap-3 text-sm" style="color: var(--text-secondary);">
          <span>{{ guestState.status === 'rejected' ? '对方已拒绝本次配对请求' : '配对已过期，请重试' }}</span>
          <button
            type="button"
            class="btn-secondary px-3.5 py-1.5 text-xs focus-ring"
            @click="
              () => {
                guestState = null
                digits = ['', '', '', '', '', '']
                nextTick(() => inputRefs[0]?.focus())
              }
            "
          >
            重新输入
          </button>
        </div>
      </div>

      <div
        v-if="errorMsg"
        class="px-3 py-2 rounded-lg text-xs flex items-center gap-2"
        style="background: var(--status-danger-bg); border: 1px solid var(--status-danger-border); color: var(--status-danger-fg);"
      >
        <X :size="13" class="shrink-0" />
        <span>{{ errorMsg }}</span>
      </div>
    </div>
    <template #footer>
      <button type="button" class="btn-ghost px-3 py-1.5 text-xs focus-ring" @click="goSyncSettings">
        同步设置
      </button>
    </template>
  </AppDialog>
</template>
