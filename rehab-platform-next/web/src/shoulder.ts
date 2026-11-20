import rules from '../../shared/shoulder-rules.json' with { type: 'json' }
import type { Exercise, Frame, Point, Repetition, Side } from './motion.ts'

export type PostureTarget = { elbowMin: number; elbowMax: number; trunkMax: number; shiftMax: number }
export type CameraSetup = { view: 'front' | 'side'; confirmed: boolean }
export type JointDiagnostic = { name: string; status: 'visible' | 'low_confidence' | 'out_of_frame' | 'missing'; confidence: number | null }
export type ShoulderFeatures = { angle: number | null; elbowFlexion: number | null; trunkTilt: number | null
  hipX: number | null; hipY: number | null; torsoLength: number | null; view: 'consistent' | 'suspect' | 'unknown'
  expectedView: 'front' | 'side'; joints: JointDiagnostic[]; issues: string[] }
export type Calibration = { status: 'waiting' | 'calibrating' | 'ready'; progress: number; baseline: number | null
  noise: number | null; startThreshold: number; returnThreshold: number; time: number | null }
export type ShoulderRow = { repetition: number; start: number; end: number; status: 'not_configured' | 'unobservable' | 'deviation' | 'meets_checked'
  elbowMin: number | null; elbowMax: number | null; trunkMax: number | null; shiftMax: number | null
  coverage: { elbow: number; trunk: number; shift: number }; checks: { elbow: boolean | null; trunk: boolean | null; shift: boolean | null }
  evidenceTimes: { elbow: number | null; trunk: number | null; shift: number | null }; reasons: string[] }
export type ShoulderEvidence = { version: string; expectedView: 'front' | 'side'; setup: CameraSetup | null
  target: PostureTarget | null; calibrations: (Calibration & { trunk: number | null; hipX: number | null; hipY: number | null; length: number | null })[]
  repetitions: ShoulderRow[]; diagnosticCounts: Record<string, number> }
export function isShoulderExercise(exercise: string) { return exercise === 'assisted_abduction' || exercise === 'pulley_flexion' }
export function shoulderRule(exercise: string) { return exercise === 'pulley_flexion' ? rules.pulley_flexion : rules.assisted_abduction }
export function postureValid(value: PostureTarget) {
  return Object.values(value).every(Number.isFinite) && value.elbowMin >= 0 && value.elbowMax <= 180 && value.elbowMin <= value.elbowMax &&
    value.trunkMax >= 0 && value.trunkMax <= 60 && value.shiftMax >= 0 && value.shiftMax <= 1
}
function usable(point?: Point) { return !!point && Math.min(point.visibility, point.presence ?? 1) >= rules.visibility &&
  point.x >= .01 && point.x <= .99 && point.y >= .01 && point.y <= .99 }
function angle(a: number[], b: number[]) { return Math.acos(Math.max(-1, Math.min(1,
  (a[0] * b[0] + a[1] * b[1]) / (Math.hypot(...a) * Math.hypot(...b))))) * 180 / Math.PI }
export function inspectShoulder(frame: Frame, exercise: Exercise, side: Side): ShoulderFeatures {
  const ids = side === 'RIGHT' ? [12, 14, 16, 24] : [11, 13, 15, 23]
  const names = (side === 'RIGHT' ? ['右肩', '右肘', '右手腕', '右髋部'] : ['左肩', '左肘', '左手腕', '左髋部'])
  const single = frame.poses === 1 && frame.points.length === 33
  const joints = ids.map((id, i): JointDiagnostic => {
    const p = single ? frame.points[id] : undefined
    const confidence = p ? Math.min(p.visibility, p.presence ?? 1) : null
    return { name: names[i], confidence, status: !p ? 'missing' : p.x < .01 || p.x > .99 || p.y < .01 || p.y > .99
      ? 'out_of_frame' : !Number.isFinite(confidence) || confidence! < rules.visibility ? 'low_confidence' : 'visible' }
  })
  const issues = joints.filter(j => j.status !== 'visible').map(j => j.name + ({ missing: '未识别', low_confidence: '置信度不足', out_of_frame: '出画', visible: '' })[j.status])
  if (!single) issues.unshift(frame.poses > 1 ? '画面中有多人，暂停评价' : '未可靠识别到单个人体')
  const result: ShoulderFeatures = { angle: null, elbowFlexion: null, trunkTilt: null, hipX: null, hipY: null, torsoLength: null,
    view: 'unknown', expectedView: shoulderRule(exercise).view as 'front' | 'side', joints, issues }
  if (!single) return result
  const [s, e, w, h] = ids.map(id => frame.points[id])
  const vector = (a: Point, b: Point) => [(b.x - a.x) * frame.width, (b.y - a.y) * frame.height]
  const arm = vector(s, e), trunk = vector(s, h), forearm = vector(e, w)
  if (usable(s) && usable(e) && usable(h) && Math.hypot(...arm) >= 12 && Math.hypot(...trunk) >= 20) result.angle = angle(trunk, arm)
  else if ([s, e, h].every(usable)) issues.push('肩部投影过短，请调整机位或距离')
  if (usable(s) && usable(e) && usable(w) && Math.hypot(...arm) >= 12 && Math.hypot(...forearm) >= 10) result.elbowFlexion = angle(arm, forearm)
  else if ([s, e, w].every(usable)) issues.push('前臂投影过短，肘姿态暂不可测')
  if (usable(s) && usable(h) && Math.hypot(...trunk) >= 20) {
    result.trunkTilt = Math.atan2(-trunk[0], trunk[1]) * 180 / Math.PI
    result.hipX = h.x * frame.width; result.hipY = h.y * frame.height; result.torsoLength = Math.hypot(...trunk)
    const other = frame.points[side === 'RIGHT' ? 11 : 12]
    if (usable(other)) {
      const ratio = Math.hypot(...vector(s, other)) / result.torsoLength
      if (ratio >= rules.frontRatioMin) result.view = result.expectedView === 'front' ? 'consistent' : 'suspect'
      else if (ratio <= rules.sideRatioMax) result.view = result.expectedView === 'side' ? 'consistent' : 'suspect'
    }
  }
  if (result.view === 'suspect') issues.push('机位疑似与要求不符，请确认' + (result.expectedView === 'front' ? '正面' : '训练侧侧面') + '拍摄')
  return result
}
const median = (values: (number | null)[]) => {
  const sorted = values.filter((n): n is number => n !== null && Number.isFinite(n)).sort((a, b) => a - b)
  return sorted.length ? (sorted[Math.floor((sorted.length - 1) / 2)] + sorted[Math.floor(sorted.length / 2)]) / 2 : null
}
const angularDistance = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180)

export function createShoulderTracker(exercise: Exercise, side: Side, target?: PostureTarget, setup?: CameraSetup) {
  const evidence: ShoulderEvidence = { version: rules.version, expectedView: shoulderRule(exercise).view as 'front' | 'side', setup: setup ? { ...setup } : null,
    target: target ? { ...target } : null, calibrations: [], repetitions: [], diagnosticCounts: {} }
  const samples: { time: number; features: ShoulderFeatures }[] = []
  let baseline: ShoulderEvidence['calibrations'][number] | null = null
  function sample(frame: Frame) {
    const features = inspectShoulder(frame, exercise, side)
    samples.push({ time: frame.time, features })
    for (const issue of features.issues) evidence.diagnosticCounts[issue] = (evidence.diagnosticCounts[issue] ?? 0) + 1
    return features
  }
  function calibrate(calibration: Calibration) {
    const values = samples.filter(s => s.time >= calibration.time! - 1.2 && s.time <= calibration.time!)
    baseline = { ...calibration, trunk: median(values.map(s => s.features.trunkTilt)), hipX: median(values.map(s => s.features.hipX)),
      hipY: median(values.map(s => s.features.hipY)), length: median(values.map(s => s.features.torsoLength)) }
    evidence.calibrations.push(baseline)
  }
  function finish(rep: Repetition) {
    const rows = samples.filter(s => s.time >= rep.start - .001 && s.time <= rep.end + .001)
    const reasons: string[] = []
    const viewOk = !!setup?.confirmed && setup.view === evidence.expectedView && rows.length > 0 &&
      rows.filter(s => s.features.view === 'suspect').length / rows.length < .2
    if (!viewOk) reasons.push('机位未确认或持续存疑，姿态不作达标判断')
    const metric = (get: (f: ShoulderFeatures) => number | null) => {
      const values = rows.map(s => ({ time: s.time, value: s.features.view === 'suspect' ? null : get(s.features) })).filter((s): s is { time: number; value: number } => s.value !== null && Number.isFinite(s.value))
      const fraction = rows.length ? values.length / rows.length : 0
      const reliable = viewOk && values.length >= 3 && fraction >= rules.coverage && values[0].time - rows[0].time <= rules.maxGap &&
        rows.at(-1)!.time - values.at(-1)!.time <= rules.maxGap && !values.some((s, i) => i > 0 && s.time - values[i - 1].time > rules.maxGap)
      const sorted = [...values].sort((a, b) => a.value - b.value)
      return { coverage: Number(fraction.toFixed(4)), reliable, min: sorted[0], max: sorted.at(-1) }
    }
    const scaleValid = (f: ShoulderFeatures) => baseline?.length && f.torsoLength && f.torsoLength / baseline.length >= rules.scaleMin && f.torsoLength / baseline.length <= rules.scaleMax
    const elbow = metric(f => f.elbowFlexion)
    const trunk = metric(f => baseline?.trunk !== null && baseline && f.trunkTilt !== null && scaleValid(f) ? angularDistance(f.trunkTilt, baseline.trunk) : null)
    const shift = metric(f => baseline && baseline.hipX !== null && baseline.hipY !== null && baseline.length && f.hipX !== null && f.hipY !== null && scaleValid(f)
      ? Math.hypot(f.hipX - baseline.hipX, f.hipY - baseline.hipY) / baseline.length : null)
    const checks = { elbow: target && elbow.reliable ? elbow.min.value >= target.elbowMin && elbow.max!.value <= target.elbowMax : null,
      trunk: target && trunk.reliable ? trunk.max!.value <= target.trunkMax : null,
      shift: target && shift.reliable ? shift.max!.value <= target.shiftMax : null }
    if (!target) reasons.push('未配置姿态容差，数值仅供观察')
    if (!elbow.reliable) reasons.push('肘姿态观测不足或机位不可靠')
    if (!trunk.reliable || !shift.reliable) reasons.push('躯干参照不足、距离变化较大或机位不可靠')
    const anyFailure = Object.values(checks).some(value => value === false)
    const row: ShoulderRow = { repetition: evidence.repetitions.length + 1, start: rep.start, end: rep.end,
      status: !target ? 'not_configured' : anyFailure ? 'deviation' : Object.values(checks).some(value => value === null) ? 'unobservable' : 'meets_checked',
      elbowMin: elbow.min?.value ?? null, elbowMax: elbow.max?.value ?? null, trunkMax: trunk.max?.value ?? null, shiftMax: shift.max?.value ?? null,
      coverage: { elbow: elbow.coverage, trunk: trunk.coverage, shift: shift.coverage }, checks,
      evidenceTimes: { elbow: (target && elbow.min && elbow.min.value < target.elbowMin ? elbow.min : elbow.max)?.time ?? null,
        trunk: trunk.max?.time ?? null, shift: shift.max?.time ?? null }, reasons }
    evidence.repetitions.push(row)
  }
  return { sample, calibrate, finish, reset() { baseline = null }, evidence }
}
