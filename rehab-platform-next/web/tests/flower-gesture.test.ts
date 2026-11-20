import assert from 'node:assert/strict'
import { test } from 'node:test'
import { initialFlowerGesture, measurePinch, updateFlowerGesture } from '../src/flower-gesture.ts'

test('the same pinch relative to palm width is measured at different pixel aspect ratios', () => {
  const points = Array.from({ length: 21 }, () => ({ x: .4, y: .4 }))
  points[17] = { x: .5, y: .4 }
  points[8] = { x: .4, y: .45 }
  assert.equal(measurePinch([points], 500, 1000)?.toFixed(2), '1.00')
  assert.equal(measurePinch([points], 1000, 1000)?.toFixed(2), '0.50')
  assert.equal(measurePinch([points, points], 1000, 1000), null)
  points[4] = { x: .999, y: .4 }
  assert.equal(measurePinch([points], 1000, 1000), null)
})

test('a complete stable release, pinch and release counts exactly once', () => {
  let state = initialFlowerGesture()
  const sample = (ratio: number | null, time: number) => (state = updateFlowerGesture(state, ratio, time))
  sample(.22, 0)
  assert.equal(sample(.22, 160).phase, 'ready')
  sample(.82, 200)
  assert.equal(sample(.82, 360).phase, 'open')
  sample(.22, 410)
  sample(.52, 480)
  assert.equal(sample(.22, 540).phase, 'open')
  assert.equal(sample(.22, 700).phase, 'closed')
  assert.equal(sample(.52, 760).phase, 'closed')
  sample(.82, 810)
  assert.equal(sample(.82, 970).cycles, 1)
  assert.equal(sample(.83, 1100).cycles, 1)
})

test('occlusion or a stalled camera cancels a pending cycle without resetting the count', () => {
  for (const missingFrame of [null, .82]) {
    let state = initialFlowerGesture()
    for (const [ratio, time] of [[.82, 0], [.82, 160], [.22, 200], [.22, 360], [.82, 400], [.82, 560], [.22, 620], [.22, 780]]) {
      state = updateFlowerGesture(state, ratio!, time!)
    }
    assert.equal(state.phase, 'closed')
    state = updateFlowerGesture(state, missingFrame, missingFrame === null ? 820 : 1200)
    state = updateFlowerGesture(state, .82, 1300)
    state = updateFlowerGesture(state, .82, 1460)
    assert.equal(state.phase, 'open')
    assert.equal(state.cycles, 1)
  }
})
