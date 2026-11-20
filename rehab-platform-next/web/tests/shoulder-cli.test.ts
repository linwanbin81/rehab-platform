import assert from 'node:assert/strict'
import test from 'node:test'
import { spawnSync } from 'node:child_process'
import { mkdir, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import fixtures from '../../shared/shoulder-fixtures.json' with { type: 'json' }

test('offline replay compares explicit human labels and does not invent accuracy when they are absent', async () => {
  const directory = new URL('../../.runtime/shoulder-cli-test/', import.meta.url)
  await mkdir(directory, { recursive: true })
  const frames = Array.from({ length: 50 }, (_, i) => {
    const frame = structuredClone(fixtures[i >= 14 && i < 30 ? 1 : 0].frame)
    frame.time = i / 10
    if (i < 14 || i >= 30) {
      frame.points[14] = { x: .5, y: 210 / 480, visibility: 1 }
      frame.points[16] = { x: .5, y: 280 / 480, visibility: 1 }
    }
    return frame
  })
  const capture = { source: 'controlled_fixture', exercise: 'assisted_abduction', side: 'RIGHT', mode: 'target',
    target: { angleMin: 60, angleMax: 110, cycleMin: 1, cycleMax: 10, hold: 0, posture: { elbowMin: 0, elbowMax: 30, trunkMax: 8, shiftMax: .1 } },
    setup: { view: 'front', confirmed: true }, frames }
  const captureFile = fileURLToPath(new URL('capture.json', directory)), labelsFile = fileURLToPath(new URL('labels.json', directory))
  await writeFile(captureFile, JSON.stringify(capture))
  await writeFile(labelsFile, JSON.stringify({ expectedRepetitions: 1, checks: [{ repetition: 1, metric: 'elbow', value: false }] }))
  const script = fileURLToPath(new URL('../scripts/evaluate-shoulder-capture.mjs', import.meta.url))
  for (const labeled of [false, true]) {
    const run = spawnSync(process.execPath, [script, captureFile, ...(labeled ? [labelsFile] : [])], { encoding: 'utf8', timeout: 10000, windowsHide: true })
    assert.equal(run.status, 0, run.stderr)
    const result = JSON.parse(run.stdout)
    assert.equal(result.repetitions.length, 1)
    if (labeled) {
      assert.equal(result.validation.countAbsoluteError, 0)
      assert.equal(result.validation.truePositive, 1)
    } else assert.equal(result.validation.precision, undefined)
  }
})
