import assert from 'node:assert/strict'
import test from 'node:test'
import { inspectShoulder, type PostureTarget } from '../src/shoulder.ts'
import { createObserver, type Frame, type Point } from '../src/motion.ts'
import fixtures from '../../shared/shoulder-fixtures.json' with { type: 'json' }
import type { Exercise } from '../src/motion.ts'

export function shoulderFrame(time: number, angle = 0, flex = 0, tilt = 0, shift = 0): Frame {
  const point = (x: number, y: number): Point => ({ x: x / 640, y: y / 480, visibility: 1 })
  const points = Array.from({ length: 33 }, () => point(320, 240))
  const radians = angle * Math.PI / 180
  const hipX = 320 + shift * 200, shoulderX = hipX + Math.sin(tilt * Math.PI / 180) * 200
  const shoulderY = 340 - Math.cos(tilt * Math.PI / 180) * 200
  points[12] = point(shoulderX, shoulderY); points[24] = point(hipX, 340)
  points[11] = point(shoulderX - 140, shoulderY)
  points[14] = point(shoulderX + 70 * Math.sin(radians), shoulderY + 70 * Math.cos(radians))
  points[16] = point(shoulderX + 70 * Math.sin(radians) + 70 * Math.sin(radians + flex * Math.PI / 180),
    shoulderY + 70 * Math.cos(radians) + 70 * Math.cos(radians + flex * Math.PI / 180))
  return { time, width: 640, height: 480, poses: 1, points }
}
test('feature geometry matches shared front side left and occlusion fixtures', () => {
  for (const fixture of fixtures) {
    const value = inspectShoulder(fixture.frame, fixture.exercise as Exercise, fixture.side as 'LEFT' | 'RIGHT')
    for (const metric of ['angle','elbowFlexion','trunkTilt'] as const) {
      const expected = fixture.expected[metric]
      if (expected === null) assert.equal(value[metric], null, fixture.name)
      else assert.ok(Math.abs(value[metric]! - expected) < .0001, fixture.name + metric)
    }
    assert.equal(value.view, fixture.expected.view)
  }
})

test('unstable or tiny noisy starting movements do not manufacture repetitions', () => {
  const moving = createObserver('assisted_abduction','RIGHT',null,{view:'front',confirmed:true})
  let state = moving.push(shoulderFrame(0))
  for(let i=1;i<35;i++) state=moving.push(shoulderFrame(i/10, i%2 ? 0 : 25))
  assert.notEqual(state.calibration?.status,'ready')
  assert.equal(moving.repetitions.length,0)
  const still = createObserver('assisted_abduction','RIGHT',null,{view:'front',confirmed:true})
  for(let i=0;i<100;i++) still.push(shoulderFrame(i/10, 2 + Math.sin(i)*.5))
  assert.equal(still.repetitions.length,0)
})

test('after a long gap posture is compared to the new calibrated body position', () => {
  const observer=createObserver('assisted_abduction','RIGHT',{angleMin:60,angleMax:130,cycleMin:1,cycleMax:15,hold:0,
    posture:{elbowMin:0,elbowMax:30,trunkMax:5,shiftMax:.1}},{view:'front',confirmed:true})
  for(let i=0;i<15;i++)observer.push(shoulderFrame(i/10))
  for(let i=35;i<85;i++)observer.push(shoulderFrame(i/10, i>=50&&i<67?90:0,0,15,.2))
  assert.equal(observer.repetitions.length,1)
  assert.equal(observer.shoulderEvidence?.calibrations.length,2)
  assert.equal(observer.shoulderEvidence?.repetitions[0].checks.trunk,true)
  assert.equal(observer.shoulderEvidence?.repetitions[0].checks.shift,true)
})

test('moving through a broad target interval is not a stable hold', () => {
  const observer=createObserver('assisted_abduction','RIGHT',{angleMin:50,angleMax:110,cycleMin:1,cycleMax:30,hold:1},{view:'front',confirmed:true})
  for(let i=0;i<14;i++)observer.push(shoulderFrame(i/10))
  for(let i=14;i<194;i++)observer.push(shoulderFrame(i/10,(i<104?i-14:194-i)))
  for(let i=194;i<210;i++)observer.push(shoulderFrame(i/10))
  assert.equal(observer.repetitions.length,1)
  assert.equal(observer.repetitions[0].checks.hold,false)
})

test('wrist occlusion preserves shoulder angle and explains only the unavailable elbow metric', () => {
  const value = shoulderFrame(0, 90)
  value.points[16].visibility = .1
  const result = inspectShoulder(value, 'assisted_abduction', 'RIGHT')
  assert.ok(Math.abs(result.angle! - 90) < .01)
  assert.equal(result.elbowFlexion, null)
  assert.equal(result.joints.find(j => j.name === '右手腕')?.status, 'low_confidence')
  value.points[24].visibility = .1; value.points[16].visibility = 1
  const noHip = inspectShoulder(value, 'assisted_abduction', 'RIGHT')
  assert.equal(noHip.angle, null)
  assert.ok(Math.abs(noHip.elbowFlexion!) < .01)
})

test('distinct elbow posture is observable even when the shoulder amplitude is identical', () => {
  const a = inspectShoulder(shoulderFrame(0, 90), 'assisted_abduction', 'RIGHT')
  const b = inspectShoulder(shoulderFrame(0, 90, 90), 'assisted_abduction', 'RIGHT')
  assert.equal(a.angle, b.angle)
  assert.ok(Math.abs(a.elbowFlexion!) < .01)
  assert.ok(Math.abs(b.elbowFlexion! - 90) < .01)
  assert.equal(a.view, 'consistent')
  assert.equal(inspectShoulder(shoulderFrame(0), 'pulley_flexion', 'RIGHT').view, 'suspect')
})

test('calibration exposes baseline and thresholds, counts small controlled movement and preserves posture deviations', () => {
  const posture: PostureTarget = { elbowMin: 0, elbowMax: 30, trunkMax: 8, shiftMax: .1 }
  const observer = createObserver('assisted_abduction', 'RIGHT', { angleMin: 6, angleMax: 15, cycleMin: 1, cycleMax: 10, hold: 0, posture }, { view: 'front', confirmed: true })
  let state = observer.push(shoulderFrame(0))
  for (let i = 1; i < 14; i++) state = observer.push(shoulderFrame(i / 10))
  assert.equal(state.calibration?.status, 'ready')
  assert.ok(state.calibration!.startThreshold <= 8)
  for (let i = 14; i < 30; i++) observer.push(shoulderFrame(i / 10, 9, 65))
  for (let i = 30; i < 48; i++) observer.push(shoulderFrame(i / 10))
  assert.equal(observer.repetitions.length, 1)
  const result = observer.shoulderEvidence?.repetitions[0]
  assert.equal(result?.checks.elbow, false)
  assert.equal(result?.checks.trunk, true)
  assert.equal(result?.status, 'deviation')
})

test('missing posture observations and absent clinician tolerances never become a pass', () => {
  for (const configured of [true, false]) {
    const posture = configured ? { elbowMin: 0, elbowMax: 30, trunkMax: 8, shiftMax: .1 } : undefined
    const observer = createObserver('assisted_abduction', 'RIGHT', { angleMin: 60, angleMax: 110, cycleMin: 1, cycleMax: 10, hold: 0, posture }, { view: 'front', confirmed: true })
    for (let i = 0; i < 48; i++) {
      const value = shoulderFrame(i / 10, i >= 14 && i < 30 ? 90 : 0)
      if (i >= 14) value.points[16].visibility = 0
      observer.push(value)
    }
    assert.equal(observer.repetitions.length, 1)
    assert.equal(observer.shoulderEvidence?.repetitions[0].checks.elbow, null)
    assert.equal(observer.shoulderEvidence?.repetitions[0].status, configured ? 'unobservable' : 'not_configured')
  }
})

test('a long missing or suspect-view prefix cannot pass just because overall coverage exceeds eighty percent', () => {
  for (const problem of ['wrist_hidden','wrong_view']) {
    const observer=createObserver('assisted_abduction','RIGHT',{angleMin:60,angleMax:110,cycleMin:1,cycleMax:30,hold:0,
      posture:{elbowMin:0,elbowMax:30,trunkMax:8,shiftMax:.1}},{view:'front',confirmed:true})
    for(let i=0;i<135;i++) {
      const prefix=i>=14&&i<33
      const value=shoulderFrame(i/10,i>=14&&i<114?90:0,prefix&&problem==='wrong_view'?65:0)
      if(prefix&&problem==='wrist_hidden')value.points[16].visibility=0
      if(prefix&&problem==='wrong_view')value.points[11].x=value.points[12].x-.005
      observer.push(value)
    }
    assert.equal(observer.repetitions.length,1)
    assert.equal(observer.shoulderEvidence?.repetitions[0].checks.elbow,null,problem)
  }
})
