import type { Benchmark, PortfolioArtifact, Snapshot } from './portfolioBuilder'
import { metricDeltas } from './benchmarks'

export function orderedShots(artifact: PortfolioArtifact, snapshots: readonly Snapshot[]) {
  return artifact.snapshotIds.flatMap((id) => {
    const snapshot = snapshots.find((candidate) => candidate.id === id)
    return snapshot ? [snapshot] : []
  })
}

export function frameTimePairs(before: Benchmark['beforeMetrics'], after: Benchmark['afterMetrics']) {
  const valid: { label: string; before: number; after: number }[] = []
  for (const pair of metricDeltas(before, after)) {
    const label = pair.label
    if (/compositor|コンポジタ/i.test(label)) continue
    const timing = /^(?:gpuMs|cpuMs|frameTimeMs|p(?:50|95|99)Ms)$/i.test(label) ||
      (/(?:ms|ミリ秒)/i.test(label) && /フレーム|間隔|時間|gpu|cpu|p(?:50|95|99)|frametime/i.test(label) &&
        !/予算|配分|削減|増分/.test(label))
    if (timing && pair.before !== undefined && pair.after !== undefined && pair.before >= 0 && pair.after >= 0 &&
      Number.isFinite(pair.before) && Number.isFinite(pair.after)) {
      valid.push({ label, before: pair.before, after: pair.after })
    }
  }
  return valid
}

export interface MetricDeltaRow {
  label: string
  before: number
  after: number
  delta: number | null
  percentChange: number | null
  direction: 'up' | 'down' | 'unchanged'
}

export function summarizeMetricDeltas(
  before: Benchmark['beforeMetrics'],
  after: Benchmark['afterMetrics'],
): MetricDeltaRow[] {
  const rows: MetricDeltaRow[] = []
  for (const pair of metricDeltas(before, after)) {
    if (pair.before === undefined || pair.after === undefined ||
      !Number.isFinite(pair.before) || !Number.isFinite(pair.after)) continue
    const label = pair.label
    const start = pair.before
    const end = pair.after
    const rawDelta = end - start
    const scale = Math.max(Math.abs(start), Math.abs(end))
    const unchanged = start === end || (Number.isFinite(rawDelta) && Math.abs(rawDelta) <= 1e-12 * scale)
    const delta = unchanged ? 0 : Number.isFinite(rawDelta) ? rawDelta : null
    const rawPercent = start !== 0 && delta !== null ? (delta / Math.abs(start)) * 100 : null
    const percentChange = rawPercent !== null && Number.isFinite(rawPercent) ? rawPercent : null
    const direction = unchanged ? 'unchanged' : end > start ? 'up' : 'down'
    rows.push({ label, before: start, after: end, delta, percentChange, direction })
  }
  return rows
}

export const STAR_MIN_CHARS = 20
const substantiveLength = (value: string) => Array.from(value.matchAll(/[\p{L}\p{N}]/gu)).length
const marksSource = (text: string) => {
  const cleaned = text.replace(/(?:推定|実測|実機計測)(?:値)?\s*(?:なし|未実施|は未実施|していない|ではない)/gu, '')
  return /推定|実測|実機計測|\b(?:measured|simulated|estimated)\b/iu.test(cleaned)
}

export function preflightArtifact(artifact: PortfolioArtifact, benchmarks: readonly Benchmark[] = []) {
  const lookup = benchmarks.filter((benchmark) => artifact.benchmarkIds.includes(benchmark.id))
  const star = [
    ['課題', artifact.starProblem], ['アプローチ', artifact.starApproach],
    ['数値結果', artifact.starResult], ['学び', artifact.starLearning],
  ] as const
  const warnings = star.flatMap(([label, text]) => substantiveLength(text) < STAR_MIN_CHARS
    ? [`STAR「${label}」を ${STAR_MIN_CHARS} 文字以上で具体的に記述してください。`] : [])
  if ([artifact.summary, ...star.map(([, text]) => text)].some((text) => /［[^］]+］/.test(text))) {
    warnings.push('テンプレートの未記入箇所（［…］）を自分の内容に書き換えてください。')
  }
  const pairs = [artifact, ...lookup].flatMap(({ beforeMetrics, afterMetrics }) => metricDeltas(beforeMetrics, afterMetrics))
  if (!pairs.length || !pairs.some(({ delta }) => delta !== undefined)) warnings.push('同じ指標の Before / After 数値を登録してください。')
  else {
    const missing = pairs.filter(({ delta }) => delta === undefined).map(({ label }) => label)
    if (missing.length) warnings.push('Before / After の片側が欠落しています。' + [...new Set(missing)].join('、'))
  }
  if (!substantiveLength(artifact.selfMadeScope)) warnings.push('自作した機能や担当した範囲を明記してください。')
  const declared = marksSource([artifact.summary, artifact.starResult, artifact.designIntent].join(' '))
  if ((Object.keys(artifact.beforeMetrics).length || Object.keys(artifact.afterMetrics).length || !lookup.length) && !declared) {
    warnings.push('作品の評価結果に「推定」または「実測」と計測条件を明記してください。')
  }
  for (const benchmark of lookup) {
    if (!benchmark.source && !marksSource(benchmark.notes)) warnings.push(`「${benchmark.title}」の数値が推定か実測かを明記してください。`)
  }
  return warnings
}
