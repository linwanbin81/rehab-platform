import assert from 'node:assert/strict'
import test from 'node:test'
import { createVoiceCoach, type SpeechPort } from '../src/speech.ts'
import type { LiveFeedback } from '../src/live-feedback.ts'
const warning: LiveFeedback = { key: 'live:elbow', kind: 'deviation', title: '肘部偏差', detail: '按计划调整', speech: '肘部姿态超出本组设置', highlight: [12,14,16] }
function speech() {
  const spoken: string[] = []; let cancelled = 0, fail: ((reason: string) => void) | undefined
  const port: SpeechPort = { speak(text, onFailure) { spoken.push(text); fail = onFailure }, cancel() { cancelled++ } }
  return { port, spoken, cancelled: () => cancelled, fail: () => fail?.('不可用') }
}
test('voice deduplicates the same warning, has cooldown and never queues obsolete prompts', () => {
  const io = speech(), coach = createVoiceCoach(io.port)
  for (const time of [0,.1,1,2,7]) coach.offer(warning,time)
  assert.equal(io.spoken.length,1)
  coach.offer(warning,8); assert.equal(io.spoken.length,2)
  coach.offer({ ...warning, key: 'live:trunk', speech: '躯干偏移' },9)
  assert.equal(io.spoken.length,2)
  coach.offer({ ...warning, key: 'live:trunk', speech: '躯干偏移' },11)
  assert.equal(io.spoken.length,3)
})
test('muting, pausing, recovery and disposal cancel existing voice without delayed replay', () => {
  const io=speech(), coach=createVoiceCoach(io.port)
  coach.offer(warning,0); coach.stop(); assert.ok(io.cancelled()>0)
  coach.setEnabled(false); coach.offer(warning,20); assert.equal(io.spoken.length,1)
  coach.setEnabled(true); coach.offer(warning,21); assert.equal(io.spoken.length,2)
  coach.offer({ ...warning,key:'guide',kind:'instruction',speech:null,highlight:[] },22)
  assert.ok(io.cancelled()>=2)
  coach.dispose(); coach.offer(warning,40); assert.equal(io.spoken.length,2)
})
test('missing browser speech and speech errors leave text feedback usable', () => {
  createVoiceCoach().offer(warning,0)
  const io=speech(); let problem=''
  const coach=createVoiceCoach(io.port, reason=>{problem=reason})
  coach.offer(warning,0); io.fail(); assert.equal(problem,'不可用')
  coach.offer(warning,20); assert.equal(io.spoken.length,1)
})
