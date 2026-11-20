import type { Repetition } from './motion.ts'
import type { ShoulderRow } from './shoulder.ts'

export function assessmentFor(mode: 'observe' | 'target', repetition?: Repetition, posture?: ShoulderRow) {
  if (mode === 'observe') return { status: 'observation', title: '仅观察 · 不判定达标', problems: [] as string[],
    message: '本计划只记录次数、角度和过程。需要指导者配置个人幅度、节奏与保持目标后，才能比较是否符合本次任务。' }
  if (!repetition) return { status: 'pending', title: '等待完整动作后评价', problems: [] as string[],
    message: '先完成起始、抬起或屈肘、返回的完整循环，再比较个人目标；未完成动作不会显示达标。' }
  const checks = repetition.checks
  const problems = (['amplitude', 'tempo', 'hold'] as const).filter(key => checks[key] === false).map(key =>
    ({ amplitude: '幅度未符合个人目标', tempo: '节奏未符合个人目标', hold: '保持未符合个人目标' })[key])
  if (posture) for (const key of ['elbow', 'trunk', 'shift'] as const) if (posture.checks[key] === false) problems.push(
    ({ elbow: '肘姿态超出已配置容差', trunk: '躯干偏移超出已配置容差', shift: '身体位移超出已配置容差' })[key])
  if (problems.length) return { status: 'deviation', title: '本次存在目标偏差', problems, message: '已观察到偏差；未能观察的其他项目不能据此算通过，请查看分项证据并由指导者复核。' }
  if (Object.values(checks).some(value => value === null) || (posture && posture.status !== 'meets_checked')) return { status: 'unavailable', title: '部分要求尚无法判断', problems,
    message: '部分指标尚未可靠评价，暂不作整次达标结论。' }
  return { status: 'meets_target', title: posture ? '符合已配置的可观察要求' : '符合本次计划目标', problems,
      message: '本次幅度、节奏和保持符合已配置目标；这是任务比较结果，不代表临床疗效结论。' }
}
