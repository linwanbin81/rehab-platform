<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'
import { cameraError, openVideo, stopVideo } from './camera.ts'
import { FLOWER_MAX_DURATION_MS, initialFlowerGesture, measurePinch, updateFlowerGesture } from './flower-gesture.ts'
import { openHandLandmarker } from './hand.ts'
import { workspaceRequest } from './workspace.ts'

const props = defineProps<{ token: string }>()
const emit = defineEmits<{ settled: [] }>()
type Session = { sessionId: string; cycles: number; durationMs: number; createdAt: string }
type Stage = 'idle' | 'opening' | 'loading' | 'playing' | 'finished'
const stage = ref<Stage>('idle')
const gesture = shallowRef(initialFlowerGesture())
const elapsedSeconds = ref(0)
const sessionId = ref('')
const video = ref<HTMLVideoElement>()
const overlay = ref<HTMLCanvasElement>()
const cameraLive = ref(false)
const seesHand = ref(false)
const error = ref('')
const saving = ref(false)
const saved = ref(false)
const history = ref<Session[]>([])
const historyBusy = ref(false)
const historyError = ref('')
const dates = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'short', timeStyle: 'short' })

let stream: MediaStream | undefined
let attempt: AbortController | undefined
let detector: Awaited<ReturnType<typeof openHandLandmarker>> | undefined
let animationFrame = 0
let startedAt = 0
let durationMs = 0
let lastInference = -Infinity
let lastVideoTime = -1
let lastHand = ''
let mounted = true

const hasUnsaved = computed(() => gesture.value.cycles > 0 && !saved.value)
defineExpose({ hasUnsaved })
const hint = computed(() => {
  if (stage.value === 'opening') return '正在开启摄像头…'
  if (stage.value === 'loading') return '正在加载手部识别…'
  if (stage.value === 'finished') return saved.value ? '本次互动已保存' : '本次互动已结束'
  if (stage.value !== 'playing') return '摄像头尚未开启'
  if (!seesHand.value) return '请将一只手的手掌和指尖完整放在画面中'
  if (gesture.value.phase === 'ready') return '请先分开拇指和食指'
  return gesture.value.phase === 'closed' ? '已捏合，松开手指让花朵打开' : '花朵已打开，请捏合拇指和食指'
})

function stopCamera() {
  attempt?.abort()
  attempt = undefined
  cancelAnimationFrame(animationFrame)
  if (stream && video.value) stopVideo(video.value, stream)
  stream = undefined
  detector?.model.close()
  detector = undefined
  cameraLive.value = false
  seesHand.value = false
}

function finish() {
  if (stage.value === 'playing') {
    durationMs = Math.min(FLOWER_MAX_DURATION_MS, Math.round(performance.now() - startedAt))
    elapsedSeconds.value = Math.floor(durationMs / 1000)
    stage.value = 'finished'
  } else {
    stage.value = 'idle'
  }
  stopCamera()
}

function reset() {
  stopCamera()
  gesture.value = initialFlowerGesture()
  elapsedSeconds.value = 0
  durationMs = 0
  error.value = ''
  saved.value = false
  sessionId.value = ''
  stage.value = 'idle'
  emit('settled')
}

async function start() {
  const feed = video.value
  if (!feed || stage.value !== 'idle') return
  if (!navigator.mediaDevices?.getUserMedia) {
    error.value = '摄像头需要在 localhost 或 HTTPS 页面中使用。'
    return
  }
  reset()
  stage.value = 'opening'
  const current = new AbortController()
  attempt = current
  try {
    const opened = await openVideo(feed, navigator.mediaDevices, '', current.signal)
    if (current.signal.aborted) {
      stopVideo(feed, opened)
      return
    }
    stream = opened
    for (const track of stream.getVideoTracks()) {
      track.addEventListener('ended', () => {
        if (attempt !== current) return
        error.value = '摄像头已断开。'
        finish()
      }, { once: true })
    }
    cameraLive.value = true
    stage.value = 'loading'
    const loaded = await openHandLandmarker(current.signal)
    if (current.signal.aborted) {
      loaded.model.close()
      return
    }
    detector = loaded
    sessionId.value = crypto.randomUUID()
    startedAt = performance.now()
    lastVideoTime = -1
    lastInference = -Infinity
    lastHand = ''
    stage.value = 'playing'
    animationFrame = requestAnimationFrame(detect)
  } catch (cause) {
    if (current.signal.aborted) return
    error.value = stage.value === 'opening' ? cameraError(cause) : '无法启动手部识别，请重新开启摄像头后重试。'
    finish()
  }
}

function detect(now: number) {
  const feed = video.value
  const canvas = overlay.value
  const active = detector
  if (!active || !feed || !canvas) return
  elapsedSeconds.value = Math.floor((now - startedAt) / 1000)
  if (now - startedAt >= FLOWER_MAX_DURATION_MS) {
    finish()
    return
  }
  try {
    if (now - lastInference >= 50 && feed.readyState >= 2 && feed.currentTime !== lastVideoTime) {
      const result = active.model.detectForVideo(feed, now)
      lastVideoTime = feed.currentTime
      lastInference = now
      const ratio = measurePinch(result.landmarks, feed.videoWidth, feed.videoHeight)
      const hand = ratio === null ? '' : result.handedness[0]?.[0]?.categoryName ?? ''
      if (lastHand && hand && hand !== lastHand) gesture.value = updateFlowerGesture(gesture.value, null, now)
      lastHand = hand
      gesture.value = updateFlowerGesture(gesture.value, ratio, now)
      seesHand.value = ratio !== null
      if (canvas.width !== feed.videoWidth) canvas.width = feed.videoWidth
      if (canvas.height !== feed.videoHeight) canvas.height = feed.videoHeight
      const context = canvas.getContext('2d')
      if (context) {
        context.clearRect(0, 0, canvas.width, canvas.height)
        const points = seesHand.value ? result.landmarks[0] : undefined
        if (points) {
          context.strokeStyle = '#a9ffcc'
          context.lineWidth = Math.max(2, canvas.width * .004)
          context.lineCap = 'round'
          context.beginPath()
          for (const { start, end } of active.connections) {
            const a = points[start], b = points[end]
            if (!a || !b) continue
            context.moveTo(a.x * canvas.width, a.y * canvas.height)
            context.lineTo(b.x * canvas.width, b.y * canvas.height)
          }
          context.stroke()
        }
      }
    } else if (seesHand.value && now - lastInference > 300) {
      seesHand.value = false
      gesture.value = updateFlowerGesture(gesture.value, null, now)
      canvas.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height)
    }
  } catch {
    error.value = '手部识别已中断，请结束后重试。'
    finish()
    return
  }
  animationFrame = requestAnimationFrame(detect)
}

async function loadHistory() {
  historyBusy.value = true
  historyError.value = ''
  try {
    history.value = await workspaceRequest<Session[]>('/flower-sessions', props.token)
  } catch (cause) {
    historyError.value = (cause as Error).message
  } finally {
    historyBusy.value = false
  }
}

async function save() {
  if (stage.value !== 'finished' || !hasUnsaved.value || saving.value) return
  saving.value = true
  error.value = ''
  try {
    await workspaceRequest<Session>(`/flower-sessions/${sessionId.value}`, props.token, 'PUT', {
      cycles: gesture.value.cycles, durationMs,
    })
    saved.value = true
    if (mounted) {
      emit('settled')
      await loadHistory()
    }
  } catch (cause) {
    error.value = (cause as Error).message
  } finally {
    saving.value = false
  }
}

function handleVisibility() {
  if (document.hidden && attempt) finish()
}

onMounted(() => {
  void loadHistory()
  document.addEventListener('visibilitychange', handleVisibility)
})
onBeforeUnmount(() => {
  mounted = false
  document.removeEventListener('visibilitychange', handleVisibility)
  stopCamera()
})
</script>

<template>
  <section class="flower-panel" aria-labelledby="flower-heading">
    <header class="flower-header">
      <h2 id="flower-heading">手势花园</h2>
      <p>捏合拇指与食指让花朵闭合，再松开让它绽放。完成一次开合计 1 次。</p>
    </header>

    <div class="flower-grid">
      <section class="card flower-card">
        <div class="flower-card-heading"><h3>手势画面</h3><span class="indicator" :data-state="cameraLive ? 'streaming' : 'idle'">{{ cameraLive ? '摄像头已开启' : '摄像头已关闭' }}</span></div>
        <div class="flower-view">
          <video v-show="cameraLive" ref="video" autoplay playsinline muted aria-label="手势摄像头" />
          <canvas v-show="cameraLive" ref="overlay" aria-hidden="true" />
          <p v-if="!cameraLive">开启摄像头后，将一只手放在画面中央。</p>
        </div>
      </section>

      <section class="flower-bed" aria-label="花朵和互动进度">
        <div class="flower-art" :data-closed="gesture.phase === 'closed'" aria-hidden="true">
          <div class="flower-stem"></div>
          <div class="flower-bloom">
            <span v-for="angle in [0, 60, 120, 180, 240, 300]" :key="angle" class="flower-petal" :style="{ '--angle': angle + 'deg' }"></span>
            <span class="flower-center"></span>
          </div>
        </div>
        <dl class="flower-metrics">
          <div><dt>完成开合</dt><dd data-testid="flower-cycles">{{ gesture.cycles }} 次</dd></div>
          <div><dt>互动时长</dt><dd>{{ elapsedSeconds }} 秒</dd></div>
        </dl>
      </section>
    </div>

    <div class="flower-controls">
      <p class="flower-hint" data-testid="flower-hint" role="status">{{ hint }}</p>
      <div class="actions">
        <button v-if="stage === 'idle'" class="primary" type="button" @click="start">开启摄像头</button>
        <button v-else-if="stage === 'opening' || stage === 'loading'" class="secondary" type="button" @click="finish">取消</button>
        <button v-else-if="stage === 'playing'" class="primary" type="button" @click="finish">结束互动</button>
        <template v-else>
          <button v-if="hasUnsaved" class="primary" type="button" :disabled="saving" @click="save">{{ saving ? '保存中…' : '保存本次互动' }}</button>
          <button class="secondary" type="button" :disabled="saving" @click="reset">{{ hasUnsaved ? '放弃本次记录' : '再玩一次' }}</button>
        </template>
      </div>
      <p v-if="error" class="callout error" role="alert">{{ error }}</p>
    </div>

    <section class="flower-history">
      <h3>最近互动</h3>
      <p v-if="historyBusy" class="muted" role="status">正在读取互动记录…</p>
      <p v-else-if="historyError" class="callout error" role="alert">
        {{ historyError }} <button class="secondary small" type="button" @click="loadHistory">重试</button>
      </p>
      <p v-else-if="!history.length" class="muted">暂无已保存的互动。</p>
      <ul v-else>
        <li v-for="record in history" :key="record.sessionId">
          <time :datetime="record.createdAt">{{ dates.format(new Date(record.createdAt)) }}</time>
          <strong>{{ record.cycles }} 次</strong>
          <span>{{ (record.durationMs / 1000).toFixed(1) }} 秒</span>
        </li>
      </ul>
    </section>
  </section>
</template>

<style scoped>
.flower-header { margin: 0 0 var(--space-5); }
.flower-header h2 { color: var(--green); font: 650 var(--text-title)/1.25 var(--serif); }
.flower-header p { margin: 5px 0 0; color: var(--muted); }
.flower-grid { display: grid; grid-template-columns: minmax(0, 1.75fr) minmax(230px, 1fr); gap: var(--space-4); }
.flower-card, .flower-bed { display: flex; flex-direction: column; }
.flower-card { padding: 0; overflow: hidden; }
.flower-card-heading { display: flex; justify-content: space-between; align-items: center; gap: var(--space-2); padding: var(--space-3) var(--space-4); }
.flower-view { position: relative; display: grid; aspect-ratio: 16 / 9; min-height: 135px; place-items: center; overflow: hidden; background: var(--media-bg); color: var(--on-media); }
.flower-view p { max-width: 24ch; margin: 16px; text-align: center; font-size: 14px; }
.flower-view video, .flower-view canvas { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; transform: scaleX(-1); }
.flower-view canvas { pointer-events: none; }
.flower-controls { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--space-3); margin-top: var(--space-3); padding: var(--space-3) var(--space-4); background: var(--glass-light), var(--glass-dense); border: 1px solid var(--glass-rim); border-radius: var(--radius-panel); box-shadow: var(--glass-shadow); }
.flower-controls .callout { flex-basis: 100%; margin: 0; }
.flower-hint { margin: 0; font-weight: 650; color: var(--green); }
.flower-bed { padding: var(--space-4); background: linear-gradient(155deg, var(--glass-dense), var(--sky)); border: 1px solid var(--glass-rim); border-radius: var(--radius-panel); box-shadow: var(--glass-shadow); }
.flower-art { display: grid; position: relative; flex: 1; min-height: 220px; place-items: center; }
.flower-bloom { display: grid; position: relative; z-index: 1; place-items: center; margin-bottom: 55px; }
.flower-petal { position: absolute; width: 34px; height: 66px; border-radius: 55% 55% 43% 43%; background: #a86161; transform-origin: bottom center; transform: translateY(-32px) rotate(var(--angle)) translateY(-9px); transition: transform .24s ease; }
.flower-art[data-closed="true"] .flower-petal { transform: translateY(-32px) rotate(var(--angle)) scale(.66, .53); }
.flower-center { position: absolute; width: 34px; aspect-ratio: 1; border-radius: 50%; background: #e2b45d; }
.flower-stem { position: absolute; top: calc(50% - 23px); bottom: 9px; left: calc(50% - 3px); width: 6px; border-radius: 10px; background: #598867; }
.flower-stem::after { content: ''; position: absolute; left: 0; bottom: 14px; width: 51px; height: 25px; border-radius: 90% 5% 90% 5%; background: #82a875; transform: rotate(-15deg); }
.flower-metrics { display: flex; flex-wrap: wrap; gap: 26px; padding: 12px 0 0; border-top: 1px solid #cfddd1; margin: 0; }
.flower-metrics dt { font-size: 13px; color: var(--muted); }
.flower-metrics dd { margin: 3px 0 0; color: #173e32; font-size: 23px; font-weight: 700; font-variant-numeric: tabular-nums; }
.flower-history { margin-top: var(--space-6); border-top: 1px solid var(--line); padding-top: var(--space-4); }
.flower-history ul { padding: 0; margin: 10px 0 0; list-style: none; }
.flower-history li { display: grid; grid-template-columns: 1fr minmax(60px, .4fr) minmax(60px, .4fr); gap: 8px; padding: 8px 0; border-top: 1px solid var(--line); }
.flower-history time { color: var(--muted); }
@media (max-width: 820px) {
  .flower-grid { grid-template-columns: minmax(0, 1fr); }
  .flower-bed { display: grid; grid-template-columns: minmax(0, 1fr) 92px; align-items: center; padding-block: 0; }
  .flower-art { grid-area: 1 / 2 / 2 / 3; min-height: 88px; }
  .flower-bloom { transform: scale(.52); margin-bottom: 22px; }
  .flower-stem { top: calc(50% - 6px); bottom: 7px; width: 4px; }
  .flower-stem::after { width: 25px; height: 13px; bottom: 9px; }
  .flower-metrics { gap: 12px; border: 0; padding: 0; }
  .flower-controls .actions { width: 100%; }
  .flower-controls .primary { flex: 1; }
}
@media (prefers-reduced-motion: reduce) { .flower-petal { transition: none; } }
</style>
