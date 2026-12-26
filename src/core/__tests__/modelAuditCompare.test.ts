import { describe, expect, it } from 'vitest'
import {
  buildComparisonBenchmarkNotes, buildComparisonMetricsMap, compareModelAudits, formatModelAuditComparisonMarkdown,
  SAMPLE_MODEL_AUDIT_COMPARISON, type ModelAuditSnapshot,
} from '../modelAuditCompare'
import type { ModelStats } from '../vrmAudit'

const MiB = 1024 ** 2
const { before, after } = SAMPLE_MODEL_AUDIT_COMPARISON

function model(stats: Partial<ModelStats> = {}): ModelAuditSnapshot {
  return {
    name: 'avatar.glb',
    stats: {
      triangles: 5000, meshes: 1, skinnedMeshes: 1, materials: 1, textures: 1,
      maxTextureSize: 1024, bones: 64, blendShapes: 0, fileSizeBytes: 2 * MiB, heightMeters: 1.7,
      ...stats,
    },
  }
}

describe('model audit comparison', () => {
  it('counts rank steps towards Excellent as positive', () => {
    expect(compareModelAudits(model({ triangles: 71000 }), model({ triangles: 60000 })).pcRank)
      .toEqual({ before: 'Very Poor', after: 'Good', stepDelta: 3, direction: 'improved' })
    expect(compareModelAudits(model(), model({ triangles: 18000 })).questRank)
      .toEqual({ before: 'Excellent', after: 'Poor', stepDelta: -3, direction: 'regressed' })
    expect(compareModelAudits(model(), model()).pcRank)
      .toEqual({ before: 'Excellent', after: 'Excellent', stepDelta: 0, direction: 'unchanged' })
  })

  it('improves both sample ranks and compares nine measurements', () => {
    const result = compareModelAudits(before, after)
    expect(result.verdict).toBe('improved')
    expect(result.pcRank).toMatchObject({ before: 'Very Poor', after: 'Excellent', stepDelta: 4 })
    expect(result.questRank).toMatchObject({ before: 'Very Poor', after: 'Medium', stepDelta: 2 })
    expect(result.metrics.map(m => m.delta)).toEqual([-78200, -5, -12, -15, -3072, -168, -110, -20, null])
    expect(result.metrics[0].deltaPct).toBeCloseTo(-84.63)
    expect(result.metrics[5]).toMatchObject({ before: 184, after: 16, unit: 'MiB', direction: 'improved' })
    expect(result.metrics[8]).toMatchObject({ before: null, after: null, direction: 'unavailable' })
  })

  it('distinguishes mixed, unchanged and regressed outcomes including rank-only changes', () => {
    expect(compareModelAudits(after, before).verdict).toBe('regressed')
    expect(compareModelAudits(model(), model()).verdict).toBe('unchanged')
    expect(compareModelAudits(model(), model({ triangles: 4000, bones: 65 })).verdict).toBe('mixed')
    expect(compareModelAudits(model(), model({ meshes: 10 })).verdict).toBe('regressed')
  })

  it('handles missing estimates, zero baselines, fallback slots and file sizes', () => {
    const { metrics } = compareModelAudits(model({ textureMemoryBytes: MiB }),
      model({ materials: 2, blendShapes: 5, fileSizeBytes: MiB / 2 }))
    expect(metrics[2]).toMatchObject({ before: 1, after: 2, deltaPct: 100 })
    expect(metrics[5]).toMatchObject({ after: null, delta: null, deltaPct: null, direction: 'unavailable' })
    expect(metrics[7]).toMatchObject({ delta: 5, deltaPct: null, direction: 'regressed' })
    expect(metrics[8]).toMatchObject({ before: 2, after: 0.5, delta: -1.5, deltaPct: -75 })
    expect(compareModelAudits(model({ fileSizeBytes: 0 }), model()).metrics[8].direction).toBe('unavailable')
  })

  it('does not count an unknown maximum texture size as an improvement', () => {
    const measured = model({ textures: 2, maxTextureSize: 4096, textureMemoryBytes: 64 * MiB })
    const missing = model({ textures: 2, maxTextureSize: 0, textureMemoryBytes: undefined })
    const result = compareModelAudits(measured, missing)
    expect(result.metrics.find(m => m.label === '最大テクスチャ辺'))
      .toMatchObject({ before: 4096, after: null, direction: 'unavailable' })
    expect(result.verdict).toBe('unchanged')
    expect(buildComparisonMetricsMap(missing)).not.toHaveProperty('最大テクスチャ辺 px')
  })

  it('keeps a zero maximum when there are no textures', () => {
    expect(buildComparisonMetricsMap(model({ textures: 0, maxTextureSize: 0 }))['最大テクスチャ辺 px']).toBe(0)
  })

  it.each([undefined, NaN, Infinity, -Infinity])('excludes one-sided texture memory when the other estimate is %s', textureMemoryBytes => {
    const measured = model({ textureMemoryBytes: 184 * MiB })
    const missing = model({ textureMemoryBytes })
    for (const [first, second] of [[measured, missing], [missing, measured]]) {
      const result = compareModelAudits(first, second)
      expect(result.pcRank).toEqual({ before: 'Excellent', after: 'Excellent', stepDelta: 0, direction: 'unchanged' })
      expect(result.questRank).toEqual(result.pcRank)
      expect(result.verdict).toBe('unchanged')
      expect(result.metrics.find(m => m.key === 'maxTextureSize')?.direction).toBe('unavailable')
      expect(result.rankComparisonNote).toContain('テクスチャメモリ推定と最大テクスチャ辺')
      expect(formatModelAuditComparisonMarkdown(result)).toContain(result.rankComparisonNote)
    }
  })

  it('omits the texture memory rule when neither estimate is finite', () => {
    const result = compareModelAudits(model({ textureMemoryBytes: NaN }), model())
    expect(result.verdict).toBe('unchanged')
    expect(result.pcRank.stepDelta).toBe(0)
    expect(result.questRank.stepDelta).toBe(0)
    expect(result.rankComparisonNote).toContain('テクスチャメモリ推定と最大テクスチャ辺')
  })

  it('appends the texture memory exclusion to benchmark notes only when it applies', () => {
    const measured = model({ textures: 2, maxTextureSize: 4096, textureMemoryBytes: 184 * MiB })
    const missing = model({ textures: 2, maxTextureSize: 0, textureMemoryBytes: undefined })
    const comparison = compareModelAudits(measured, missing)
    const notes = buildComparisonBenchmarkNotes(comparison)

    expect(comparison.rankComparisonNote).toContain('テクスチャメモリ推定と最大テクスチャ辺は比較対象外')
    expect(notes).toBe(`${comparison.summary} 推定 Rank　PC Excellent → Excellent / Quest Excellent → Excellent ${comparison.rankComparisonNote}`)

    const bothMeasured = compareModelAudits(measured, model({ textures: 2, maxTextureSize: 1024, textureMemoryBytes: 16 * MiB }))
    expect(bothMeasured.rankComparisonNote).toBeUndefined()
    expect(buildComparisonBenchmarkNotes(bothMeasured)).not.toContain(comparison.rankComparisonNote)
  })

  it('retains only finite Portfolio evidence in existing units', () => {
    const values = buildComparisonMetricsMap(model({ triangles: NaN, heightMeters: Infinity }))
    expect(values).not.toHaveProperty('三角形')
    expect(values).not.toHaveProperty('高さ m')
    expect(values).not.toHaveProperty('テクスチャメモリ推定 MiB')
    expect(values['ファイルサイズ bytes']).toBe(2 * MiB)
    expect(Object.values(values).every(Number.isFinite)).toBe(true)
    expect(buildComparisonMetricsMap(before)['テクスチャメモリ推定 MiB']).toBe(184)
    expect(buildComparisonMetricsMap({ ...model(), sample: true })).not.toHaveProperty('ファイルサイズ bytes')
  })

  it('keeps model names on one Markdown row and formats signed changes', () => {
    const report = formatModelAuditComparisonMarkdown(compareModelAudits(
      { ...before, name: 'A|B\r\nC' }, { ...after, name: 'D\nE|F~~' }))
    expect(report).toContain('| A\\|B C（サンプル） | D E\\|F\\~\\~（サンプル） |')
    expect(report).toContain('| PC | Very Poor | Excellent | +4 |')
    expect(report).toContain('| 三角形 | 92,400 | 14,200 | -78,200 | -84.6% |')
    const rows = report.split('\n').filter(line => line.startsWith('|'))
    expect(rows.map(row => row.replaceAll('\\|', '').split('|').length - 2))
      .toEqual([2, 2, 2, 4, 4, 4, 4, ...Array(11).fill(5)])
    expect(report).not.toMatch(/NaN|Infinity/)
  })
})
