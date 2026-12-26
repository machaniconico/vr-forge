import { markdownText } from './content'
import { auditModel, performanceRanks, type ModelStats, type PerformanceRank } from './vrmAudit'

export interface ModelAuditSnapshot {
  name: string
  sample?: boolean
  stats: ModelStats
}

type Direction = 'improved' | 'regressed' | 'unchanged'
interface RankChange {
  before: PerformanceRank
  after: PerformanceRank
  stepDelta: number
  direction: Direction
}

export interface ModelAuditDiffMetric {
  key: keyof ModelStats
  label: string
  unit: '' | 'px' | 'MiB'
  lowerIsBetter: true
  before: number | null
  after: number | null
  delta: number | null
  deltaPct: number | null
  direction: Direction | 'unavailable'
}

export interface ModelAuditComparison {
  before: ModelAuditSnapshot
  after: ModelAuditSnapshot
  pcRank: RankChange
  questRank: RankChange
  rankComparisonNote?: string
  metrics: ModelAuditDiffMetric[]
  verdict: Direction | 'mixed'
  summary: string
}

export function buildComparisonBenchmarkNotes(comparison: ModelAuditComparison): string {
  const { pcRank, questRank, rankComparisonNote, summary } = comparison
  const notes = `${summary} 推定 Rank　PC ${pcRank.before} → ${pcRank.after} / Quest ${questRank.before} → ${questRank.after}`
  return rankComparisonNote ? `${notes} ${rankComparisonNote}` : notes
}

const MiB = 1024 ** 2
const fields = [
  ['triangles', '三角形', ''],
  ['skinnedMeshes', 'スキンメッシュ', ''],
  ['materialSlots', 'マテリアルスロット', ''],
  ['textures', 'テクスチャ', ''],
  ['maxTextureSize', '最大テクスチャ辺', 'px'],
  ['textureMemoryBytes', 'テクスチャメモリ推定', 'MiB'],
  ['bones', 'ボーン', ''],
  ['blendShapes', 'ブレンドシェイプ', ''],
  ['fileSizeBytes', 'ファイルサイズ', 'MiB'],
] as const

function finite(value: number | undefined) {
  return value !== undefined && Number.isFinite(value) ? value : null
}

function hasKnownTextureDimensions(stats: ModelStats) {
  const bytes = finite(stats.textureMemoryBytes)
  return stats.textures <= 0 || (bytes !== null && bytes >= 0)
}

function valueOf({ stats, sample }: ModelAuditSnapshot, key: typeof fields[number][0]) {
  if (key === 'fileSizeBytes' && (sample || stats.fileSizeBytes <= 0)) return null
  if ((key === 'maxTextureSize' || key === 'textureMemoryBytes') && !hasKnownTextureDimensions(stats)) return null
  const value = finite(key === 'materialSlots' ? stats.materialSlots ?? stats.materials : stats[key])
  return value !== null && (key === 'textureMemoryBytes' || key === 'fileSizeBytes') ? value / MiB : value
}

export function buildComparisonMetricsMap(snapshot: ModelAuditSnapshot): Record<string, number> {
  const result: Record<string, number> = {}
  for (const [key, label, unit] of fields) {
    const value = valueOf(snapshot, key)
    if (value === null) continue
    // Preserve the original Portfolio unit for file sizes.
    if (key === 'fileSizeBytes') result['ファイルサイズ bytes'] = snapshot.stats.fileSizeBytes
    else result[unit ? label + ' ' + unit : label] = value
  }
  const { meshes, materials, heightMeters } = snapshot.stats
  for (const [label, value] of Object.entries({ メッシュ: meshes, マテリアル: materials, '高さ m': heightMeters })) {
    if (Number.isFinite(value)) result[label] = value
  }
  return result
}

function rankChange(before: PerformanceRank, after: PerformanceRank): RankChange {
  const stepDelta = performanceRanks.indexOf(before) - performanceRanks.indexOf(after)
  return { before, after, stepDelta, direction: stepDelta > 0 ? 'improved' : stepDelta < 0 ? 'regressed' : 'unchanged' }
}

const summaries = {
  improved: '改善した項目があり、悪化した項目はありません。',
  mixed: '改善した項目と悪化した項目が混在しています。',
  regressed: '悪化した項目があり、改善した項目はありません。',
  unchanged: '比較できる項目に変化はありません。',
}

export function compareModelAudits(before: ModelAuditSnapshot, after: ModelAuditSnapshot): ModelAuditComparison {
  const beforeHasTextureMemory = valueOf(before, 'textureMemoryBytes') !== null
  const afterHasTextureMemory = valueOf(after, 'textureMemoryBytes') !== null
  const oneSidedTextureMemory = beforeHasTextureMemory !== afterHasTextureMemory
  const compareTextureMemory = beforeHasTextureMemory && afterHasTextureMemory
  const first = auditModel(compareTextureMemory ? before.stats : { ...before.stats, textureMemoryBytes: undefined })
  const second = auditModel(compareTextureMemory ? after.stats : { ...after.stats, textureMemoryBytes: undefined })
  const pcRank = rankChange(first.pc.rank, second.pc.rank)
  const questRank = rankChange(first.quest.rank, second.quest.rank)
  const rankComparisonNote = !hasKnownTextureDimensions(before.stats) || !hasKnownTextureDimensions(after.stats)
    ? 'すべてのテクスチャ寸法を取得できないため、テクスチャメモリ推定と最大テクスチャ辺は比較対象外です。Rank の段階差と総合判定にも含めません。'
    : oneSidedTextureMemory
      ? '片方のモデルに推定値がないため、Rank の段階差と総合判定の比較からテクスチャメモリ推定を除外しました。'
      : undefined
  const metrics = fields.map(([key, label, unit]): ModelAuditDiffMetric => {
    const a = valueOf(before, key)
    const b = valueOf(after, key)
    const delta = a === null || b === null ? null : finite(b - a)
    const deltaPct = delta !== null && a !== null && a > 0 ? finite(delta / a * 100) : null
    const direction = delta === null ? 'unavailable' : delta < 0 ? 'improved' : delta > 0 ? 'regressed' : 'unchanged'
    return { key, label, unit, lowerIsBetter: true, before: a, after: b, delta, deltaPct, direction }
  })
  const directions = [pcRank, questRank, ...metrics].map(item => item.direction)
  const improved = directions.includes('improved')
  const regressed = directions.includes('regressed')
  const verdict = improved ? (regressed ? 'mixed' : 'improved') : (regressed ? 'regressed' : 'unchanged')
  return { before, after, pcRank, questRank, rankComparisonNote, metrics, verdict, summary: summaries[verdict] }
}

const number = new Intl.NumberFormat('ja-JP', { maximumFractionDigits: 2 })
const signed = new Intl.NumberFormat('ja-JP', { maximumFractionDigits: 2, signDisplay: 'exceptZero' })
const percent = new Intl.NumberFormat('ja-JP', { maximumFractionDigits: 1, signDisplay: 'exceptZero' })

export function formatMetricRow({ label, unit, before, after, delta, deltaPct }: ModelAuditDiffMetric) {
  return [
    unit ? label + ' (' + unit + ')' : label,
    before === null ? '対象外' : number.format(before),
    after === null ? '対象外' : number.format(after),
    delta === null ? '対象外' : signed.format(delta),
    deltaPct === null ? '対象外' : percent.format(deltaPct) + '%',
  ]
}

function modelName({ name, sample }: ModelAuditSnapshot) {
  return markdownText(name) + (sample ? '（サンプル）' : '')
}

export function formatModelAuditComparisonMarkdown(comparison: ModelAuditComparison): string {
  const { before, after, pcRank, questRank, rankComparisonNote, metrics, summary } = comparison
  return [
    '# 3D モデル監査比較', '', '## 総合判定', '', summary, '',
    '| Before | After |', '| --- | --- |',
    '| ' + modelName(before) + ' | ' + modelName(after) + ' |', '',
    '## VRChat 推定 Rank', '',
    ...(rankComparisonNote ? [rankComparisonNote, ''] : []),
    '| 対象 | Before | After | 段階差 |', '| --- | --- | --- | ---: |',
    ...[pcRank, questRank].map((rank, i) =>
      '| ' + [i ? 'Quest' : 'PC', rank.before, rank.after, signed.format(rank.stepDelta)].join(' | ') + ' |'),
    '', '## 監査項目', '',
    '| 項目 | Before | After | 差分 | 変化率 |', '| --- | ---: | ---: | ---: | ---: |',
    ...metrics.map(metric => '| ' + formatMetricRow(metric).join(' | ') + ' |'),
    '', '差分は After − Before。算出できない値は「対象外」と表示します。', '',
  ].join('\n')
}

export const SAMPLE_MODEL_AUDIT_COMPARISON: { before: ModelAuditSnapshot; after: ModelAuditSnapshot } = {
  before: {
    name: 'BOOTH_Avatar_Raw.vrm', sample: true,
    stats: {
      triangles: 92400, meshes: 8, skinnedMeshes: 6, materials: 12, materialSlots: 14,
      textures: 18, maxTextureSize: 4096, textureMemoryBytes: 184 * MiB,
      bones: 182, blendShapes: 84, heightMeters: 1.65, fileSizeBytes: 0,
    },
  },
  after: {
    name: 'BOOTH_Avatar_QuestOpt.vrm', sample: true,
    stats: {
      triangles: 14200, meshes: 1, skinnedMeshes: 1, materials: 2, materialSlots: 2,
      textures: 3, maxTextureSize: 1024, textureMemoryBytes: 16 * MiB,
      bones: 72, blendShapes: 64, heightMeters: 1.65, fileSizeBytes: 0,
    },
  },
}
