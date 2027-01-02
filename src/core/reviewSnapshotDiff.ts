import { markdownText } from './content'
import type { EvidenceCoverageSummary } from './evidenceCoverage'

export const REVIEW_SNAPSHOT_SCHEMA_VERSION = 1 as const
export const MAX_REVIEW_SNAPSHOT_BYTES = 2 * 1024 * 1024

const DEFAULT_LABEL = '現在のワークスペース'
const MAX_LABEL_LENGTH = 80
const MAX_COUNT_VALUE = 1_000_000

const clampFinite = (value: number, min: number, max: number, fallback = 0) => {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  return Math.min(max, Math.max(min, value))
}

const clampScore = (value: number) => clampFinite(value, 0, 100)
const clampCompletedCount = (value: number, total: number) =>
  clampFinite(value, 0, clampFinite(total, 0, MAX_COUNT_VALUE))

const safeDelta = (after: number, before: number) => {
  const delta = after - before
  return Number.isFinite(delta) ? delta : 0
}

export interface ReviewSnapshotSkill {
  trackId: string
  label: string
  score: number
}

export interface ReviewSnapshotArtifact {
  artifactId: string
  title: string
  completedCount: number
  totalCount: number
  coveragePercent: number
  missingKeys: string[]
}

export interface TeamReviewSnapshot {
  schemaVersion: 1
  exportedAt: string
  label: string
  readinessScore: number
  checklistDone: number
  checklistTotal: number
  averageCoverage: number
  readyArtifacts: number
  totalArtifacts: number
  skills: ReviewSnapshotSkill[]
  artifacts: ReviewSnapshotArtifact[]
}

export interface SkillDiffRow {
  trackId: string
  label: string
  before: number | null
  after: number | null
  delta: number | null
  status: 'improved' | 'regressed' | 'unchanged' | 'added' | 'removed'
}

export interface ArtifactCoverageDiffRow {
  artifactId: string
  title: string
  beforePercent: number | null
  afterPercent: number | null
  deltaPercent: number | null
  resolvedKeys: string[]
  newlyMissingKeys: string[]
  status: 'improved' | 'regressed' | 'unchanged' | 'added' | 'removed'
}

export interface TeamReviewSnapshotDiff {
  readinessDelta: number
  checklistDoneDelta: number
  averageCoverageDelta: number
  readyArtifactsDelta: number
  skillDiffs: SkillDiffRow[]
  artifactDiffs: ArtifactCoverageDiffRow[]
  improvedCount: number
  regressedCount: number
  overallTrend: 'improved' | 'regressed' | 'mixed' | 'unchanged'
}

export interface ReviewSnapshotReadinessCheck {
  complete: boolean
  id?: string
  key?: string
  label?: string
  deepLink?: unknown
}

export interface ReviewSnapshotReadinessSkill {
  trackId: string
  label: string
  score: number
}

export interface ReviewSnapshotReadinessInput {
  score: number
  checklist: readonly ReviewSnapshotReadinessCheck[]
  skills: readonly ReviewSnapshotReadinessSkill[]
}

export interface BuildTeamReviewSnapshotInput {
  label?: string
  exportedAt?: string
  readiness: ReviewSnapshotReadinessInput
  coverage: EvidenceCoverageSummary
}

const finiteNumber = (value: number, fallback = 0) =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback

const roundNumber = (value: number) => Math.round(finiteNumber(value))

function normalizeLabel(value: string | undefined) {
  const trimmed = typeof value === 'string' ? value.trim() : ''
  const label = trimmed || DEFAULT_LABEL
  return Array.from(label).slice(0, MAX_LABEL_LENGTH).join('')
}

function checkKey(check: ReviewSnapshotReadinessCheck) {
  if (typeof check.key === 'string' && check.key.trim()) return check.key.trim()
  if (typeof check.id === 'string' && check.id.trim()) return check.id.trim()
  return ''
}

export function buildTeamReviewSnapshot(input: BuildTeamReviewSnapshotInput): TeamReviewSnapshot {
  const { readiness, coverage } = input
  const checklistDone = readiness.checklist.filter((check) => check.complete).length
  const checklistTotal = readiness.checklist.length
  const skills: ReviewSnapshotSkill[] = readiness.skills.map((skill) => ({
    trackId: String(skill.trackId),
    label: String(skill.label),
    score: roundNumber(skill.score),
  }))
  const artifacts: ReviewSnapshotArtifact[] = coverage.items.map((item) => ({
    artifactId: item.artifactId,
    title: item.title,
    completedCount: roundNumber(item.completedCount),
    totalCount: roundNumber(item.totalCount),
    coveragePercent: roundNumber(item.coveragePercent),
    missingKeys: item.checks
      .filter((check) => !check.complete)
      .map((check) => String(check.key)),
  }))
  const exportedAt =
    typeof input.exportedAt === 'string' && input.exportedAt.trim()
      ? input.exportedAt.trim()
      : new Date().toISOString()

  return {
    schemaVersion: REVIEW_SNAPSHOT_SCHEMA_VERSION,
    exportedAt,
    label: normalizeLabel(input.label),
    readinessScore: roundNumber(readiness.score),
    checklistDone,
    checklistTotal,
    averageCoverage: roundNumber(coverage.averageCoverage),
    readyArtifacts: roundNumber(coverage.readyArtifacts),
    totalArtifacts: roundNumber(coverage.totalArtifacts),
    skills,
    artifacts,
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

function readFiniteNumber(value: unknown, field: string) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`レビュースナップショットの数値項目「${field}」が無効です。`)
  }
  return value
}

function readScoreNumber(value: unknown, field: string) {
  const number = readFiniteNumber(value, field)
  if (number < 0 || number > 100) {
    throw new Error(
      `レビュースナップショットの数値項目「${field}」は 0 から 100 の範囲である必要があります。`,
    )
  }
  return number
}

function readCountNumber(value: unknown, field: string) {
  const number = readFiniteNumber(value, field)
  if (!Number.isInteger(number) || number < 0 || number > MAX_COUNT_VALUE) {
    throw new Error(
      `レビュースナップショットの数値項目「${field}」は 0 から ${MAX_COUNT_VALUE} の整数である必要があります。`,
    )
  }
  return number
}

function readString(value: unknown, field: string) {
  if (typeof value !== 'string') {
    throw new Error(`レビュースナップショットの文字列項目「${field}」が無効です。`)
  }
  return value
}

function readNonEmptyString(value: unknown, field: string) {
  const text = readString(value, field).trim()
  if (!text) {
    throw new Error(`レビュースナップショットの必須項目「${field}」が空です。`)
  }
  return text
}

export function parseTeamReviewSnapshot(raw: string): TeamReviewSnapshot {
  if (typeof raw !== 'string' || !raw.trim()) {
    throw new Error('レビュースナップショットの入力が空です。')
  }
  if (new TextEncoder().encode(raw).length > MAX_REVIEW_SNAPSHOT_BYTES) {
    throw new Error('レビュースナップショットが 2 MiB を超えています。')
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw new Error('レビュースナップショットの JSON を解析できません。')
  }

  if (!isRecord(parsed)) {
    throw new Error('レビュースナップショットのルートは JSON オブジェクトである必要があります。')
  }
  if (parsed.schemaVersion !== REVIEW_SNAPSHOT_SCHEMA_VERSION) {
    throw new Error('レビュースナップショットの schemaVersion が未対応です（1 のみ対応）。')
  }

  const label = normalizeLabel(typeof parsed.label === 'string' ? parsed.label : undefined)
  const exportedAt =
    typeof parsed.exportedAt === 'string' && parsed.exportedAt.trim()
      ? parsed.exportedAt.trim()
      : new Date().toISOString()
  const readinessScore = readScoreNumber(parsed.readinessScore, 'readinessScore')
  const checklistDone = readCountNumber(parsed.checklistDone, 'checklistDone')
  const checklistTotal = readCountNumber(parsed.checklistTotal, 'checklistTotal')
  const averageCoverage = readScoreNumber(parsed.averageCoverage, 'averageCoverage')
  const readyArtifacts = readCountNumber(parsed.readyArtifacts, 'readyArtifacts')
  const totalArtifacts = readCountNumber(parsed.totalArtifacts, 'totalArtifacts')
  if (checklistDone > checklistTotal) {
    throw new Error('レビュースナップショットの「checklistDone」は「checklistTotal」を超えることはできません。')
  }
  if (readyArtifacts > totalArtifacts) {
    throw new Error('レビュースナップショットの「readyArtifacts」は「totalArtifacts」を超えることはできません。')
  }

  if (!Array.isArray(parsed.skills)) {
    throw new Error('レビュースナップショットの skills は配列である必要があります。')
  }
  const skillIds = new Set<string>()
  const skills: ReviewSnapshotSkill[] = parsed.skills.map((entry, index) => {
    if (!isRecord(entry)) {
      throw new Error(`レビュースナップショットの skills[${index}] がオブジェクトではありません。`)
    }
    const trackId = readNonEmptyString(entry.trackId, `skills[${index}].trackId`)
    if (skillIds.has(trackId)) {
      throw new Error(
        `レビュースナップショットの skills に重複した trackId「${trackId}」があります。`,
      )
    }
    skillIds.add(trackId)
    return {
      trackId,
      label: readString(entry.label, `skills[${index}].label`),
      score: readScoreNumber(entry.score, `skills[${index}].score`),
    }
  })

  if (!Array.isArray(parsed.artifacts)) {
    throw new Error('レビュースナップショットの artifacts は配列である必要があります。')
  }
  const artifactIds = new Set<string>()
  const artifacts: ReviewSnapshotArtifact[] = parsed.artifacts.map((entry, index) => {
    if (!isRecord(entry)) {
      throw new Error(`レビュースナップショットの artifacts[${index}] がオブジェクトではありません。`)
    }
    if (!Array.isArray(entry.missingKeys)) {
      throw new Error(`レビュースナップショットの artifacts[${index}].missingKeys は配列である必要があります。`)
    }
    const artifactId = readNonEmptyString(entry.artifactId, `artifacts[${index}].artifactId`)
    if (artifactIds.has(artifactId)) {
      throw new Error(
        `レビュースナップショットの artifacts に重複した artifactId「${artifactId}」があります。`,
      )
    }
    artifactIds.add(artifactId)
    const missingKeys = entry.missingKeys.map((key, keyIndex) =>
      readNonEmptyString(key, `artifacts[${index}].missingKeys[${keyIndex}]`),
    )
    const title = readString(entry.title, `artifacts[${index}].title`)
    const completedCount = readCountNumber(entry.completedCount, `artifacts[${index}].completedCount`)
    const totalCount = readCountNumber(entry.totalCount, `artifacts[${index}].totalCount`)
    if (completedCount > totalCount) {
      throw new Error(
        `レビュースナップショットの「artifacts[${index}].completedCount」は「artifacts[${index}].totalCount」を超えることはできません。`,
      )
    }
    return {
      artifactId,
      title,
      completedCount,
      totalCount,
      coveragePercent: readScoreNumber(entry.coveragePercent, `artifacts[${index}].coveragePercent`),
      missingKeys,
    }
  })

  return {
    schemaVersion: REVIEW_SNAPSHOT_SCHEMA_VERSION,
    exportedAt,
    label,
    readinessScore,
    checklistDone,
    checklistTotal,
    averageCoverage,
    readyArtifacts,
    totalArtifacts,
    skills,
    artifacts,
  }
}

type DiffStatus = SkillDiffRow['status']

function dedupeBy<T>(items: readonly T[], keyOf: (item: T) => string): T[] {
  const seen = new Set<string>()
  const result: T[] = []
  for (const item of items) {
    const key = keyOf(item)
    if (seen.has(key)) continue
    seen.add(key)
    result.push(item)
  }
  return result
}

function changeStatus(delta: number): 'improved' | 'regressed' | 'unchanged' {
  return delta > 0 ? 'improved' : delta < 0 ? 'regressed' : 'unchanged'
}

export function diffTeamReviewSnapshots(
  baseline: TeamReviewSnapshot,
  target: TeamReviewSnapshot,
): TeamReviewSnapshotDiff {
  const baselineSkills = dedupeBy(baseline.skills, (skill) => skill.trackId)
  const targetSkills = dedupeBy(target.skills, (skill) => skill.trackId)
  const targetSkillMap = new Map(targetSkills.map((skill) => [skill.trackId, skill]))
  const baselineSkillIds = new Set(baselineSkills.map((skill) => skill.trackId))
  const skillDiffs: SkillDiffRow[] = []
  for (const before of baselineSkills) {
    const beforeScore = clampScore(before.score)
    const after = targetSkillMap.get(before.trackId)
    if (!after) {
      skillDiffs.push({
        trackId: before.trackId,
        label: before.label,
        before: beforeScore,
        after: null,
        delta: null,
        status: 'removed',
      })
      continue
    }
    const afterScore = clampScore(after.score)
    const delta = safeDelta(afterScore, beforeScore)
    skillDiffs.push({
      trackId: before.trackId,
      label: after.label || before.label,
      before: beforeScore,
      after: afterScore,
      delta,
      status: changeStatus(delta),
    })
  }
  for (const after of targetSkills) {
    if (baselineSkillIds.has(after.trackId)) continue
    skillDiffs.push({
      trackId: after.trackId,
      label: after.label,
      before: null,
      after: clampScore(after.score),
      delta: null,
      status: 'added',
    })
  }

  const baselineArtifacts = dedupeBy(baseline.artifacts, (artifact) => artifact.artifactId)
  const targetArtifacts = dedupeBy(target.artifacts, (artifact) => artifact.artifactId)
  const targetArtifactMap = new Map(targetArtifacts.map((artifact) => [artifact.artifactId, artifact]))
  const baselineArtifactIds = new Set(baselineArtifacts.map((artifact) => artifact.artifactId))
  const artifactDiffs: ArtifactCoverageDiffRow[] = []
  for (const before of baselineArtifacts) {
    const beforePercent = clampScore(before.coveragePercent)
    const after = targetArtifactMap.get(before.artifactId)
    if (!after) {
      artifactDiffs.push({
        artifactId: before.artifactId,
        title: before.title,
        beforePercent,
        afterPercent: null,
        deltaPercent: null,
        resolvedKeys: [],
        newlyMissingKeys: [],
        status: 'removed',
      })
      continue
    }
    const afterPercent = clampScore(after.coveragePercent)
    const beforeMissing = new Set(before.missingKeys)
    const afterMissing = new Set(after.missingKeys)
    const resolvedKeys = before.missingKeys.filter((key) => !afterMissing.has(key))
    const newlyMissingKeys = after.missingKeys.filter((key) => !beforeMissing.has(key))
    const deltaPercent = safeDelta(afterPercent, beforePercent)
    artifactDiffs.push({
      artifactId: before.artifactId,
      title: after.title || before.title,
      beforePercent,
      afterPercent,
      deltaPercent,
      resolvedKeys,
      newlyMissingKeys,
      status: changeStatus(deltaPercent),
    })
  }
  for (const after of targetArtifacts) {
    if (baselineArtifactIds.has(after.artifactId)) continue
    artifactDiffs.push({
      artifactId: after.artifactId,
      title: after.title,
      beforePercent: null,
      afterPercent: clampScore(after.coveragePercent),
      deltaPercent: null,
      resolvedKeys: [],
      newlyMissingKeys: [],
      status: 'added',
    })
  }

  const readinessDelta = safeDelta(clampScore(target.readinessScore), clampScore(baseline.readinessScore))
  const checklistDoneDelta = safeDelta(
    clampCompletedCount(target.checklistDone, target.checklistTotal),
    clampCompletedCount(baseline.checklistDone, baseline.checklistTotal),
  )
  const averageCoverageDelta = safeDelta(
    clampScore(target.averageCoverage),
    clampScore(baseline.averageCoverage),
  )
  const readyArtifactsDelta = safeDelta(
    clampCompletedCount(target.readyArtifacts, target.totalArtifacts),
    clampCompletedCount(baseline.readyArtifacts, baseline.totalArtifacts),
  )

  const allStatuses: DiffStatus[] = [
    ...skillDiffs.map((row) => row.status),
    ...artifactDiffs.map((row) => row.status),
  ]
  const improvedCount = allStatuses.filter((status) => status === 'improved').length
  const regressedCount = allStatuses.filter((status) => status === 'regressed').length
  const hasImprovement =
    improvedCount > 0 ||
    readinessDelta > 0 ||
    averageCoverageDelta > 0 ||
    checklistDoneDelta > 0 ||
    readyArtifactsDelta > 0
  const hasRegression =
    regressedCount > 0 ||
    readinessDelta < 0 ||
    averageCoverageDelta < 0 ||
    checklistDoneDelta < 0 ||
    readyArtifactsDelta < 0
  const overallTrend =
    hasImprovement && hasRegression
      ? 'mixed'
      : hasImprovement
        ? 'improved'
        : hasRegression
          ? 'regressed'
          : 'unchanged'

  return {
    readinessDelta,
    checklistDoneDelta,
    averageCoverageDelta,
    readyArtifactsDelta,
    skillDiffs,
    artifactDiffs,
    improvedCount,
    regressedCount,
    overallTrend,
  }
}

const STATUS_LABELS: Record<DiffStatus, string> = {
  improved: '改善',
  regressed: '悪化',
  unchanged: '変化なし',
  added: '追加',
  removed: '削除',
}

const TREND_LABELS: Record<TeamReviewSnapshotDiff['overallTrend'], string> = {
  improved: '改善',
  regressed: '悪化',
  mixed: '混在',
  unchanged: '変化なし',
}

function signedNumber(value: number, suffix = '') {
  return `${value > 0 ? '+' : ''}${value}${suffix}`
}

function displayNumber(value: number | null, suffix = '') {
  return value === null ? 'なし' : `${value}${suffix}`
}

function displayDelta(value: number | null, suffix = '') {
  return value === null ? 'なし' : signedNumber(value, suffix)
}

function textCell(value: string) {
  return markdownText(value || 'なし')
}

export function buildSnapshotDiffMarkdown(
  baseline: TeamReviewSnapshot,
  target: TeamReviewSnapshot,
  diff: TeamReviewSnapshotDiff,
): string {
  const summaryRows = [
    ['準備度スコア', `${baseline.readinessScore}`, `${target.readinessScore}`, signedNumber(diff.readinessDelta)],
    [
      'チェックリスト完了',
      `${baseline.checklistDone} / ${baseline.checklistTotal}`,
      `${target.checklistDone} / ${target.checklistTotal}`,
      signedNumber(diff.checklistDoneDelta),
    ],
    [
      '平均カバレッジ',
      `${baseline.averageCoverage}%`,
      `${target.averageCoverage}%`,
      signedNumber(diff.averageCoverageDelta, '%'),
    ],
    [
      '準備完了作品',
      `${baseline.readyArtifacts} / ${baseline.totalArtifacts}`,
      `${target.readyArtifacts} / ${target.totalArtifacts}`,
      signedNumber(diff.readyArtifactsDelta),
    ],
  ]

  const skillRows = diff.skillDiffs.map((row) =>
    [
      textCell(row.label),
      displayNumber(row.before),
      displayNumber(row.after),
      displayDelta(row.delta),
      STATUS_LABELS[row.status],
    ].join(' | '),
  )

  const artifactRows = diff.artifactDiffs.map((row) =>
    [
      textCell(row.title),
      displayNumber(row.beforePercent, '%'),
      displayNumber(row.afterPercent, '%'),
      displayDelta(row.deltaPercent, '%'),
      textCell(row.resolvedKeys.length ? row.resolvedKeys.join(', ') : 'なし'),
      textCell(row.newlyMissingKeys.length ? row.newlyMissingKeys.join(', ') : 'なし'),
      STATUS_LABELS[row.status],
    ].join(' | '),
  )

  return [
    '# レビュースナップショット比較レポート',
    '',
    `- ベースライン: ${textCell(baseline.label)}（${textCell(baseline.exportedAt)}）`,
    `- 比較対象: ${textCell(target.label)}（${textCell(target.exportedAt)}）`,
    '',
    '## サマリー',
    '',
    '| 指標 | ベースライン | 比較対象 | 差分 |',
    '| --- | ---: | ---: | ---: |',
    ...summaryRows.map((row) => `| ${row.join(' | ')} |`),
    '',
    `- 総合判定: **${TREND_LABELS[diff.overallTrend]}**`,
    `- 改善行: ${diff.improvedCount} 件 / 悪化行: ${diff.regressedCount} 件`,
    '',
    '## スキル差分',
    '',
    ...(skillRows.length
      ? ['| トラック | ベースライン | 比較対象 | 差分 | 状態 |', '| --- | ---: | ---: | ---: | --- |', ...skillRows.map((row) => `| ${row} |`)]
      : ['スキル差分はありません。']),
    '',
    '## 作品カバレッジ差分',
    '',
    ...(artifactRows.length
      ? [
          '| 作品 | ベースライン | 比較対象 | 差分 | 解消項目 | 新規不足 | 状態 |',
          '| --- | ---: | ---: | ---: | --- | --- | --- |',
          ...artifactRows.map((row) => `| ${row} |`),
        ]
      : ['作品カバレッジ差分はありません。']),
    '',
  ].join('\n')
}

export const SAMPLE_REVIEW_SNAPSHOT_PAIR: {
  baseline: TeamReviewSnapshot
  target: TeamReviewSnapshot
} = {
  baseline: {
    schemaVersion: 1,
    exportedAt: '2025-12-10T09:00:00.000Z',
    label: '2025 年 12 月のレビュー',
    readinessScore: 58,
    checklistDone: 2,
    checklistTotal: 5,
    averageCoverage: 42,
    readyArtifacts: 0,
    totalArtifacts: 3,
    skills: [
      { trackId: 'optics', label: '光学', score: 60 },
      { trackId: 'spatial', label: '空間数学', score: 55 },
      { trackId: 'graphics', label: 'GPU', score: 48 },
      { trackId: 'pipeline', label: '実装', score: 72 },
      { trackId: 'ux', label: 'VR UX', score: 50 },
      { trackId: 'career', label: '就職実践', score: 63 },
    ],
    artifacts: [
      {
        artifactId: 'art-hand-tracking',
        title: 'ハンドトラッキング実験',
        completedCount: 2,
        totalCount: 6,
        coveragePercent: 33,
        missingKeys: ['metrics', 'snapshots', 'star', 'interview'],
      },
      {
        artifactId: 'art-foveated',
        title: 'Foveated Rendering 比較',
        completedCount: 3,
        totalCount: 6,
        coveragePercent: 50,
        missingKeys: ['reproduction', 'star', 'interview'],
      },
      {
        artifactId: 'art-audio',
        title: 'Spatial Audio 検証',
        completedCount: 2,
        totalCount: 6,
        coveragePercent: 33,
        missingKeys: ['snapshots', 'reproduction', 'star', 'interview'],
      },
    ],
  },
  target: {
    schemaVersion: 1,
    exportedAt: '2026-01-15T09:00:00.000Z',
    label: '2026 年 1 月のレビュー（サンプル）',
    readinessScore: 76,
    checklistDone: 4,
    checklistTotal: 5,
    averageCoverage: 69,
    readyArtifacts: 1,
    totalArtifacts: 3,
    skills: [
      { trackId: 'optics', label: '光学', score: 72 },
      { trackId: 'spatial', label: '空間数学', score: 66 },
      { trackId: 'graphics', label: 'GPU', score: 70 },
      { trackId: 'pipeline', label: '実装', score: 84 },
      { trackId: 'ux', label: 'VR UX', score: 50 },
      { trackId: 'career', label: '就職実践', score: 81 },
    ],
    artifacts: [
      {
        artifactId: 'art-hand-tracking',
        title: 'ハンドトラッキング実験',
        completedCount: 5,
        totalCount: 6,
        coveragePercent: 83,
        missingKeys: ['interview'],
      },
      {
        artifactId: 'art-foveated',
        title: 'Foveated Rendering 比較',
        completedCount: 6,
        totalCount: 6,
        coveragePercent: 100,
        missingKeys: [],
      },
      {
        artifactId: 'art-audio',
        title: 'Spatial Audio 検証',
        completedCount: 4,
        totalCount: 6,
        coveragePercent: 67,
        missingKeys: ['reproduction', 'interview'],
      },
    ],
  },
}
