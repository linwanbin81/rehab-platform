import assert from 'node:assert/strict'
import test from 'node:test'
import { createLiveCoach, type CoachInput } from '../src/live-feedback.ts'
import { inspectShoulder, type ShoulderEvidence } from '../src/shoulder.ts'
import { createObserver, type Frame, type Repetition, type Target } from '../src/motion.ts'

function sample(angle = 70, elbow = 0, tilt = 0, shift = 0): Frame {
  const point = (x: number, y: number) => ({ x: x / 640, y: y / 480, visibility: 1 })
  const a = angle * Math.PI / 180, b = (angle + elbow) * Math.PI / 180, t = tilt * Math.PI / 180
  const x = 320 + shift * 200, sx = x + Math.sin(t) * 200, sy = 340 - Math.cos(t) * 200
  const points = Array.from({ length: 33 }, () => point(320, 240))
  points[12] = point(sx, sy); points[24] = point(x, 340); points[11] = point(sx-140, sy)
  points[14] = point(sx+70*Math.sin(a), sy+70*Math.cos(a))
  points[16] = point(sx+70*Math.sin(a)+70*Math.sin(b), sy+70*Math.cos(a)+70*Math.cos(b))
  return { time: 2, width: 640, height: 480, poses: 1, points }
}
const target: Target = { angleMin: 100, angleMax: 130, cycleMin: 2, cycleMax: 8, hold: 1,
  posture: { elbowMin: 0, elbowMax: 30, trunkMax: 8, shiftMax: .1 } }
const calibration = { status: 'ready' as const, progress: 1, baseline: 0, noise: 0, startThreshold: 6, returnThreshold: 3, time: .8 }
const evidence: ShoulderEvidence = { version: 'test', expectedView: 'front', setup: { view: 'front', confirmed: true },
  target: target.posture!, calibrations: [{ ...calibration, trunk: 0, hipX: 320, hipY: 340, length: 200 }], repetitions: [], diagnosticCounts: {} }
function input(frame = sample(), extra: Partial<CoachInput> = {}): CoachInput {
  const features = inspectShoulder(frame, 'assisted_abduction', 'RIGHT')
  return { stage: 'recording', mode: 'target', target, side: 'RIGHT', exercise: 'assisted_abduction', time: 0,
    reading: { angle: features.angle, phase: features.angle === null ? 'unreliable' : 'raising', features, calibration },
    shoulder: evidence, repetitions: [], ...extra }
}
test('a live elbow deviation is debounced, localized and clears when corrected', () => {
  const coach = createLiveCoach(), bad = input(sample(70, 65))
  assert.notEqual(coach.update(bad).kind, 'deviation')
  assert.notEqual(coach.update({ ...bad, time: .3 }).kind, 'deviation')
  const warning = coach.update({ ...bad, time: .6 })
  assert.equal(warning.kind, 'deviation'); assert.match(warning.title, /肘/)
  assert.deepEqual(warning.highlight, [12,14,16])
  assert.notEqual(coach.update(input(sample(), { time: .7 })).kind, 'deviation')
})
test('a visible trunk deviation survives an unavailable wrist without falsely passing that wrist', () => {
  const frame = sample(70, 0, 18); frame.points[16].visibility = .1
  const coach = createLiveCoach(), bad = input(frame)
  coach.update(bad)
  const warning = coach.update({ ...bad, time: .6 })
  assert.equal(warning.kind, 'deviation'); assert.match(warning.title, /躯干/)
  assert.deepEqual(warning.highlight, [12,24])
  const blocked = input(sample()); blocked.reading!.features!.elbowFlexion = null
  assert.equal(coach.update({ ...blocked, time: .7 }).kind, 'unavailable')
})
test('wrong view, missing primary joints, stale baseline and scale changes never become posture verdicts', () => {
  for (const change of ['view','primary','stale','scale'] as const) {
    const bad = input(sample(70, 0, 20))
    if (change === 'view') bad.reading!.features!.view = 'suspect'
    if (change === 'primary') bad.reading!.angle = null
    if (change === 'stale') bad.reading!.calibration = { ...calibration, status: 'calibrating', time: null }
    if (change === 'scale') bad.reading!.features!.torsoLength = 400
    const coach = createLiveCoach(); coach.update(bad)
    const result = coach.update({ ...bad, time: 1 })
    assert.notEqual(result.kind, 'deviation', change)
    assert.notEqual(result.kind, 'success', change)
  }
})
test('observation and missing posture targets cannot produce posture correctness claims', () => {
  for (const extra of [{ mode: 'observe' as const }, { target: { ...target, posture: undefined } }]) {
    const coach = createLiveCoach(), bad = input(sample(70, 70, 20), extra)
    coach.update(bad)
    const value = coach.update({ ...bad, time: 1 })
    assert.notEqual(value.kind, 'deviation'); assert.notEqual(value.kind, 'success')
    assert.deepEqual(value.highlight, [])
  }
})
test('amplitude is not failed mid-raise and a completed repetition gets a distinct summary', () => {
  const coach = createLiveCoach()
  const moving = coach.update(input(sample(60)))
  assert.doesNotMatch(moving.title, /幅度不足|幅度未达到/)
  const rep: Repetition = { start: 1, end: 3, peak: 65, seconds: 2, holdSeconds: .2,
    checks: { amplitude: false, tempo: true, hold: false } }
  const finished = input(sample(), { time: 3, repetitions: [rep] })
  finished.reading!.phase = 'ready'
  const result = coach.update(finished)
  assert.equal(result.kind, 'deviation'); assert.match(result.title, /第 1 次/)
  assert.match(result.detail, /幅度未达到/); assert.match(result.detail, /保持时间不足/)
  assert.deepEqual(result.highlight, [])
})
test('pause invalidates pending warning and old completion is not spoken again on resume', () => {
  const coach = createLiveCoach(), bad = input(sample(70, 70))
  coach.update(bad); assert.equal(coach.update({ ...bad, time: .6 }).kind, 'deviation')
  const paused = coach.update({ ...bad, stage: 'paused', time: 1 })
  assert.equal(paused.kind, 'paused'); assert.equal(paused.speech, null)
  assert.notEqual(coach.update({ ...bad, time: 1.1 }).kind, 'deviation')
})
test('left side and side-view flexion localize the prescribed training side', () => {
  const bad = input(sample(70,70), { side: 'LEFT', exercise: 'pulley_flexion' })
  bad.shoulder = { ...evidence, expectedView: 'side', setup: { view: 'side', confirmed: true } }
  bad.reading!.features = { ...bad.reading!.features!, expectedView: 'side', view: 'consistent' }
  const coach = createLiveCoach(); coach.update(bad)
  assert.deepEqual(coach.update({ ...bad, time: .6 }).highlight, [11,13,15])
})
test('a hold shows remaining observed time without declaring the entire action correct', () => {
  const coach = createLiveCoach(), holding = input(sample(110))
  holding.reading!.phase = 'holding'; holding.reading!.holdSeconds = .3
  assert.match(coach.update(holding).title, /还需 1 秒/)
  holding.reading!.holdSeconds = 1.1
  const reached = coach.update({ ...holding, time: .1 })
  assert.match(reached.title, /保持时间已达到/)
  assert.notEqual(reached.kind, 'success')
})
test('the actual observer can hold after a small dip and the coach keeps its countdown', () => {
  const plan = { ...target, hold: 2 }, observer = createObserver('assisted_abduction','RIGHT',plan,{view:'front',confirmed:true}), coach = createLiveCoach()
  let counted = false, achieved = false
  for (let i=0;i<66;i++) {
    const frame = { ...sample(i<14?0:i<36?110:104), time:i/10 }
    const reading = observer.push(frame)
    const feedback = coach.update(input(frame, { time:i/10, reading, target:plan, shoulder:observer.shoulderEvidence }))
    if (reading.phase === 'returning' && reading.holdSeconds! > 0 && reading.holdSeconds! < 1) {
      assert.match(feedback.title,/还需/); counted = true
    }
    if (reading.phase === 'returning' && reading.holdSeconds! >= 2) {
      assert.match(feedback.title,/保持时间已达到/); achieved = true
    }
  }
  assert.ok(counted && achieved)
})
test('an already completed continuous hold is not demanded again after re-entering the range', () => {
  const coach = createLiveCoach(), holding = input(sample(110))
  holding.reading!.phase = 'holding'; holding.reading!.holdSeconds = .1; holding.reading!.longestHoldSeconds = 1.2
  assert.match(coach.update(holding).title,/保持时间已达到/)
})
