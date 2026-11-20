import catalog from '../../shared/demonstrations.json' with { type: 'json' }
import { measure, type Exercise, type Frame, type Repetition, type Side } from './motion.ts'
import { compareTrajectory } from './reference.ts'

export type DemoProfile = {
  id: string; version: string; title: string; sourceFile: string; video: string; sha256: string; duration: number
  view: string; equipment: string; setup: string; camera: string; source: string; limitations: string
  reference: { status: string; reason: string; samples: number[]; side?: string; start?: number; end?: number }
}
export type TrajectoryComparison = { repetition: number; difference: number | null; reason: string }
export type DemonstrationEvidence = { id: string; title: string; version: string; sha256: string
  referenceStatus: string; referenceReason: string; referenceStart?: number | null; referenceEnd?: number | null
  referenceModel?: string | null; comparisons: TrajectoryComparison[] }
export function demonstrationFor(exercise: Exercise): DemoProfile | undefined {
  return (catalog as unknown as Partial<Record<Exercise, DemoProfile>>)[exercise]
}
export function compareRepetitions(frames: readonly Frame[], repetitions: readonly Repetition[], exercise: Exercise, side: Side): TrajectoryComparison[] {
  const profile = demonstrationFor(exercise)
  if (!profile) return []
  return repetitions.map((repetition, index) => {
    const unavailable = (reason: string): TrajectoryComparison => ({ repetition: index + 1, difference: null, reason })
    if (profile.reference.status !== 'ready') return unavailable(profile.reference.reason)
    const samples = frames.filter(frame => frame.time >= repetition.start - .001 && frame.time <= repetition.end + .001)
    const values = samples.map(frame => ({ time: frame.time, angle: measure(frame, exercise, side).angle })).filter(sample => sample.angle !== null)
    if (samples.length < 3 || values.length / samples.length < .8 || values.some((sample, i) => i > 0 && sample.time - values[i - 1].time > .8)) {
      return unavailable('本次动作缺少连续可靠的观测，未比较轨迹。')
    }
    const difference = compareTrajectory(values.map(sample => sample.angle!), profile.reference.samples)
    return difference === null ? unavailable('本次可观察的角度变化不足，未比较轨迹。')
      : { repetition: index + 1, difference: Number(difference.toFixed(4)), reason: '同机位、同动作的归一化角度形状差异；幅度和节奏另按个人目标评价。' }
  })
}
