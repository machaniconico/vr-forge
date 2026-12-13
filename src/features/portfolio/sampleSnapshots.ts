import { SAMPLE_ARTIFACTS, SAMPLE_BENCHMARKS } from '@/data/samplePortfolio'
import type { Snapshot } from '@/core/portfolioBuilder'

const images = import.meta.glob<string>('./sample-evidence/*.png', {
  query: '?inline',
  import: 'default',
  eager: true,
})

export const SAMPLE_SNAPSHOTS: readonly Snapshot[] = SAMPLE_ARTIFACTS.flatMap((work, index) =>
  (['before', 'after'] as const).map((phase) => ({
    id: work.id + '-' + phase,
    sceneId: 'external',
    headsetId: SAMPLE_BENCHMARKS[index].headsetId,
    params: {},
    width: 760,
    height: 360,
    capturedAt: work.createdAt,
    includeOverlay: false,
    alt: `模擬ベンチマーク ${phase} · ${work.metrics.map((metric) => metric.label + ' ' + metric[phase]).join('、')}`,
    pngBase64: images[`./sample-evidence/${work.id}-${phase}.png`],
  })),
)
