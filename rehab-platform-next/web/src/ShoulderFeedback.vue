<script setup lang="ts">
import { computed } from 'vue'
import type { MotionState } from './motion.ts'
import type { ShoulderEvidence } from './shoulder.ts'
import ShoulderReport from './ShoulderReport.vue'
const props = withDefaults(defineProps<{ reading: MotionState | null; evidence?: ShoulderEvidence; confirmed: boolean; locked: boolean; expectedView: 'front' | 'side'; showSetup?: boolean }>(), { showSetup: true })
const emit = defineEmits<{ confirm: [value: boolean] }>()
const features = computed(() => props.reading?.features)
const calibration = computed(() => props.reading?.calibration)
const baseline = computed(() => props.evidence?.calibrations.at(-1))
const trunk = computed(() => features.value?.trunkTilt != null && baseline.value?.trunk != null ? Math.abs(((features.value.trunkTilt - baseline.value.trunk + 540) % 360) - 180) : null)
const shift = computed(() => features.value?.hipX != null && features.value.hipY != null && baseline.value?.hipX != null && baseline.value.hipY != null && baseline.value.length
  ? Math.hypot(features.value.hipX - baseline.value.hipX, features.value.hipY - baseline.value.hipY) / baseline.value.length : null)
const jointLabels = { visible: '可见', low_confidence: '置信度不足', out_of_frame: '出画', missing: '未识别' }
const angle = (value?: number | null) => value == null ? '无法观察' : value.toFixed(1) + '°'
</script>
<template>
  <section class="card shoulder-feedback" aria-label="肩部采集与校准" :data-view="features?.view ?? 'unknown'">
    <h2>肩部采集与起始校准</h2>
    <p>本动作要求<strong>{{ expectedView === 'front' ? '正面机位' : '训练侧侧面机位' }}</strong>。先让必要关节清楚入画，再保持舒适起始姿势。</p>
    <label v-if="showSetup" class="learning-confirm"><input type="checkbox" :checked="confirmed" :disabled="locked" @change="emit('confirm', ($event.target as HTMLInputElement).checked)" />我已按要求摆放摄像头，并确认训练侧</label>
    <p v-if="features?.view === 'suspect'" class="callout error" role="status">机位疑似与要求不符，请调整后再开始；这不是动作错误结论。</p>
    <p v-else class="muted">{{ features?.view === 'consistent' ? '可见参照与要求机位大致相符。' : '当前无法充分自动核对方向，请按说明确认机位。' }} 单摄像头仍可能看不到出平面运动。</p>
    <div class="joint-diagnostics"><span v-for="joint in features?.joints ?? []" :key="joint.name" :data-joint="joint.name" :data-state="joint.status" :class="joint.status === 'visible' ? 'good' : 'attention'">{{ joint.name }}：{{ jointLabels[joint.status] }}</span></div>
    <div class="shoulder-metrics"><p>肩部投影角 <strong>{{ angle(features?.angle) }}</strong></p><p>肘屈曲角 <strong>{{ angle(features?.elbowFlexion) }}</strong></p><p>相对起始躯干偏移 <strong>{{ trunk === null ? '等待校准或可用参照' : angle(trunk) }}</strong></p><p>髋部相对位移 <strong>{{ shift === null ? '等待校准或可用参照' : (shift * 100).toFixed(1) + '% 躯干长度' }}</strong></p></div>
    <p class="muted">腕不可见时可继续显示可靠肩角，肘姿态单独标为无法观察；不同指标不互相冒充。</p>
    <div :data-calibration="calibration?.status ?? 'waiting'" aria-live="polite">
      <p v-if="calibration?.status === 'ready'" class="good">校准完成 · 起始角 {{ calibration.baseline?.toFixed(1) }}° · 抖动 {{ calibration.noise?.toFixed(2) }}°</p>
      <p v-else>{{ calibration?.status === 'calibrating' ? '正在检查起始稳定性' : '开始采集后检查起始稳定性' }} · {{ Math.round((calibration?.progress ?? 0) * 100) }}%</p>
      <progress :value="calibration?.progress ?? 0" max="1" aria-label="起始校准进度"></progress>
      <p v-if="calibration?.status === 'ready'" class="muted">本组起动 / 返回工程阈值 {{ calibration.startThreshold.toFixed(1) }} / {{ calibration.returnThreshold.toFixed(1) }}°，由起始噪声调整，不是临床目标。</p>
    </div>
    <ShoulderReport v-if="evidence" :evidence="evidence" />
  </section>
</template>
