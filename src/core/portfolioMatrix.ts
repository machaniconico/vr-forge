import type { MockInterviewSessionRecord } from './mockInterview'
import type { Benchmark, PortfolioArtifact, Snapshot } from './portfolioBuilder'
import { preflightArtifact, STAR_MIN_CHARS, summarizeMetricDeltas } from './portfolioEvidence'
import { evaluateEvidenceCoverage } from './evidenceCoverage'

export interface HeadlineMetricDelta {
  label: string
  before: number
  after: number
  deltaText: string
}

export interface PortfolioMatrixRow {
  artifactId: string
  title: string
  category: string
  targetHeadset: string
  isSample: boolean
  coveredAxes: number
  totalAxes: number
  coveragePercent: number
  starFilledCount: number
  starTotalCount: 4
  headlineMetric: HeadlineMetricDelta | null
  warningCount: number
  readinessTag: 'ready' | 'needs-evidence' | 'draft'
}

export interface PortfolioMatrixSummary {
  totalShown: number
  readyCount: number
  averageCoverage: number
  rows: PortfolioMatrixRow[]
}

const PLACEHOLDER = /［[^］]*］/g
const substantiveLength = (value: string) => Array.from(value.matchAll(/[\p{L}\p{N}]/gu)).length

function formatNumber(value: number) {
  if (!Number.isFinite(value)) return '-'
  if (value === 0) return '0'
  if (Number.isSafeInteger(value)) return String(value)
  return Number(value.toPrecision(12)).toString()
}

function formatPercentChange(value: number) {
  if (value === 0) return '0.0%'
  const magnitude = Math.abs(value)
  return `${value > 0 ? '+' : '-'}${magnitude < 0.05 ? '<0.1' : magnitude.toFixed(1)}%`
}

function formatDeltaText(row: ReturnType<typeof summarizeMetricDeltas>[number] | undefined) {
  if (!row) return '-'
  if (row.delta === null) return '計測外'
  if (row.direction === 'unchanged') return row.percentChange === null ? '変化なし' : '変化なし (0.0%)'
  const delta = `${row.delta > 0 ? '+' : ''}${formatNumber(row.delta)}`
  return row.percentChange === null ? delta : `${delta} (${formatPercentChange(row.percentChange)})`
}

function headlineMetricFor(artifact: PortfolioArtifact): HeadlineMetricDelta | null {
  const [first] = summarizeMetricDeltas(artifact.beforeMetrics, artifact.afterMetrics)
  if (!first) return null
  return {
    label: first.label,
    before: first.before,
    after: first.after,
    deltaText: formatDeltaText(first),
  }
}

function starFilledCountFor(artifact: PortfolioArtifact) {
  const fields = [artifact.starProblem, artifact.starApproach, artifact.starResult, artifact.starLearning]
  return fields.filter((field) => substantiveLength(field.replace(PLACEHOLDER, '')) >= STAR_MIN_CHARS).length
}

function selectArtifacts(
  artifacts: readonly PortfolioArtifact[],
  includeSamples: boolean,
  selectedIds: readonly string[] | undefined,
) {
  const visible = includeSamples ? artifacts : artifacts.filter((artifact) => !artifact.isSample)
  if (selectedIds === undefined) return [...visible]
  const byId = new Map<string, PortfolioArtifact[]>()
  for (const artifact of visible) {
    const matches = byId.get(artifact.id)
    if (matches) matches.push(artifact)
    else byId.set(artifact.id, [artifact])
  }
  const seen = new Set<string>()
  const selected: PortfolioArtifact[] = []
  for (const id of selectedIds) {
    if (seen.has(id)) continue
    seen.add(id)
    const matches = byId.get(id)
    if (matches) selected.push(...matches)
  }
  return selected
}

export function buildPortfolioComparisonMatrix(input: {
  artifacts: readonly PortfolioArtifact[]
  snapshots: readonly Snapshot[]
  benchmarks: readonly Benchmark[]
  mockHistory?: readonly MockInterviewSessionRecord[]
  selectedIds?: readonly string[]
  includeSamples?: boolean
}): PortfolioMatrixSummary {
  const includeSamples = input.includeSamples !== false
  const selected = selectArtifacts(input.artifacts, includeSamples, input.selectedIds)
  const coverageItems = selected.map((artifact) => {
    const coverage = evaluateEvidenceCoverage({
      artifacts: [{ ...artifact, isSample: false }],
      snapshots: input.snapshots,
      benchmarks: input.benchmarks,
      mockHistory: input.mockHistory,
    })
    return coverage.items[0]
  })

  const rows: PortfolioMatrixRow[] = selected.map((artifact, index) => {
    const axes = coverageItems[index]
    const coveredAxes = axes?.completedCount ?? 0
    const totalAxes = axes?.totalCount ?? 6
    const coveragePercent = axes?.coveragePercent ?? 0
    const warningCount = preflightArtifact(artifact, input.benchmarks).length
    const readinessTag: PortfolioMatrixRow['readinessTag'] =
      coveredAxes === totalAxes && warningCount === 0
        ? 'ready'
        : coveredAxes >= 3
          ? 'needs-evidence'
          : 'draft'
    return {
      artifactId: artifact.id,
      title: artifact.title,
      category: artifact.category,
      targetHeadset: artifact.targetHeadset,
      isSample: artifact.isSample,
      coveredAxes,
      totalAxes,
      coveragePercent,
      starFilledCount: starFilledCountFor(artifact),
      starTotalCount: 4,
      headlineMetric: headlineMetricFor(artifact),
      warningCount,
      readinessTag,
    }
  })

  const readyCount = rows.filter((row) => row.readinessTag === 'ready').length
  const averageCoverage = rows.length
    ? Math.round(rows.reduce((total, row) => total + row.coveragePercent, 0) / rows.length)
    : 0

  return {
    totalShown: rows.length,
    readyCount,
    averageCoverage,
    rows,
  }
}

const readinessLabels: Readonly<Record<PortfolioMatrixRow['readinessTag'], string>> = {
  ready: '提出可能',
  'needs-evidence': '根拠補強',
  draft: '下書き',
}

function escapeCell(value: string) {
  return value
    .replace(/[\u2014\u2015]/g, '-')
    .replace(/\r\n?|\n/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/\|/g, '\\|')
    .trim()
}

export function buildPortfolioMatrixMarkdown(summary: PortfolioMatrixSummary): string {
  const header = [
    '作品',
    '区分',
    '対象機種',
    '根拠カバレッジ',
    'STAR',
    '代表指標 (Before → After)',
    '警告',
    '状態',
  ]
  const body = summary.rows.map((row) => {
    const headline = row.headlineMetric
      ? `${row.headlineMetric.label}: ${formatNumber(row.headlineMetric.before)} → ${formatNumber(row.headlineMetric.after)} (${row.headlineMetric.deltaText})`
      : '-'
    return [
      row.title,
      row.category,
      row.targetHeadset,
      `${row.coveredAxes}/${row.totalAxes} (${row.coveragePercent}%)`,
      `${row.starFilledCount}/${row.starTotalCount}`,
      headline,
      String(row.warningCount),
      readinessLabels[row.readinessTag],
    ]
      .map((cell) => escapeCell(cell))
      .join(' | ')
  })
  return [
    `| ${header.join(' | ')} |`,
    '| --- | --- | --- | ---: | ---: | --- | ---: | --- |',
    ...body.map((line) => `| ${line} |`),
  ].join('\n') + '\n'
}
