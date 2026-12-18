<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue'
import AngleTrace from './AngleTrace.vue'
import DemonstrationPanel from './DemonstrationPanel.vue'
import { compareRepetitions, demonstrationFor, type DemonstrationEvidence } from './demonstration.ts'
import type { AngleSample } from './angle-trace.ts'
import { cameraError, openVideo, stopVideo } from './camera.ts'
import { drawPose, openPoseLandmarker } from './pose.ts'
import { createObserver, EXERCISES, measure, resumeOffset, targetValid } from './motion.ts'
import type { Frame, MotionState, Point, Repetition, Target } from './motion.ts'
import { cameraSettings, observationRequest } from './plan-camera.ts'
import { WORKSPACE_TOKEN_KEY, workspaceRequest, nextAssignedSet, type Actor, type CameraAssignment } from './workspace.ts'
import { assessmentFor } from './assessment.ts'
import ShoulderFeedback from './ShoulderFeedback.vue'
import { isShoulderExercise, shoulderRule, type ShoulderEvidence, type CameraSetup } from './shoulder.ts'
import LiveFeedbackPanel from './LiveFeedbackPanel.vue'
import { createLiveCoach, type LiveFeedback } from './live-feedback.ts'
import { browserSpeechPort, createVoiceCoach } from './speech.ts'

type CameraState = 'idle' | 'requesting' | 'streaming' | 'error'
type PoseState = 'idle' | 'loading' | 'ready' | 'error'
type Stage = 'idle' | 'recording' | 'paused' | 'finished'
type Report = { id: number; repetitions: Repetition[]; validFrames: number; totalFrames: number; demonstration?: DemonstrationEvidence; shoulder?: ShoulderEvidence }

const props = defineProps<{ assignment?: CameraAssignment }>()
const emit = defineEmits<{ saved: [id: number]; nextSet: []; reauthenticated: [token: string]; back: [] }>()
const initial = cameraSettings(props.assignment)

const PHASE: Record<MotionState['phase'], string> = {
  calibrating: '请保持起始姿势约一秒', ready: '准备好，可以开始动作',
  raising: '正在抬臂或屈肘', returning: '缓慢返回起始姿势', unreliable: '请调整位置',
  holding: '当前位置暂稳定，保持要求以个人计划为准',
}
const cameraMessages: Record<CameraState, string> = {
  idle: '摄像头未开启', requesting: '正在请求摄像头，请留意浏览器权限提示',
  streaming: '摄像头已开启', error: '摄像头未能开启',
}

const video = ref<HTMLVideoElement | null>(null)
const canvas = ref<HTMLCanvasElement | null>(null)
const camera = ref<CameraState>('idle')
const pose = ref<PoseState>('idle')
const cameraProblem = ref('')
const poseProblem = ref('')
const poses = ref(0)
const devices = ref<MediaDeviceInfo[]>([])
const deviceId = ref('')
const mirror = ref(true)
const exercise = ref(initial.exercise)
const side = ref(initial.side)
const mode = ref(initial.mode)
const target = ref<Target>(initial.target ?? { angleMin: NaN, angleMax: NaN, cycleMin: NaN, cycleMax: NaN, hold: NaN })
const stage = ref<Stage>('idle')
const reading = ref<MotionState | null>(null)
const repetitions = ref<Repetition[]>([])
const totalFrames = ref(0)
const validFrames = ref(0)
const angleSamples = shallowRef<AngleSample[]>([])
const captureLimitReached = ref(false)
const trainMessage = ref('')
const report = ref<Report | null>(null)
const saveProblem = ref('')
const saving = ref(false)
const captureToken = ref(props.assignment?.token ?? '')
const loginRequired = ref(false)
const reauthUsername = ref(props.assignment?.username ?? '')
const reauthPassword = ref('')
const authenticating = ref(false)
const summaryPanel = ref<HTMLElement | null>(null)
const mediaPanel = ref<HTMLElement | null>(null)
const cameraPanel = ref<HTMLElement | null>(null)
const coachPanel = ref<InstanceType<typeof LiveFeedbackPanel>>()
const currentExercise = computed(() => EXERCISES[exercise.value])
const nextSetNumber = computed(() => props.assignment ? nextAssignedSet(props.assignment) : undefined)
const shoulder = shallowRef<ShoulderEvidence>()
const viewConfirmed = ref(false)
const shoulderExercise = computed(() => isShoulderExercise(exercise.value))
const expectedView = computed(() => shoulderRule(exercise.value).view as 'front' | 'side')
const setupReady = computed(() => !shoulderExercise.value || (viewConfirmed.value && reading.value?.angle != null && reading.value.features?.view !== 'suspect'))
const demonstration = computed(() => demonstrationFor(exercise.value))
const demoPanel = ref<InstanceType<typeof DemonstrationPanel>>()
const demoReady = ref(false)
const preparationReady = ref(false)
const starting = ref(false)
const mediaReady = computed(() => !demonstration.value || demoReady.value)
const canStart = computed(() => pose.value === 'ready' && configValid.value && setupReady.value && preparationReady.value && mediaReady.value && !captureLimitReached.value)
const preparationHint = computed(() => {
  if (camera.value !== 'streaming') return '先开启摄像头，确认身体清楚入画。'
  if (pose.value !== 'ready') return poseMessage.value
  if (!configValid.value) return '计划参数暂不可用，请联系指导者。'
  if (shoulderExercise.value && !viewConfirmed.value) return '确认摄像头机位及训练侧。'
  if (!setupReady.value) return reading.value?.reason || '请调整机位，让必要关节清楚入画。'
  if (!preparationReady.value) return '保持舒适起始姿势，正在检查稳定性…'
  if (!mediaReady.value) return '示范视频尚未就绪，请等待或重试。'
  return stage.value === 'paused' ? '姿势已就绪，可以继续跟练。' : '准备完成，开始后示范与采集同时进行。'
})
const trajectory = computed(() => report.value?.demonstration?.comparisons ?? compareRepetitions(frames, repetitions.value, exercise.value, side.value))
const hasUnsaved = computed(() => totalFrames.value > 0 && !report.value)
defineExpose({ hasUnsaved })
const configValid = computed(() => mode.value === 'observe' || targetValid(target.value))
const last = computed(() => repetitions.value.at(-1))
const assessment = computed(() => assessmentFor(mode.value, last.value, shoulder.value?.repetitions.at(-1)))
const angleBand = computed<[number, number] | undefined>(() => mode.value === 'target' && configValid.value
  ? [target.value.angleMin, target.value.angleMax] : undefined)
const resultLabel = (value: boolean | null) => value === null ? '未比较' : value ? '符合目标' : '偏离目标'
const phaseLabel = computed(() => stage.value === 'idle' ? (preparationReady.value ? '准备就绪' : '准备中')
  : stage.value === 'paused' ? '已暂停' : stage.value === 'finished' ? '已结束'
    : reading.value ? PHASE[reading.value.phase] : '校准起始姿势')
const recentChecks = computed(() => last.value ? [
  { label: '幅度', value: last.value.checks.amplitude, measurement: `${last.value.peak.toFixed(1)}°` },
  { label: '节奏', value: last.value.checks.tempo, measurement: `${last.value.seconds.toFixed(1)} 秒` },
  { label: '保持', value: last.value.checks.hold, measurement: last.value.checks.hold === null ? '—' : `${last.value.holdSeconds.toFixed(1)} 秒` },
] : [])
const poseMessage = computed(() => {
  if (pose.value === 'idle') return '姿态识别未启动'
  if (pose.value === 'loading') return '正在加载姿态模型'
  if (pose.value === 'error') return '姿态模型未能运行'
  if (poses.value === 0) return '识别就绪 · 等待人体进入画面'
  if (poses.value > 1) return '识别到多人 · 请只保留训练者'
  return '识别到人体 · 骨架实时叠加'
})

const coach = createLiveCoach()
const liveFeedback = shallowRef<LiveFeedback>({ key: 'preparation', kind: 'instruction', title: '准备好再开始跟练', detail: '开启摄像头并保持舒适起始姿势。', speech: null, highlight: [] })
const speechPort = browserSpeechPort()
const voiceSupported = !!speechPort
const voiceEnabled = ref(voiceSupported && sessionStorage.getItem('rehab.voice.enabled') !== 'false')
const voiceProblem = ref('')
const speaker = createVoiceCoach(speechPort, reason => {
  voiceProblem.value = reason
  // Render the native checkbox's checked change before reverting it on a
  // synchronous API failure; otherwise Vue can coalesce false→true→false.
  void nextTick(() => { if (!disposed) voiceEnabled.value = false })
})
speaker.setEnabled(voiceEnabled.value)
function refreshFeedback(now = performance.now() / 1000) {
  liveFeedback.value = coach.update({ stage: stage.value, mode: mode.value, target: mode.value === 'target' ? target.value : null,
    exercise: exercise.value, side: side.value, time: now, reading: reading.value, shoulder: shoulder.value,
    repetitions: repetitions.value, message: stage.value === 'idle' ? preparationHint.value : stage.value === 'finished' ? saveProblem.value : trainMessage.value })
  if (stage.value === 'recording' && !document.hidden) speaker.offer(liveFeedback.value, now)
  else speaker.stop()
}
watch(voiceEnabled, enabled => {
  sessionStorage.setItem('rehab.voice.enabled', String(enabled))
  if (enabled) voiceProblem.value = ''
  speaker.setEnabled(enabled)
  refreshFeedback()
})
watch([stage, camera, pose, trainMessage, saveProblem], () => refreshFeedback())

let stream: MediaStream | null = null
let detector: Awaited<ReturnType<typeof openPoseLandmarker>> | null = null
let opening: AbortController | null = null
let poseGeneration = 0
let animation = 0
let captureStart = 0
let captureOffset = 0
let captureId = ''
let captureSetup: CameraSetup | undefined
let frames: Frame[] = []
let observer: ReturnType<typeof createObserver> | null = null
let preparationFrames: Frame[] = []
let playAttempt = 0
let disposed = false

function resetPreparation() { preparationFrames = []; preparationReady.value = false }
function prepareFrame(frame: Frame, now: number) {
  reading.value = measure(frame, exercise.value, side.value)
  if (!setupReady.value || !configValid.value || reading.value.angle === null) { resetPreparation(); return }
  const time = now / 1000
  preparationFrames.push({ ...frame, time })
  preparationFrames = preparationFrames.filter(sample => time - sample.time <= 1.2)
  const preview = createObserver(exercise.value, side.value, mode.value === 'target' ? target.value : null,
    shoulderExercise.value ? { view: expectedView.value, confirmed: viewConfirmed.value } : undefined)
  const first = preparationFrames[0].time
  for (const sample of preparationFrames) reading.value = preview.push({ ...sample, time: sample.time - first })
  preparationReady.value = reading.value.phase === 'ready' && preview.repetitions.length === 0
}
function recordFrame(frame: Frame) {
  if (!observer) return
  frames.push(frame)
  totalFrames.value++
  reading.value = observer.push(frame)
  if (observer.shoulderEvidence) shoulder.value = { ...observer.shoulderEvidence }
  angleSamples.value = [...angleSamples.value.filter(sample => frame.time - sample.time <= 20), { time: frame.time, angle: reading.value.angle }]
  if (reading.value.angle !== null) validFrames.value++
  if (repetitions.value.length !== observer.repetitions.length) repetitions.value = [...observer.repetitions]
}
function pauseTraining(message = '') {
  speaker.stop()
  playAttempt++
  starting.value = false
  if (stage.value === 'recording') stage.value = 'paused'
  demoPanel.value?.pause()
  resetPreparation()
  if (message) trainMessage.value = message
}
function nativePlay() {
  if (stage.value === 'paused' && !starting.value) void startTraining()
}
function nativePause() { if (stage.value === 'recording' || starting.value) pauseTraining() }
function videoWaiting() { if (stage.value === 'recording') pauseTraining('示范正在缓冲，本组已暂停；就绪后可继续。') }
function videoFailure() { pauseTraining('示范视频中断，本组已暂停。请重试视频，或结束保存已采集内容。') }
watch(stage, value => { if (value !== 'recording') { demoPanel.value?.pause(); resetPreparation() } })

async function listDevices() {
  if (!navigator.mediaDevices?.enumerateDevices) return
  try {
    devices.value = (await navigator.mediaDevices.enumerateDevices()).filter(device => device.kind === 'videoinput' && device.deviceId)
    if (deviceId.value && !devices.value.some(device => device.deviceId === deviceId.value)) deviceId.value = ''
  } catch { devices.value = [] }
}

function releasePose() {
  poseGeneration++
  cancelAnimationFrame(animation)
  detector?.close()
  detector = null
  poses.value = 0
  pose.value = 'idle'
  const surface = canvas.value
  surface?.getContext('2d')?.clearRect(0, 0, surface.width, surface.height)
}

function releaseCamera() {
  pauseTraining()
  viewConfirmed.value = false
  opening?.abort()
  opening = null
  releasePose()
  if (stream) {
    if (video.value) stopVideo(video.value, stream)
    else stream.getTracks().forEach(track => track.stop())
  }
  stream = null
  camera.value = 'idle'
  reading.value = null
  if (stage.value === 'recording') stage.value = 'paused'
}

async function startCamera() {
  const element = video.value
  if (!element || camera.value === 'requesting' || camera.value === 'streaming') return
  cameraProblem.value = ''
  poseProblem.value = ''
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
    camera.value = 'error'
    cameraProblem.value = '当前页面无法调用摄像头。请直接用 Edge 或 Chrome 打开 http://127.0.0.1:8081，无需使用应用内预览。'
    return
  }

  const request = new AbortController()
  opening = request
  camera.value = 'requesting'
  try {
    const acquired = await openVideo(element, navigator.mediaDevices, deviceId.value, request.signal)
    if (request.signal.aborted) {
      stopVideo(element, acquired)
      return
    }
    stream = acquired
    camera.value = 'streaming'
    for (const track of stream.getVideoTracks()) {
      track.addEventListener('ended', () => {
        if (stream !== acquired) return
        releaseCamera()
        camera.value = 'error'
        cameraProblem.value = '摄像头已断开，已采集的动作仍可保存。重新开启后可继续。'
      }, { once: true })
    }
    // The preview is already playing. A model failure cannot stop the camera.
    void listDevices()
    await startPose()
  } catch (error) {
    if (request.signal.aborted) return
    camera.value = 'error'
    cameraProblem.value = cameraError(error)
    if (error instanceof Error && error.name === 'OverconstrainedError') deviceId.value = ''
  } finally {
    if (opening === request) opening = null
  }
}

async function startPose() {
  if (camera.value !== 'streaming' || pose.value === 'loading') return
  releasePose()
  const generation = poseGeneration
  poseProblem.value = ''
  pose.value = 'loading'
  try {
    const model = await openPoseLandmarker()
    if (generation !== poseGeneration) {
      model.close()
      return
    }
    detector = model
    pose.value = 'ready'
    runFrames()
  } catch (error) {
    if (generation !== poseGeneration) return
    pose.value = 'error'
    poseProblem.value = `姿态识别启动失败，摄像头预览仍可用。${error instanceof Error ? error.message : ''}`
  }
}

function asPoint(point: { x: number; y: number; visibility: number; presence?: number }): Point {
  const rounded = (value: number) => Number(value.toFixed(6))
  return { x: rounded(point.x), y: rounded(point.y), visibility: rounded(point.visibility ?? 0),
    ...(Number.isFinite(point.presence) ? { presence: rounded(point.presence!) } : {}) }
}

function runFrames() {
  let lastFrame = -Infinity
  let lastVideoTime = -1
  function tick(now: number) {
    const element = video.value
    if (!detector || !element || camera.value !== 'streaming') return
    try {
      if (now - lastFrame >= 100 && element.readyState >= 2 && element.currentTime !== lastVideoTime) {
        lastFrame = now
        lastVideoTime = element.currentTime
        const result = detector.detectForVideo(element, now)
        // Use the sampling clock for both preparation and capture. An animation
        // callback timestamp can precede the click/play Promise in the same frame.
        const sampledAt = performance.now()
        poses.value = result.landmarks.length
        const frame: Frame = {
          time: captureStart ? Number(((sampledAt - captureStart) / 1000 + captureOffset).toFixed(4)) : 0,
          width: element.videoWidth, height: element.videoHeight,
          poses: poses.value, points: poses.value === 1 ? result.landmarks[0].map(asPoint) : [],
        }
        if (stage.value === 'recording' && observer && frame.time >= 0) {
          if (frames.length >= 1000 || frame.time >= 3600) {
            stage.value = 'paused'
            captureLimitReached.value = true
            trainMessage.value = '已达到本组采集上限，可以结束并保存结果。'
          } else {
            recordFrame(frame)
          }
        } else if (stage.value === 'idle' || stage.value === 'paused') prepareFrame(frame, sampledAt)
        refreshFeedback(sampledAt / 1000)
        if (canvas.value) drawPose(canvas.value, frame, side.value, stage.value === 'recording' ? liveFeedback.value.highlight : [])
      }
      animation = requestAnimationFrame(tick)
    } catch (error) {
      releasePose()
      if (stage.value === 'recording') stage.value = 'paused'
      pose.value = 'error'
      poseProblem.value = `识别过程中断，摄像头预览仍可用。${error instanceof Error ? error.message : ''}`
    }
  }
  animation = requestAnimationFrame(tick)
}

async function startTraining() {
  if (starting.value || stage.value === 'finished') return
  if (!canStart.value) { demoPanel.value?.pause(); trainMessage.value = preparationHint.value; return }
  const attempt = ++playAttempt
  starting.value = true
  try {
    if (demonstration.value) await demoPanel.value!.play(stage.value === 'idle')
    if (disposed || attempt !== playAttempt) { if (!starting.value && stage.value !== 'recording') demoPanel.value?.pause(); return }
    if (!canStart.value) { demoPanel.value?.pause(); trainMessage.value = preparationHint.value; return }
    const now = performance.now()
    const prepared = [...preparationFrames]
    const first = prepared[0].time, span = prepared.at(-1)!.time - first
    if (frames.length + prepared.length >= 1000) { captureLimitReached.value = true; demoPanel.value?.pause(); return }
    let anchor = 0
    if (stage.value === 'idle') {
      captureStart = now - span * 1000
      captureId = crypto.randomUUID()
      captureSetup = shoulderExercise.value ? { view: expectedView.value, confirmed: viewConfirmed.value } : undefined
      observer = createObserver(exercise.value, side.value, mode.value === 'target' ? { ...target.value } : null, captureSetup)
    } else {
      captureOffset = resumeOffset(frames.at(-1)?.time, (now - captureStart) / 1000, captureOffset)
      anchor = (now - captureStart) / 1000 + captureOffset
      captureOffset += span
      if (anchor + span >= 3600) { captureLimitReached.value = true; demoPanel.value?.pause(); return }
    }
    for (const frame of prepared) recordFrame({ ...frame, time: Number((anchor + frame.time - first).toFixed(4)) })
    trainMessage.value = ''
    stage.value = 'recording'
    resetPreparation()
    await nextTick()
    if (!disposed && attempt === playAttempt && stage.value === 'recording') {
      const focus = window.matchMedia('(max-width: 760px)').matches ? cameraPanel.value : mediaPanel.value
      if (focus) {
        const prompt = coachPanel.value?.$el as HTMLElement | undefined
        focus.style.scrollMarginTop = `${(prompt?.getBoundingClientRect().height ?? 0) + 16}px`
        focus.scrollIntoView({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' })
      }
    }
  } catch (error) {
    if (attempt === playAttempt && !disposed) pauseTraining(error instanceof Error ? error.message : '视频未能开始播放，请重试。')
  } finally { if (attempt === playAttempt) starting.value = false }
}

function clearTraining() {
  pauseTraining()
  stage.value = 'idle'
  reading.value = null
  repetitions.value = []
  validFrames.value = 0
  angleSamples.value = []
  shoulder.value = undefined
  captureSetup = undefined
  totalFrames.value = 0
  captureLimitReached.value = false
  frames = []
  observer = null
  captureStart = 0
  captureOffset = 0
  captureId = ''
  report.value = null
  saveProblem.value = ''
  loginRequired.value = false
  trainMessage.value = ''
}

async function finishTraining() {
  pauseTraining()
  stage.value = 'finished'
  await nextTick()
  summaryPanel.value?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  await saveReport()
}

async function saveReport() {
  if (saving.value || report.value) return
  if (!frames.length) {
    saveProblem.value = '没有采集到帧，未生成训练记录。可以重新开始或检查摄像头。'
    return
  }
  saving.value = true
  saveProblem.value = ''
  try {
    const assignment = props.assignment ? { ...props.assignment, token: captureToken.value } : undefined
    const response = await fetch('/api/v1/observations', {
      ...observationRequest({ exercise: exercise.value, side: side.value, mode: mode.value, target: target.value, ...(captureSetup ? { setup: captureSetup } : {}) }, frames, captureId, assignment),
      signal: AbortSignal.timeout(20_000),
    })
    if (response.status === 401 && assignment) {
      loginRequired.value = true
      saveProblem.value = '登录已失效，采集数据仍保留。请用原训练者账号登录后继续保存。'
      return
    }
    if (!response.ok) throw new Error((await response.json().catch(() => null))?.message ?? `HTTP ${response.status}`)
    const result = await response.json() as Report
    if (!Number.isInteger(result.id) || !Array.isArray(result.repetitions)) throw new Error('服务返回了无效报告')
    report.value = result
    if (result.shoulder) shoulder.value = result.shoulder
    repetitions.value = result.repetitions
    validFrames.value = result.validFrames
    emit('saved', result.id)
  } catch (error) {
    saveProblem.value = `保存失败，采集数据仍保留，可重试。${error instanceof Error ? error.message : ''}`
  } finally { saving.value = false }
}

async function reauthenticate() {
  if (authenticating.value || !props.assignment) return
  authenticating.value = true
  try {
    const result = await workspaceRequest<{ token: string; actor: Actor }>('/workspace/login', undefined, 'POST', {
      username: reauthUsername.value.trim(), password: reauthPassword.value,
    })
    if (result.actor.role !== 'TRAINEE' || (props.assignment.traineeId && result.actor.id !== props.assignment.traineeId)) {
      await workspaceRequest('/workspace/logout', result.token, 'POST').catch(() => undefined)
      throw new Error('请登录本计划所属的训练者账号。')
    }
    captureToken.value = result.token
    sessionStorage.setItem(WORKSPACE_TOKEN_KEY, result.token)
    emit('reauthenticated', result.token)
    reauthPassword.value = ''
    loginRequired.value = false
    await saveReport()
  } catch (error) {
    saveProblem.value = error instanceof Error ? error.message : '重新登录失败，请重试。'
  } finally { authenticating.value = false }
}

const stopOnHidden = () => {
  if (document.hidden) {
    pauseTraining('页面进入后台，本组已暂停。返回并确认姿势后可继续。')
  }
}

const protectUnsaved = (event: BeforeUnloadEvent) => {
  if (frames.length && !report.value) {
    event.preventDefault()
    event.returnValue = ''
  }
}

watch([exercise, side], () => { if (stage.value === 'idle') { reading.value = null; shoulder.value = undefined }; demoReady.value = false; viewConfirmed.value = false; resetPreparation() })
function exportCapture() {
  const blob = new Blob([JSON.stringify({ version: 'shoulder-capture-1', source: 'camera', exercise: exercise.value, side: side.value,
    mode: mode.value, target: mode.value === 'target' ? target.value : null, setup: captureSetup, frames, report: report.value ?? null }, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob), link = document.createElement('a')
  link.href = url; link.download = 'shoulder-capture-' + captureId + '.json'; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000)
}
onMounted(() => {
  void listDevices()
  navigator.mediaDevices?.addEventListener('devicechange', listDevices)
  document.addEventListener('visibilitychange', stopOnHidden)
  window.addEventListener('beforeunload', protectUnsaved)
})
onUnmounted(() => {
  disposed = true
  speaker.dispose()
  pauseTraining()
  navigator.mediaDevices?.removeEventListener('devicechange', listDevices)
  document.removeEventListener('visibilitychange', stopOnHidden)
  window.removeEventListener('beforeunload', protectUnsaved)
  releaseCamera()
})
</script>

<template>
  <main class="workspace follow-workspace" :data-stage="stage" :data-captured-frames="totalFrames">
    <header class="follow-heading">
      <div><p class="eyebrow">{{ assignment?.planTitle ?? '训练计划' }}</p><h1>{{ currentExercise.title }}</h1>
        <p class="session-meta">{{ side === 'RIGHT' ? '右侧' : '左侧' }}<template v-if="assignment"> · 第 {{ assignment.setNumber }} / {{ assignment.item.sets }} 组 · 本组目标 {{ assignment.item.reps }} 次</template> · {{ currentExercise.direction }}</p>
      </div>
      <span class="session-badge" :class="{ active: stage === 'recording' }">{{ stage === 'recording' ? '正在跟练' : stage === 'paused' ? '已暂停' : stage === 'finished' ? '本组结束' : '训练准备' }}</span>
    </header>
    <LiveFeedbackPanel ref="coachPanel" :feedback="liveFeedback" :voice-enabled="voiceEnabled" :voice-supported="voiceSupported" :voice-problem="voiceProblem" @voice="voiceEnabled = $event" />
    <div ref="mediaPanel" class="follow-media">
      <section ref="cameraPanel" class="camera-card camera-primary" aria-label="摄像头训练">
        <div class="camera-title"><h2>我的动作</h2><span class="indicator" data-testid="camera-status" :data-state="camera" aria-live="polite">{{ cameraMessages[camera] }}</span></div>
        <div class="viewport">
          <div class="feed" :class="{ mirror }">
            <video ref="video" data-testid="camera-video" autoplay muted playsinline aria-label="摄像头实时预览"></video>
            <canvas ref="canvas" data-testid="pose-overlay" aria-label="人体关键点骨架"></canvas>
          </div>
          <div v-if="camera === 'streaming'" class="camera-live-stats" aria-label="画面内训练状态">
            <span>完成次数</span>
            <strong>{{ repetitions.length }}<small v-if="assignment"> / {{ assignment.item.reps }} 次</small></strong>
            <span>{{ reading?.angle == null ? '角度暂不可见' : Math.round(reading.angle) + '°' }}</span>
          </div>
          <div v-if="camera !== 'streaming'" class="camera-cover">
            <div class="lens" aria-hidden="true"><span></span></div>
            <p>{{ camera === 'requesting' ? '等待浏览器授权' : '开启摄像头查看实时画面' }}</p>
            <button v-if="camera !== 'requesting'" class="primary" @click="startCamera">开启摄像头</button>
          </div>
        </div>
        <div v-if="camera === 'streaming'" class="camera-phase-note"><span>当前阶段</span><strong>{{ phaseLabel }}</strong></div>
        <div class="camera-toolbar">
          <div class="indicator" data-testid="pose-status" :data-state="pose" :data-pose-count="poses" aria-live="polite">{{ poseMessage }}</div>
          <div class="camera-options">
            <label><input v-model="mirror" type="checkbox" /> 镜像预览</label>
            <button v-if="camera === 'streaming' || camera === 'requesting'" class="secondary small" @click="releaseCamera">{{ camera === 'requesting' ? '取消开启' : '关闭摄像头' }}</button>
          </div>
        </div>
        <div v-if="cameraProblem" class="callout error" role="alert">{{ cameraProblem }}</div>
        <div v-if="poseProblem" class="callout error" role="alert">{{ poseProblem }} <button class="secondary small" @click="startPose">重试识别</button></div>
        <div v-if="devices.length > 1" class="device-field">
          <label for="camera-device">摄像头</label>
          <select id="camera-device" v-model="deviceId" :disabled="camera === 'streaming' || camera === 'requesting'">
            <option value="">系统默认</option>
            <option v-for="(device, index) in devices" :key="device.deviceId" :value="device.deviceId">{{ device.label || `摄像头 ${index + 1}` }}</option>
          </select>
        </div>
        <section v-if="stage === 'idle' || stage === 'paused'" class="preparation-bar" aria-label="训练准备">
          <div><strong>{{ preparationReady ? '起始姿势已就绪' : '训练准备' }}</strong><p>{{ preparationHint }}</p></div>
          <label v-if="shoulderExercise" class="view-confirm"><input v-model="viewConfirmed" type="checkbox" />我已按要求摆放摄像头，并确认训练侧</label>
        </section>
      </section>
      <DemonstrationPanel v-if="demonstration" ref="demoPanel" :key="exercise + side" :profile="demonstration"
        @ready="demoReady = $event" @play="nativePlay" @pause="nativePause" @waiting="videoWaiting" @failure="videoFailure" />
      <section v-else class="camera-card no-demonstration"><h2>动作说明</h2><p>{{ currentExercise.action }}</p><p class="muted">本计划动作暂无示范视频，请按指导者要求练习。</p></section>
    </div>

    <section class="card results" aria-label="训练反馈">
      <h2>动作分项反馈</h2>
      <div class="reference-feedback" aria-label="本次评价依据" :data-assessment="assessment.status">
        <h3 :class="{ good: assessment.status === 'meets_target', attention: assessment.status === 'deviation' }">{{ last && mode === 'target' ? '最近一次完整动作：' : '' }}{{ assessment.title }}</h3>
        <p>{{ assessment.message }}</p>
        <p v-for="problem in assessment.problems" :key="problem" class="attention">{{ problem }}</p>
        <p v-if="mode === 'target'" class="muted">个人目标：幅度 {{ target.angleMin }}–{{ target.angleMax }}°，完整循环 {{ target.cycleMin }}–{{ target.cycleMax }} 秒，连续保持至少 {{ target.hold }} 秒。</p>
        <p class="muted">骨架用于提取可观察的运动。示范轨迹用于参考，不能单独证明动作达标；遮挡或未完成循环时不会判为达标。</p>
      </div>
      <p v-if="trainMessage || reading?.reason" class="callout">{{ trainMessage || reading?.reason }}</p>
      <div v-if="last" class="recent">
        <h3>最近一次动作</h3>
        <div v-for="check in recentChecks" :key="check.label" class="recent-item">
          <strong>{{ check.label }}</strong><span>{{ check.measurement }}</span>
          <span :class="{ good: check.value === true, attention: check.value === false }">{{ resultLabel(check.value) }}</span>
        </div>
      </div>
      <div v-else class="muted">完成从起始姿势抬臂或屈肘，再回到起始位置后计一次。目标比较会分别反馈幅度、节奏和保持。</div>
    </section>

    <details class="session-details">
      <summary>训练要求与详细指标</summary>
      <div class="plan-requirements"><h2>本组要求</h2><p>{{ currentExercise.action }}</p>
        <p>{{ mode === 'observe' ? '仅观察：记录动作，不判定个人目标是否达标。' : '目标比较：按指导者设置的幅度、节奏、保持和姿态要求评价。' }}</p>
        <p v-if="mode === 'target'">幅度 {{ target.angleMin }}–{{ target.angleMax }}° · 循环 {{ target.cycleMin }}–{{ target.cycleMax }} 秒 · 保持 {{ target.hold }} 秒</p>
        <a :href="currentExercise.source" target="_blank" rel="noopener noreferrer">查看动作参考图示 ↗</a>
      </div>
      <ShoulderFeedback v-if="shoulderExercise" :reading="reading" :evidence="shoulder" :confirmed="viewConfirmed" :expected-view="expectedView" :show-setup="false"
        :locked="true" @confirm="viewConfirmed = $event" />
      <AngleTrace v-if="angleSamples.length" :samples="angleSamples" :target="angleBand" />
      <section v-if="demonstration" class="reference-feedback" aria-label="示范轨迹参考">
        <h3>示范轨迹参考</h3><p class="muted">{{ demonstration.reference.reason }} 轨迹只比较形状，个人幅度和原始节奏单独评价。</p>
        <p v-if="!trajectory.length" class="muted">完成一个可观察的动作循环后显示参考结果。</p>
        <p v-for="row in trajectory" :key="row.repetition">第 {{ row.repetition }} 次：{{ row.difference === null ? row.reason : '归一化轨迹差异 ' + row.difference.toFixed(3) + '（仅供观察）' }}</p>
      </section>
    </details>

    <section v-if="stage === 'finished'" ref="summaryPanel" class="card summary" aria-label="本组报告">
      <h2>本组报告</h2>
      <button v-if="frames.length" class="secondary small" @click="exportCapture">导出本组验收数据</button>
      <p>已完成 {{ repetitions.length }} 次 · 可靠观测 {{ validFrames }} / {{ totalFrames }} 帧</p>
      <p v-if="validFrames === 0">本次有效观测不足，请调整机位后重试。</p>
      <p v-else-if="!repetitions.length">本组未观察到完整动作循环。</p>
      <div v-if="repetitions.length" class="report-table-wrap">
        <table class="report-table" aria-label="每次动作结果">
          <thead><tr><th scope="col">次数</th><th scope="col">峰值幅度</th><th scope="col">循环耗时</th><th scope="col">保持</th></tr></thead>
          <tbody>
            <tr v-for="(rep, index) in repetitions" :key="rep.start">
              <th scope="row">{{ index + 1 }}</th>
              <td>{{ rep.peak.toFixed(1) }}°<small>{{ resultLabel(rep.checks.amplitude) }}</small></td>
              <td>{{ rep.seconds.toFixed(1) }} 秒<small>{{ resultLabel(rep.checks.tempo) }}</small></td>
              <td>{{ rep.checks.hold === null ? '—' : `${rep.holdSeconds.toFixed(1)} 秒` }}<small>{{ resultLabel(rep.checks.hold) }}</small></td>
            </tr>
          </tbody>
        </table>
      </div>
      <p v-if="saving" role="status">正在复算并保存…</p>
      <p v-if="report" class="good" role="status">已保存到数据库 · 记录 #{{ report.id }}</p>
      <p v-if="saveProblem" class="callout error" role="alert">{{ saveProblem }}</p>
      <form v-if="loginRequired" class="capture-reauth" aria-label="恢复训练登录" @submit.prevent="reauthenticate">
        <label class="field">用户名<input v-model="reauthUsername" autocomplete="username" required /></label>
        <label class="field">密码<input v-model="reauthPassword" type="password" autocomplete="current-password" required /></label>
        <button class="primary" :disabled="authenticating || saving">登录并重试保存</button>
      </form>
    </section>
    <section v-if="report && assignment" class="card next-step" aria-label="训练后续">
      <div><h2>{{ nextSetNumber ? '本组已保存，准备第 ' + nextSetNumber + ' 组' : '本组已保存，可查看训练报告' }}</h2><p>先按指导者要求休息，准备好后再继续。</p></div>
    </section>
    <div class="follow-controls" aria-label="训练操作">
      <div class="control-status">
        <span v-if="assignment" class="control-stat"><small>组次</small><strong>{{ assignment.setNumber }} / {{ assignment.item.sets }}</strong></span>
        <span class="control-stat"><small>已完成</small><strong>{{ repetitions.length }}<template v-if="assignment"> / {{ assignment.item.reps }}</template> 次</strong></span>
        <span class="control-phase">{{ stage === 'finished' ? (saving ? '正在保存…' : report ? '已保存' : '未保存') : starting ? '启动示范…' : stage === 'recording' ? phaseLabel : stage === 'paused' ? '暂停中' : preparationReady ? '准备就绪' : '等待准备' }}</span>
      </div>
      <div class="actions">
        <button v-if="(stage === 'idle' || stage === 'paused') && !starting" class="primary" :disabled="!canStart" @click="startTraining">{{ stage === 'paused' ? '继续跟练' : '开始跟练' }}</button>
        <button v-if="stage === 'recording' || starting" class="primary" @click="pauseTraining()">暂停跟练</button>
        <button v-if="stage === 'recording' || stage === 'paused'" class="secondary" @click="finishTraining">结束本组</button>
        <button v-if="stage === 'recording' || stage === 'paused'" class="text-button" @click="clearTraining">取消本组</button>
        <button v-if="stage === 'finished' && saveProblem && totalFrames && !loginRequired" class="primary" @click="saveReport">重试保存</button>
        <button v-if="stage === 'finished' && !report" class="secondary" :disabled="saving" @click="clearTraining">重新采集本组</button>
        <template v-if="stage === 'finished' && report && assignment">
          <button v-if="nextSetNumber" class="primary" @click="emit('nextSet')">进入下一组</button>
          <button class="secondary" @click="emit('back')">查看训练报告</button>
        </template>
      </div>
    </div>
    <footer>摄像头画面在本机预览。结束保存时提交关键点。</footer>
  </main>
</template>
