import type { Benchmark, PortfolioArtifact, Snapshot } from '@/core/portfolioBuilder'
import { getSampleTemplate, SAMPLE_BENCHMARKS } from '@/data/samplePortfolio'
import { SAMPLE_SNAPSHOTS } from './sampleSnapshots'

type Evidence = { snapshots: readonly Snapshot[]; benchmarks: readonly Benchmark[] }

export function resolvePortfolioAttachments(work: PortfolioArtifact, saved: Evidence) {
  const sample = getSampleTemplate(work)
  const sampleSnapshots = SAMPLE_SNAPSHOTS.filter(({ id }) => sample?.snapshotIds.includes(id))
  const sampleBenchmarks = SAMPLE_BENCHMARKS.filter(({ id }) => sample?.benchmarkIds.includes(id))
  return {
    sampleSnapshots,
    snapshots: [...saved.snapshots.filter(({ id }) => !sample?.snapshotIds.includes(id)), ...sampleSnapshots],
    benchmarks: [...saved.benchmarks.filter(({ id }) => !sample?.benchmarkIds.includes(id)), ...sampleBenchmarks],
  }
}

function collectEvidence<T extends { id: string }>(
  idsByWork: readonly string[][],
  availableByWork: readonly (readonly T[])[],
) {
  const reserved = new Set(availableByWork.flatMap((records) => records.map(({ id }) => id)))
  const used = new Set<string>()
  const exported = new Map<T, T>()
  const ids = idsByWork.map((references, index) => {
    const available = new Map(availableByWork[index].map((record) => [record.id, record]))
    return references.flatMap((reference) => {
      const record = available.get(reference)
      if (!record) return []
      const existing = exported.get(record)
      if (existing) return [existing.id]

      // The export uses one catalog, even when two works resolve the same ID to different records.
      let id = record.id
      if (used.has(id)) {
        let suffix = 2
        do { id = `${record.id}-${suffix++}` } while (reserved.has(id) || used.has(id))
      }
      used.add(id)
      exported.set(record, { ...record, id })
      return [id]
    })
  })
  return { ids, records: [...exported.values()] }
}

export function collectPortfolioExportAttachments(works: readonly PortfolioArtifact[], saved: Evidence) {
  const sources = works.map((work) => resolvePortfolioAttachments(work, saved))
  const snapshots = collectEvidence(works.map((work) => work.snapshotIds), sources.map((source) => source.snapshots))
  const benchmarks = collectEvidence(works.map((work) => work.benchmarkIds), sources.map((source) => source.benchmarks))
  return {
    artifacts: works.map((work, index) => ({ ...work, snapshotIds: snapshots.ids[index], benchmarkIds: benchmarks.ids[index] })),
    snapshots: snapshots.records,
    benchmarks: benchmarks.records,
  }
}
