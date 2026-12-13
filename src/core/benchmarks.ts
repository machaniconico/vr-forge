import type { Benchmark, BenchmarkSource } from './portfolioBuilder'

export const benchmarkSourceLabels: Record<BenchmarkSource, string> = {
  simulation: '推定', webgl: 'WebGL 実測', 'engine-audit': 'エンジン監査', native: '実機実測',
  'model-audit': 'モデル監査', 'profiler-log': 'プロファイラログ',
}

export function metricDeltas(before: Benchmark['beforeMetrics'], after: Benchmark['afterMetrics']) {
  return Array.from(new Set([...Object.keys(before), ...Object.keys(after)])).map((label) => {
    const start = Object.hasOwn(before, label) ? before[label] : undefined
    const end = Object.hasOwn(after, label) ? after[label] : undefined
    return { label, before: start, after: end, delta: start !== undefined && end !== undefined ? end - start : undefined }
  })
}
