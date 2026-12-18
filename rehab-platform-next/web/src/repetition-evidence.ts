import type { Frame, Side } from './motion.ts'

type FrameChunk = { chunks: number; frames: Frame[] }

export async function findRepetitionFrame(
  start: number,
  end: number,
  side: Side,
  loadChunk: (index: number) => Promise<FrameChunk>,
): Promise<Frame | null> {
  const first = await loadChunk(0)
  const chunks = new Map([[0, first]])
  async function read(index: number) {
    const cached = chunks.get(index)
    if (cached) return cached.frames
    const chunk = await loadChunk(index)
    chunks.set(index, chunk)
    return chunk.frames
  }

  let low = 0
  let high = first.chunks
  while (low < high) {
    const middle = Math.floor((low + high) / 2)
    const frames = await read(middle)
    if ((frames.at(-1)?.time ?? Infinity) < start) low = middle + 1
    else high = middle
  }

  const middleTime = (start + end) / 2
  const joints = side === 'LEFT' ? [11, 13] : [12, 14]
  let nearest: Frame | null = null
  for (let index = low; index < first.chunks; index++) {
    const frames = await read(index)
    if (!frames.length || frames[0]!.time > end) break
    for (const frame of frames) {
      if (frame.time < start || frame.time > end || frame.poses !== 1) continue
      const observable = joints.every(joint => {
        const point = frame.points[joint]
        return point && point.visibility >= .5 && (point.presence ?? 1) >= .5
      })
      if (observable && (!nearest || Math.abs(frame.time - middleTime) < Math.abs(nearest.time - middleTime))) nearest = frame
    }
    if (frames.at(-1)!.time >= end) break
  }
  return nearest
}
