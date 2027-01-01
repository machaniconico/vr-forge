import type { DeepLink } from '../data/curriculumIndex'
import type { MockInterviewSessionRecord } from './mockInterview'
import type { Benchmark, PortfolioArtifact, Snapshot } from './portfolioBuilder'
import { orderedShots, preflightArtifact, STAR_MIN_CHARS, summarizeMetricDeltas } from './portfolioEvidence'

export type EvidenceCriterionKey =
  | 'metrics'
  | 'snapshots'
  | 'selfMadeScope'
  | 'reproduction'
  | 'star'
  | 'interview'

export interface EvidenceCheckItem {
  key: EvidenceCriterionKey
  label: string
  complete: boolean
  detail: string
  deepLink: DeepLink
}

export interface ArtifactEvidenceCoverage {
  artifactId: string
  title: string
  category: string
  completedCount: number
  totalCount: number
  coveragePercent: number
  ready: boolean
  checks: readonly EvidenceCheckItem[]
  bestMockScore: number | null
  preflightWarningCount: number
}

export interface EvidenceCoverageSummary {
  totalArtifacts: number
  readyArtifacts: number
  averageCoverage: number
  items: readonly ArtifactEvidenceCoverage[]
  topMissing: { key: EvidenceCriterionKey; label: string; count: number; deepLink: DeepLink } | null
}

const CRITERIA: readonly { key: EvidenceCriterionKey; label: string }[] = [
  { key: 'metrics', label: 'Before/After 数値' },
  { key: 'snapshots', label: '3D 撮影画像' },
  { key: 'selfMadeScope', label: '担当範囲' },
  { key: 'reproduction', label: '再現手順' },
  { key: 'star', label: 'STAR 記述' },
  { key: 'interview', label: '模擬面接' },
]

const substantiveLength = (value: string) => Array.from(value.matchAll(/[\p{L}\p{N}]/gu)).length

const artifactDeepLink = (artifactId: string): DeepLink => ({
  targetTab: 'portfolio',
  presetParams: { artifactId, panel: 'artifacts' },
})

const labDeepLink = (artifactId: string): DeepLink => ({
  targetTab: 'lab',
  presetParams: { artifactId },
})

const interviewDeepLink = (artifactId: string): DeepLink => ({
  targetTab: 'academy',
  presetParams: { panel: 'mock-interview', artifactId },
})

const PLACEHOLDER = /［[^］]+］/

export function evaluateEvidenceCoverage(input: {
  artifacts: readonly PortfolioArtifact[]
  snapshots: readonly Snapshot[]
  benchmarks: readonly Benchmark[]
  mockHistory?: readonly MockInterviewSessionRecord[]
}): EvidenceCoverageSummary {
  const benchmarksById = new Map(input.benchmarks.map((benchmark) => [benchmark.id, benchmark]))
  const mockHistory = input.mockHistory ?? []

  const rows = input.artifacts
    .filter((artifact) => !artifact.isSample)
    .map((artifact) => {
      const linkedBenchmarks = artifact.benchmarkIds.flatMap((id) => {
        const benchmark = benchmarksById.get(id)
        return benchmark ? [benchmark] : []
      })
      const link = artifactDeepLink(artifact.id)

      const metricRows =
        summarizeMetricDeltas(artifact.beforeMetrics, artifact.afterMetrics).length +
        linkedBenchmarks.reduce(
          (total, benchmark) =>
            total + summarizeMetricDeltas(benchmark.beforeMetrics, benchmark.afterMetrics).length,
          0,
        )
      const shotCount = orderedShots(artifact, input.snapshots).length
      const selfMadeScope = substantiveLength(artifact.selfMadeScope) > 0
      const reproductionSteps = (artifact.reproduction ?? []).filter(
        (step) => typeof step === 'string' && step.trim().length > 0,
      ).length
      const starFields = [
        ['課題', artifact.starProblem],
        ['アプローチ', artifact.starApproach],
        ['数値結果', artifact.starResult],
        ['学び', artifact.starLearning],
      ] as const
      const shortStarLabels = starFields
        .filter(([, text]) => substantiveLength(text) < STAR_MIN_CHARS)
        .map(([label]) => label)
      const hasPlaceholder = [
        artifact.summary,
        artifact.starProblem,
        artifact.starApproach,
        artifact.starResult,
        artifact.starLearning,
      ].some((text) => PLACEHOLDER.test(text))
      const matchingSessions = mockHistory.filter((record) => record.artifactId === artifact.id)
      const finiteScores = matchingSessions
        .map((record) => record.score)
        .filter((score) => Number.isFinite(score))
      const bestMockScore = finiteScores.length ? Math.max(...finiteScores) : null

      const checks: EvidenceCheckItem[] = [
        {
          key: 'metrics',
          label: 'Before/After 数値',
          complete: metricRows >= 1,
          detail: metricRows >= 1 ? `${metricRows} 件の Before/After を確認済み` : 'Before/After の数値ペアが未登録',
          deepLink: link,
        },
        {
          key: 'snapshots',
          label: '3D 撮影画像',
          complete: shotCount >= 1,
          detail: shotCount >= 1 ? `撮影画像 ${shotCount} 枚を添付済み` : '3D Lab で撮影した画像が未添付',
          deepLink: labDeepLink(artifact.id),
        },
        {
          key: 'selfMadeScope',
          label: '担当範囲',
          complete: selfMadeScope,
          detail: selfMadeScope ? '担当範囲を記入済み' : '担当範囲が未記入',
          deepLink: link,
        },
        {
          key: 'reproduction',
          label: '再現手順',
          complete: reproductionSteps >= 1,
          detail: reproductionSteps >= 1 ? `再現手順 ${reproductionSteps} 件を記入済み` : '再現手順が未記入',
          deepLink: link,
        },
        {
          key: 'star',
          label: 'STAR 記述',
          complete: shortStarLabels.length === 0 && !hasPlaceholder,
          detail:
            hasPlaceholder
              ? 'テンプレートの未記入箇所（［…］）が残っています'
              : shortStarLabels.length > 0
                ? `STAR「${shortStarLabels.join('・')}」が ${STAR_MIN_CHARS} 文字未満です`
                : 'STAR の 4 項目が記入済み',
          deepLink: link,
        },
        {
          key: 'interview',
          label: '模擬面接',
          complete: matchingSessions.length >= 1,
          detail:
            matchingSessions.length >= 1
              ? bestMockScore !== null
                ? `模擬面接の最高スコア ${bestMockScore} / 100`
                : `模擬面接の記録 ${matchingSessions.length} 件`
              : '模擬面接の記録がありません',
          deepLink: interviewDeepLink(artifact.id),
        },
      ]

      const completedCount = checks.filter((check) => check.complete).length
      const coveragePercent = Math.round((completedCount / CRITERIA.length) * 100)

      return {
        createdAt: artifact.createdAt,
        coverage: {
          artifactId: artifact.id,
          title: artifact.title,
          category: artifact.category,
          completedCount,
          totalCount: CRITERIA.length,
          coveragePercent,
          ready: completedCount === CRITERIA.length,
          checks,
          bestMockScore,
          preflightWarningCount: preflightArtifact(artifact, linkedBenchmarks).length,
        } satisfies ArtifactEvidenceCoverage,
      }
    })

  rows.sort((left, right) => {
    const coverageDiff = left.coverage.coveragePercent - right.coverage.coveragePercent
    if (coverageDiff !== 0) return coverageDiff
    const leftTime = Date.parse(left.createdAt)
    const rightTime = Date.parse(right.createdAt)
    if (Number.isFinite(leftTime) && Number.isFinite(rightTime) && leftTime !== rightTime) {
      return rightTime - leftTime
    }
    return right.createdAt.localeCompare(left.createdAt)
  })

  const items = rows.map((row) => row.coverage)
  const readyArtifacts = items.filter((item) => item.ready).length
  const averageCoverage = items.length
    ? Math.round(items.reduce((total, item) => total + item.coveragePercent, 0) / items.length)
    : 0

  let topMissing: EvidenceCoverageSummary['topMissing'] = null
  for (const criterion of CRITERIA) {
    let count = 0
    let deepLink: DeepLink | null = null
    for (const item of items) {
      const check = item.checks.find((candidate) => candidate.key === criterion.key)
      if (check && !check.complete) {
        count += 1
        if (!deepLink) deepLink = check.deepLink
      }
    }
    if (count > 0 && deepLink && (topMissing === null || count > topMissing.count)) {
      topMissing = { key: criterion.key, label: criterion.label, count, deepLink }
    }
  }

  return {
    totalArtifacts: items.length,
    readyArtifacts,
    averageCoverage,
    items,
    topMissing,
  }
}
