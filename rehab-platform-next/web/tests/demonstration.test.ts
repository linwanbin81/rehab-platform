import assert from 'node:assert/strict'
import test from 'node:test'
import { compareTrajectory } from '../src/reference.ts'
import { compareRepetitions } from '../src/demonstration.ts'
import type { Frame, Point, Repetition } from '../src/motion.ts'

test('trajectory comparison aligns different speeds while keeping amplitude separate', () => {
  const reference = [0, 20, 60, 90, 60, 20, 0]
  const slower = [0, 0, 10, 10, 30, 30, 45, 45, 30, 30, 10, 10, 0, 0]
  assert.ok(compareTrajectory(slower, reference)! < .08)
  assert.ok(compareTrajectory([0, 90, 0, 90, 0, 90, 0], reference)! > .1)
  assert.equal(compareTrajectory([0, 0, 0], reference), null)
  assert.equal(compareTrajectory([0, 1], reference), null)
  assert.equal(compareTrajectory([0, NaN, 5], reference), null)
})

test('reference comparison refuses incompatible views and unreliable sequences', () => {
  const repetition: Repetition = { start: 0, end: 2, peak: 90, seconds: 2, holdSeconds: 0,
    checks: { amplitude: null, tempo: null, hold: null } }
  assert.equal(compareRepetitions([], [repetition], 'pulley_flexion', 'RIGHT')[0].difference, null)
  assert.match(compareRepetitions([], [repetition], 'pulley_flexion', 'RIGHT')[0].reason, /机位/)
  assert.match(compareRepetitions([], [repetition], 'supported_elbow', 'RIGHT')[0].reason, /观测/)
  assert.match(compareRepetitions([], [repetition], 'assisted_abduction', 'RIGHT')[0].reason, /连续可靠/)
  const frames: Frame[] = Array.from({ length: 21 }, (_, i) => {
    const points: Point[] = Array.from({ length: 33 }, () => ({ x: .5, y: .5, visibility: 1 }))
    const angle = Math.sin(Math.PI * i / 20) * Math.PI / 2
    points[12] = { x: .5, y: .3, visibility: 1 }
    points[24] = { x: .5, y: .8, visibility: 1 }
    points[14] = { x: .5 + .1 * Math.sin(angle), y: .3 + .15 * Math.cos(angle), visibility: 1 }
    points[16] = { x: .5 + .2 * Math.sin(angle), y: .3 + .3 * Math.cos(angle), visibility: 1 }
    return { time: i / 10, width: 640, height: 480, poses: 1, points }
  })
  assert.equal(typeof compareRepetitions(frames, [repetition], 'assisted_abduction', 'RIGHT')[0].difference, 'number')
  frames.forEach((frame, i) => { if (i > 4 && i < 17) frame.poses = 0 })
  assert.equal(compareRepetitions(frames, [repetition], 'assisted_abduction', 'RIGHT')[0].difference, null)
})
