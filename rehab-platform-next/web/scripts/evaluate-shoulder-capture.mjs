// Replays the exported keypoints locally. No video upload and no model retraining.
import { readFile, stat } from 'node:fs/promises'
import { createObserver } from '../src/motion.ts'
import { isShoulderExercise } from '../src/shoulder.ts'

const file = process.argv[2]
if (!file) throw new Error('用法: node scripts/evaluate-shoulder-capture.mjs <capture.json> [labels.json]')
if ((await stat(file)).size > 50 * 1024 * 1024) throw new Error('验收包不能超过 50 MB')
const capture = JSON.parse(await readFile(file, 'utf8'))
if (!isShoulderExercise(capture.exercise) || !['LEFT', 'RIGHT'].includes(capture.side) || !Array.isArray(capture.frames) || capture.frames.length > 6000) throw new Error('不支持的肩部验收包')
let prior = -1
for (const frame of capture.frames) {
  if (!Number.isFinite(frame.time) || frame.time <= prior || frame.time > 3600 || !Number.isFinite(frame.width) || frame.width < 1 ||
      !Number.isFinite(frame.height) || frame.height < 1 || !Array.isArray(frame.points) || frame.points.length > 33 ||
      !frame.points.every(p => p && [p.x, p.y, p.visibility, p.presence ?? 1].every(Number.isFinite))) throw new Error('帧数据或时间无效')
  prior = frame.time
}
const observer = createObserver(capture.exercise, capture.side, capture.mode === 'target' ? capture.target : null, capture.setup)
for (const frame of capture.frames) observer.push(frame)
const output = { source: capture.source ?? 'local_capture', exercise: capture.exercise, rulesVersion: 'camera-rules-3',
  frames: capture.frames.length, repetitions: observer.repetitions, shoulder: observer.shoulderEvidence,
  validation: { note: '未提供人工标注，不能计算真人准确率。' } }
if (process.argv[3]) {
  const truth = JSON.parse(await readFile(process.argv[3], 'utf8'))
  const counts = { truePositive: 0, falsePositive: 0, falseNegative: 0, trueNegative: 0, abstained: 0, expectedDeviation: 0 }
  for (const label of truth.checks ?? []) {
    if (!['elbow','trunk','shift'].includes(label.metric) || !Number.isInteger(label.repetition) || label.repetition < 1 || typeof label.value !== 'boolean') throw new Error('人工标签格式无效')
    const predicted = observer.shoulderEvidence?.repetitions.find(row => row.repetition === label.repetition)?.checks[label.metric]
    if (!label.value) counts.expectedDeviation++
    if (predicted == null) counts.abstained++
    else if (!label.value && !predicted) counts.truePositive++
    else if (label.value && !predicted) counts.falsePositive++
    else if (!label.value && predicted) counts.falseNegative++
    else counts.trueNegative++
  }
  const expected = truth.expectedRepetitions
  if (expected != null && (!Number.isInteger(expected) || expected < 0)) throw new Error('人工次数标签无效')
  output.validation = { note: '仅表示该独立录制及给定人工标签的对照；偏差为阳性，召回率包含无法判定的已标注偏差。',
    countAbsoluteError: expected == null ? null : Math.abs(observer.repetitions.length - expected), ...counts,
    precision: counts.truePositive + counts.falsePositive ? counts.truePositive / (counts.truePositive + counts.falsePositive) : null,
    recall: counts.expectedDeviation ? counts.truePositive / counts.expectedDeviation : null }
}
console.log(JSON.stringify(output, null, 2))
