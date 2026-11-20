function normalized(values: readonly number[]) {
  if (values.length < 3 || !values.every(Number.isFinite)) return null
  const min = Math.min(...values), range = Math.max(...values) - min
  if (range < 5) return null
  return Array.from({ length: 32 }, (_, i) => {
    const at = i * (values.length - 1) / 31, lower = Math.floor(at), upper = Math.ceil(at)
    return (values[lower] + (values[upper] - values[lower]) * (at - lower) - min) / range
  })
}

// Shape only: normalizing amplitude and aligning time must not replace target checks.
export function compareTrajectory(observed: readonly number[], reference: readonly number[]): number | null {
  const a = normalized(observed), b = normalized(reference)
  if (!a || !b) return null
  const costs = Array.from({ length: 33 }, () => Array(33).fill(Infinity) as number[])
  const lengths = Array.from({ length: 33 }, () => Array(33).fill(0) as number[])
  costs[0][0] = 0
  for (let i = 1; i <= 32; i++) for (let j = Math.max(1, i - 8); j <= Math.min(32, i + 8); j++) {
    const choices = [[i - 1, j - 1], [i - 1, j], [i, j - 1]]
    const [x, y] = choices.reduce((best, item) => costs[item[0]][item[1]] < costs[best[0]][best[1]] ? item : best)
    costs[i][j] = costs[x][y] + Math.abs(a[i - 1] - b[j - 1])
    lengths[i][j] = lengths[x][y] + 1
  }
  return costs[32][32] / lengths[32][32]
}
