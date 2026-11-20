type FingerPoint = { x: number; y: number }
type GesturePhase = 'ready' | 'open' | 'closed'

export const FLOWER_MAX_DURATION_MS = 30 * 60_000
const STABLE_MS = 150
const MAX_FRAME_GAP_MS = 300

type FlowerGesture = {
  phase: GesturePhase
  cycles: number
  lastFrame: number | null
  pending: { phase: 'open' | 'closed'; since: number } | null
}

export function initialFlowerGesture(): FlowerGesture {
  return { phase: 'ready', cycles: 0, lastFrame: null, pending: null }
}

export function measurePinch(hands: readonly (readonly FingerPoint[])[], width: number, height: number): number | null {
  if (hands.length !== 1 || width <= 0 || height <= 0) return null
  const hand = hands[0]!
  const thumb = hand[4], index = hand[8], indexBase = hand[5], pinkyBase = hand[17]
  const visible = (p: FingerPoint | undefined): p is FingerPoint =>
    !!p && p.x >= .02 && p.x <= .98 && p.y >= .02 && p.y <= .98
  if (!visible(thumb) || !visible(index) || !visible(indexBase) || !visible(pinkyBase)) return null
  const distance = (a: FingerPoint, b: FingerPoint) => Math.hypot((a.x - b.x) * width, (a.y - b.y) * height)
  const palmWidth = distance(indexBase, pinkyBase)
  return palmWidth >= Math.min(width, height) * .035 ? distance(thumb, index) / palmWidth : null
}

export function updateFlowerGesture(previous: FlowerGesture, ratio: number | null, time: number): FlowerGesture {
  if (ratio === null || !Number.isFinite(ratio)) return { ...initialFlowerGesture(), cycles: previous.cycles }

  const gap = previous.lastFrame !== null && time - previous.lastFrame > MAX_FRAME_GAP_MS
  const state = gap ? { ...initialFlowerGesture(), cycles: previous.cycles } : previous
  const phase = state.phase
  // Separate thresholds keep points near the boundary from flipping the flower.
  const next = phase !== 'open' && ratio >= .62 ? 'open' : phase === 'open' && ratio <= .38 ? 'closed' : null
  if (!next) return { ...state, lastFrame: time, pending: null }

  const since = state.pending?.phase === next ? state.pending.since : time
  if (time - since < STABLE_MS) return { ...state, lastFrame: time, pending: { phase: next, since } }
  return {
    phase: next,
    cycles: state.cycles + (phase === 'closed' && next === 'open' ? 1 : 0),
    lastFrame: time,
    pending: null,
  }
}
