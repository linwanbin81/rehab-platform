<script setup lang="ts">
import type { ShoulderEvidence } from './shoulder.ts'
defineProps<{ evidence: ShoulderEvidence }>()
const titles = { not_configured: '未配置姿态容差', unobservable: '部分姿态无法判断', deviation: '存在具体姿态偏差', meets_checked: '符合已配置姿态要求' }
const label = (value: boolean | null) => value === null ? '未评价' : value ? '符合配置' : '存在偏差'
const number = (value: number | null, unit = '°') => value === null ? '无法观察' : value.toFixed(1) + unit
</script>
<template>
  <section class="reference-feedback" aria-label="肩部专项证据">
    <h3>肩部专项观察与依据</h3>
    <p class="muted">规则 {{ evidence.version }} · 要求{{ evidence.expectedView === 'front' ? '正面' : '训练侧侧面' }}机位。
      单目视角检查只作工程提示，不证明完整三维方向；不测量辅助力量、疼痛或疗效。</p>
    <p v-if="!evidence.target" class="attention">尚未配置姿态容差：显示肘、躯干与位移数值，不将这些项目判为通过。请指导者在目标计划中设置。</p>
    <p v-if="!evidence.repetitions.length" class="muted">尚无可分析的完整循环；没有计数不等于动作错误。</p>
    <article v-for="row in evidence.repetitions" :key="row.repetition" :data-posture-repetition="row.repetition" class="posture-result">
      <h3>第 {{ row.repetition }} 次 · {{ titles[row.status] }}</h3>
      <div class="report-table-wrap"><table class="report-table"><thead><tr><th>指标</th><th>观测值</th><th>计划容差</th><th>可靠覆盖</th><th>分项结论</th><th>证据时点</th></tr></thead><tbody>
        <tr><td>肘屈曲范围</td><td>{{ number(row.elbowMin) }} – {{ number(row.elbowMax) }}</td><td>{{ evidence.target ? evidence.target.elbowMin + '–' + evidence.target.elbowMax + '°' : '未配置' }}</td><td>{{ Math.round(row.coverage.elbow * 100) }}%</td><td>{{ label(row.checks.elbow) }}</td><td>{{ row.evidenceTimes.elbow === null ? '—' : row.evidenceTimes.elbow.toFixed(2) + ' s' }}</td></tr>
        <tr><td>相对起始躯干偏移</td><td>{{ number(row.trunkMax) }}</td><td>{{ evidence.target ? '≤ ' + evidence.target.trunkMax + '°' : '未配置' }}</td><td>{{ Math.round(row.coverage.trunk * 100) }}%</td><td>{{ label(row.checks.trunk) }}</td><td>{{ row.evidenceTimes.trunk === null ? '—' : row.evidenceTimes.trunk.toFixed(2) + ' s' }}</td></tr>
        <tr><td>髋部位移 / 躯干长度</td><td>{{ row.shiftMax === null ? '无法观察' : (row.shiftMax * 100).toFixed(1) + '%' }}</td><td>{{ evidence.target ? '≤ ' + (evidence.target.shiftMax * 100).toFixed(1) + '%' : '未配置' }}</td><td>{{ Math.round(row.coverage.shift * 100) }}%</td><td>{{ label(row.checks.shift) }}</td><td>{{ row.evidenceTimes.shift === null ? '—' : row.evidenceTimes.shift.toFixed(2) + ' s' }}</td></tr>
      </tbody></table></div>
      <p v-for="reason in row.reasons" :key="reason" class="muted">{{ reason }}</p>
    </article>
    <details v-if="evidence.calibrations.length"><summary>起始校准依据（{{ evidence.calibrations.length }} 次）</summary>
      <p v-for="(row, i) in evidence.calibrations" :key="i" class="muted">{{ row.time?.toFixed(2) }} s：起始角 {{ row.baseline?.toFixed(1) }}°，抖动 {{ row.noise?.toFixed(2) }}°，起动 / 返回工程阈值 {{ row.startThreshold.toFixed(1) }} / {{ row.returnThreshold.toFixed(1) }}°。</p>
    </details>
  </section>
</template>
