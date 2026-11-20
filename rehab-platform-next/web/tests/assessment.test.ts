import assert from 'node:assert/strict'
import test from 'node:test'
import { assessmentFor } from '../src/assessment.ts'
import type { Repetition } from '../src/motion.ts'
import type { ShoulderRow } from '../src/shoulder.ts'
const repetition: Repetition = { peak: 70, seconds: 2, holdSeconds: .5, start: 0, end: 2,
  checks: { amplitude: true, tempo: true, hold: true } }
test('observation never claims a movement has met personal targets', () => {
  assert.equal(assessmentFor('observe', repetition).status, 'observation')
})
test('target assessment needs a completed and fully evaluated repetition', () => {
  assert.equal(assessmentFor('target').status, 'pending')
  assert.equal(assessmentFor('target', { ...repetition, checks: { amplitude: null, tempo: null, hold: null } }).status, 'unavailable')
  assert.equal(assessmentFor('target', repetition).status, 'meets_target')
})
test('target deviations identify the failed dimensions rather than a blanket correctness score', () => {
  const result = assessmentFor('target', { ...repetition, checks: { amplitude: false, tempo: false, hold: true } })
  assert.equal(result.status, 'deviation')
  assert.deepEqual(result.problems, ['幅度未符合个人目标', '节奏未符合个人目标'])
})

test('missing posture never upgrades a basic target pass and known failures survive other unknown dimensions', () => {
  const posture: ShoulderRow = { repetition: 1, start: 0, end: 2, status: 'not_configured', elbowMin: 0, elbowMax: 90, trunkMax: null, shiftMax: null,
    checks: { elbow: null, trunk: null, shift: null }, coverage: { elbow: 1, trunk: 0, shift: 0 },
    evidenceTimes: { elbow: 1, trunk: null, shift: null }, reasons: [] }
  assert.equal(assessmentFor('target', repetition, posture).status, 'unavailable')
  posture.status = 'deviation'; posture.checks.elbow = false
  const result = assessmentFor('target', repetition, posture)
  assert.equal(result.status, 'deviation')
  assert.ok(result.problems.includes('肘姿态超出已配置容差'))
  posture.status = 'meets_checked'; posture.checks = { elbow: true, trunk: true, shift: true }
  assert.equal(assessmentFor('target', repetition, posture).status, 'meets_target')
})
