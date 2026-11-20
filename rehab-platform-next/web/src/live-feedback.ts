import type { Exercise, MotionState, Repetition, Side, Target } from './motion.ts'
import { isShoulderExercise, shoulderRule, type ShoulderEvidence, type ShoulderRow } from './shoulder.ts'
import rules from '../../shared/shoulder-rules.json' with { type: 'json' }

export type LiveFeedback = { key: string; kind: 'instruction' | 'observation' | 'unavailable' | 'deviation' | 'success' | 'paused'
  title: string; detail: string; speech: string | null; highlight: number[] }
export type CoachInput = { stage: 'idle' | 'recording' | 'paused' | 'finished'; mode: 'observe' | 'target'; target: Target | null
  exercise: Exercise; side: Side; time: number; reading: MotionState | null; shoulder?: ShoulderEvidence
  repetitions: readonly Repetition[]; message?: string }
const message = (key: string, kind: LiveFeedback['kind'], title: string, detail: string, speech: string | null = null, highlight: number[] = []): LiveFeedback =>
  ({ key, kind, title, detail, speech, highlight })

function instruction(input: CoachInput) {
  const phase = input.reading?.phase
  if (phase === 'calibrating' || input.reading?.calibration?.status === 'calibrating') return message('calibration', 'instruction', '请保持舒适起始姿势', '正在重新检查起始稳定性，校准完成后再继续动作。')
  const target = input.mode === 'target' ? input.target : null, reading = input.reading
  if (target && target.hold > 0 && reading?.angle != null && reading.holdSeconds != null && reading.angle >= target.angleMin && reading.angle <= target.angleMax && (phase === 'raising' || phase === 'holding' || (phase === 'returning' && reading.holdSeconds > 0))) {
    const satisfied = (reading.longestHoldSeconds ?? 0) >= target.hold
    const remaining = satisfied ? 0 : Math.max(0, target.hold - reading.holdSeconds)
    return message('hold', 'instruction', remaining > 0 ? `请保持，还需 ${Math.ceil(remaining)} 秒` : '本次保持时间已达到设置',
      remaining > 0 ? `当前连续观察到保持 ${reading.holdSeconds.toFixed(1)} 秒，目标 ${target.hold} 秒；遮挡或离开范围会重新计时。` : '请按计划缓慢返回，完整循环后再评价本次动作。')
  }
  const labels = { raising: '正在抬起，按个人计划完成动作', holding: '当前位置暂稳定，按指导者要求继续', returning: '缓慢返回起始位置', ready: '准备好，可以开始下一次动作', unreliable: '请调整机位' }
  return message('phase:' + (phase ?? 'waiting'), input.mode === 'observe' ? 'observation' : 'instruction', labels[phase as keyof typeof labels] ?? '等待可观察的动作',
    input.mode === 'observe' ? '本组仅观察并计数，尚未配置个人目标，不判定动作达标。' : '幅度、节奏和保持在完整返回后评价；当前提示仅针对可观察项目。')
}

function completed(input: CoachInput, repetition: Repetition, number: number): LiveFeedback {
  if (input.mode === 'observe') return message('rep:' + number, 'observation', `第 ${number} 次已记录`, '仅观察模式不判定达标；请按指导者要求继续。', `第${number}次已记录`)
  const target = input.target
  const row: ShoulderRow | undefined = input.shoulder?.repetitions.find(row => row.repetition === number)
  const problems: string[] = []
  if (repetition.checks.amplitude === false) problems.push(target && repetition.peak < target.angleMin ? '幅度未达到本次目标' : '幅度超出本次目标')
  if (repetition.checks.tempo === false) problems.push(target && repetition.seconds < target.cycleMin ? '动作节奏偏快' : '动作节奏偏慢')
  if (repetition.checks.hold === false) problems.push('保持时间不足')
  for (const key of ['elbow', 'trunk', 'shift'] as const) if (row?.checks[key] === false) problems.push({ elbow: '肘姿态超出本组设置', trunk: '躯干偏移超出本组设置', shift: '身体位移超出本组设置' }[key])
  if (problems.length) return message('rep:' + number, 'deviation', `第 ${number} 次：存在具体偏差`, problems.join('；') + '。请按个人计划调整，其他无法观察的项目不能算通过。', `第${number}次，${problems.slice(0,2).join('，')}`)
  const evaluated = !!target && Object.values(repetition.checks).every(value => value === true) && (!isShoulderExercise(input.exercise) || row?.status === 'meets_checked')
  if (!evaluated) return message('rep:' + number, 'unavailable', `第 ${number} 次：部分要求无法判断`, '缺少可靠观测或未配置姿态容差，暂不作整次达标结论。', `第${number}次已记录，部分要求无法判断`)
  return message('rep:' + number, 'success', `第 ${number} 次：符合已检查要求`, '本次符合已配置的可观察要求，继续按个人计划训练。', `第${number}次，符合已检查要求`)
}

function current(input: CoachInput): LiveFeedback {
  const reading = input.reading
  if (!reading || reading.angle === null || reading.phase === 'unreliable') return message('quality:primary', 'unavailable', '当前动作暂无法判断', reading?.reason || '请让训练侧必要关节清楚入画，再继续观察。', '动作暂无法判断，请调整机位')
  const f = reading.features
  if (!f || !isShoulderExercise(input.exercise)) return instruction(input)
  const expectedView = shoulderRule(input.exercise).view
  if (f.view === 'suspect' || !input.shoulder?.setup?.confirmed || input.shoulder.setup.view !== expectedView) return message('quality:view', 'unavailable', '请检查摄像头机位', `本动作要求${expectedView === 'front' ? '正面' : '训练侧侧面'}机位；机位存疑时不判断姿态是否达标。`, '请检查摄像头机位')
  const calibration = reading.calibration
  if (calibration?.status !== 'ready') return instruction(input)
  const baseline = input.shoulder.calibrations.at(-1)
  const currentBaseline = baseline && baseline.time === calibration.time
  const t = input.mode === 'target' ? input.target?.posture : undefined
  const active = ['raising', 'holding', 'returning'].includes(reading.phase)
  const scaleValid = !!currentBaseline && !!baseline.length && !!f.torsoLength && f.torsoLength / baseline.length >= rules.scaleMin && f.torsoLength / baseline.length <= rules.scaleMax
  const trunk = scaleValid && baseline.trunk !== null && f.trunkTilt !== null ? Math.abs(((f.trunkTilt - baseline.trunk + 540) % 360) - 180) : null
  const shift = scaleValid && baseline.hipX !== null && baseline.hipY !== null && f.hipX !== null && f.hipY !== null ? Math.hypot(f.hipX - baseline.hipX, f.hipY - baseline.hipY) / baseline.length! : null
  const [s, e, w, h] = input.side === 'LEFT' ? [11,13,15,23] : [12,14,16,24]
  if (t && active) {
    if (trunk !== null && trunk > t.trunkMax) return message('live:trunk', 'deviation', '躯干偏移超出本组设置', `当前约 ${trunk.toFixed(1)}°，本组上限 ${t.trunkMax}°。请先稳定身体，再按指导者要求继续。`, '躯干偏移超出设置，请先稳定身体', [s,h])
    if (shift !== null && shift > t.shiftMax) return message('live:shift', 'deviation', '身体位移超出本组设置', `当前约为躯干长度的 ${(shift*100).toFixed(1)}%，本组上限 ${(t.shiftMax*100).toFixed(1)}%。请检查站位和身体稳定性。`, '身体位移超出设置，请检查站位', [h])
    if (f.elbowFlexion !== null && (f.elbowFlexion < t.elbowMin || f.elbowFlexion > t.elbowMax)) return message('live:elbow', 'deviation', '肘姿态超出本组设置', `当前肘屈曲约 ${f.elbowFlexion.toFixed(1)}°，本组范围 ${t.elbowMin}–${t.elbowMax}°。请按指导者要求调整肘部姿态。`, '肘姿态超出设置，请按计划调整', [s,e,w])
    if (!currentBaseline || !scaleValid || trunk === null || shift === null) return message('quality:baseline', 'unavailable', '躯干参照暂不可用', '起始参照不足或与摄像头的距离变化较大，躯干偏移和位移暂无法判断；可暂停并重新校准。', '躯干参照暂不可用，请检查位置')
  }
  if (f.elbowFlexion === null) return message('quality:elbow', 'unavailable', '肘姿态暂无法判断', (f.issues.find(issue => /手腕|前臂/.test(issue)) || '训练侧前臂观测不足') + '；肩部角度仍可观察。', '肘姿态暂无法判断，请让手腕清楚入画')
  return instruction(input)
}

export function createLiveCoach() {
  let candidate: { key: string; since: number } | null = null
  let lastTime = -Infinity, seen = 0, summary: LiveFeedback | null = null, summaryUntil = 0
  return {
    update(input: CoachInput): LiveFeedback {
      if (input.stage !== 'recording') {
        candidate = null; summary = null; seen = input.repetitions.length; lastTime = input.time
        if (input.stage === 'paused') return message('paused', 'paused', '已暂停，可以休息或调整姿势', input.message || '视频与动作记录均已暂停，起始姿势稳定后可继续。')
        if (input.stage === 'finished') return message('finished', 'instruction', '本组训练已结束', '请查看保存后的复算报告，休息后再继续。')
        return message('preparation', 'instruction', '准备好再开始跟练', input.message || '开启摄像头并保持舒适起始姿势，等待校准完成。')
      }
      if (input.time - lastTime > rules.maxGap || input.time < lastTime) candidate = null
      lastTime = input.time
      if (input.repetitions.length < seen) { summary = null; seen = 0 }
      if (input.repetitions.length > seen) {
        seen = input.repetitions.length
        summary = completed(input, input.repetitions.at(-1)!, seen); summaryUntil = input.time + 4
      }
      const value = current(input)
      if (value.kind === 'deviation') {
        if (candidate?.key !== value.key) candidate = { key: value.key, since: input.time }
        if (input.time - candidate.since >= .5) return value
      } else candidate = null
      if (value.kind === 'unavailable') return value
      if (summary && input.time <= summaryUntil && input.reading?.phase === 'ready') return summary
      return value.kind === 'deviation' ? instruction(input) : value
    },
  }
}
