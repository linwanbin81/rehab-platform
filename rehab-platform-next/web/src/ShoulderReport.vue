<script setup lang="ts">
import type { ShoulderEvidence } from './shoulder.ts'
const props = defineProps<{ evidence: ShoulderEvidence }>()
const titles = { not_configured: '未配置姿态容差', unobservable: '部分姿态无法判断', deviation: '存在具体姿态偏差', meets_checked: '符合已配置姿态要求' }
const label = (value: boolean | null) => value === null ? '未评价' : value ? '符合配置' : '存在偏差'
const number = (value: number | null, unit = '°') => value === null ? '无法观察' : value.toFixed(1) + unit
const columnLabels = ['观测值', '计划容差', '可靠覆盖', '分项结论', '证据时点']

function measurements(row: ShoulderEvidence['repetitions'][number]) {
  const target = props.evidence.target
  const entries = [
    { key: 'elbow', name: '肘屈曲范围', value: number(row.elbowMin) + ' – ' + number(row.elbowMax), limit: target && target.elbowMin + '–' + target.elbowMax + '°' },
    { key: 'trunk', name: '相对起始躯干偏移', value: number(row.trunkMax), limit: target && '≤ ' + target.trunkMax + '°' },
    { key: 'shift', name: '髋部位移 / 躯干长度', value: number(row.shiftMax === null ? null : row.shiftMax * 100, '%'), limit: target && '≤ ' + (target.shiftMax * 100).toFixed(1) + '%' },
  ] as const
  return entries.map(({ key, name, value, limit }) => ({
    name,
    values: [value, limit ?? '未配置', Math.round(row.coverage[key] * 100) + '%',
      label(row.checks[key]), row.evidenceTimes[key] === null ? '—' : row.evidenceTimes[key].toFixed(2) + ' s'],
  }))
}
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
      <div class="report-table-wrap">
        <table class="report-table posture-table" role="table" :aria-label="'第 ' + row.repetition + ' 次动作的姿态指标'">
          <thead role="rowgroup"><tr role="row"><th scope="col">指标</th><th v-for="column in columnLabels" :key="column" scope="col">{{ column }}</th></tr></thead>
          <tbody role="rowgroup">
            <tr v-for="metric in measurements(row)" :key="metric.name" role="row">
              <th scope="row" role="rowheader">{{ metric.name }}</th>
              <td v-for="(value, index) in metric.values" :key="index" role="cell">
                <span class="posture-cell-label" aria-hidden="true">{{ columnLabels[index] }}</span>{{ value }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p v-for="reason in row.reasons" :key="reason" class="muted">{{ reason }}</p>
    </article>
    <details v-if="evidence.calibrations.length"><summary>起始校准依据（{{ evidence.calibrations.length }} 次）</summary>
      <p v-for="(row, i) in evidence.calibrations" :key="i" class="muted">{{ row.time?.toFixed(2) }} s：起始角 {{ row.baseline?.toFixed(1) }}°，抖动 {{ row.noise?.toFixed(2) }}°，起动 / 返回工程阈值 {{ row.startThreshold.toFixed(1) }} / {{ row.returnThreshold.toFixed(1) }}°。</p>
    </details>
  </section>
</template>

<style scoped>
.posture-cell-label { display: none; }
@media (max-width: 650px) {
  .posture-table, .posture-table tbody { display: block; min-width: 0; }
  .posture-table thead { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
  .posture-table tbody tr { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--space-2); padding: var(--space-3) 0; border-top: 1px solid var(--line); }
  .posture-table th, .posture-table td { min-width: 0; padding: 0; border: 0; }
  .posture-table tbody th { grid-column: 1 / -1; color: var(--green); }
  .posture-cell-label { display: block; color: var(--muted); font-size: .8125rem; }
}
</style>
