import type { Benchmark, PortfolioArtifact, Snapshot } from './portfolioBuilder'

export interface Reduction {
  metric: string
  before: number
  after: number
  /** 削減率(正の整数 %) */
  percent: number
}

/** 大きいほど良い指標は「削減」を成果にしない */
const higherIsBetter = /fps|hz|ppd|score|点|率|解像度|fov/i

/** Before から After へ最も大きく減ったコスト系の指標 */
export function bestReduction(
  before: Readonly<Record<string, number>>,
  after: Readonly<Record<string, number>>,
): Reduction | null {
  let best: Reduction | null = null
  for (const [metric, start] of Object.entries(before)) {
    const end = after[metric]
    if (higherIsBetter.test(metric) || !(start > 0) || !Number.isFinite(end) || end < 0 || end >= start) continue
    const percent = Math.round((100 * (start - end)) / start)
    if (percent > 0 && (!best || percent > best.percent)) best = { metric, before: start, after: end, percent }
  }
  return best
}

export type Evidence =
  | { kind: 'snapshot'; id: string; at: string; snapshot: Snapshot }
  | { kind: 'benchmark'; id: string; at: string; benchmark: Benchmark; reduction: Reduction | null }
  | { kind: 'artifact'; id: string; at: string; artifact: PortfolioArtifact; reduction: Reduction | null }

const time = (value: string) => {
  const parsed = Date.parse(value)
  return Number.isNaN(parsed) ? 0 : parsed
}

/** 撮影画像、ベンチマーク、自作作品を新しい順に混ぜる。サンプル作品は証拠にしない */
export function recentEvidence(
  input: {
    snapshots: readonly Snapshot[]
    benchmarks: readonly Benchmark[]
    artifacts: readonly PortfolioArtifact[]
  },
  limit = 4,
): Evidence[] {
  const items: Evidence[] = [
    ...input.snapshots.map((snapshot): Evidence => ({ kind: 'snapshot', id: snapshot.id, at: snapshot.capturedAt, snapshot })),
    ...input.benchmarks.map((benchmark): Evidence => ({
      kind: 'benchmark',
      id: benchmark.id,
      at: benchmark.createdAt,
      benchmark,
      reduction: bestReduction(benchmark.beforeMetrics, benchmark.afterMetrics),
    })),
    ...input.artifacts
      .filter((artifact) => !artifact.isSample)
      .map((artifact): Evidence => ({
        kind: 'artifact',
        id: artifact.id,
        at: artifact.createdAt,
        artifact,
        reduction: bestReduction(artifact.beforeMetrics, artifact.afterMetrics),
      })),
  ]
  return items.sort((a, b) => time(b.at) - time(a.at)).slice(0, limit)
}
