import assert from 'node:assert/strict'
import test from 'node:test'
import type { Frame } from '../src/motion.ts'
import { findRepetitionFrame } from '../src/repetition-evidence.ts'

function frame(time: number, visible = true): Frame {
  const points = Array.from({ length: 33 }, () => ({ x: .5, y: .4, visibility: visible ? .9 : .2 }))
  return { time, width: 640, height: 480, poses: 1, points }
}

test('selects an observable frame near the midpoint even when the repetition spans archived chunks', async () => {
  const chunks = [[frame(0), frame(1)], [frame(2), frame(3, false)], [frame(3.1), frame(4.5)], [frame(7)]]
  const result = await findRepetitionFrame(1.5, 4.5, 'RIGHT', async index => ({ chunks: chunks.length, frames: chunks[index]! }))
  assert.equal(result?.time, 3.1)
})

test('never substitutes a frame from outside the selected repetition or a hidden training arm', async () => {
  const frames = [frame(1), frame(2, false), frame(4)]
  assert.equal(await findRepetitionFrame(1.5, 2.5, 'LEFT', async () => ({ chunks: 1, frames })), null)
})
