import { markdownText, normalizeDashes } from './content'
import type { PortfolioArtifact, PortfolioTheme } from './portfolioBuilder'
import type { InterviewWalkthrough } from './portfolioInterviewQa'

export type PitchMode = '1min' | '3min'
export type PitchPacingStatus = 'idle' | 'short' | 'on-target' | 'over'
export type RubricCriterionId =
  | 'problem-intent'
  | 'factual-metrics'
  | 'self-made-scope'
  | 'reproduction'
  | 'role-depth'
export type MockInterviewGrade = '準備完了' | '要補強' | '基礎固め'

export interface RubricCriterion {
  id: RubricCriterionId
  label: string
  description: string
}

export interface MockInterviewSessionRecord {
  id: string
  recordedAt: string
  artifactId: string
  artifactTitle: string
  role: PortfolioTheme
  roleLabel: string
  pitchMode: PitchMode
  pitchSeconds: number
  score: number
  grade: MockInterviewGrade
  answeredCount: number
  totalQuestions: number
  checkedCount: number
}

export const RUBRIC_CRITERIA: readonly RubricCriterion[] = [
  {
    id: 'problem-intent',
    label: '課題と設計意図',
    description: '最初に解いた課題と、その設計を選んだ意図を説明できる。',
  },
  {
    id: 'factual-metrics',
    label: '数値と計測条件',
    description: 'Before / After の数値と計測条件を、実測か推定かを分けて説明できる。',
  },
  {
    id: 'self-made-scope',
    label: '自作範囲と外部依存',
    description: '自作した範囲と外部アセット、制約の境界を明示できる。',
  },
  {
    id: 'reproduction',
    label: '再現手順',
    description: '第三者が同じ結果を確認できる再現手順と条件を示せる。',
  },
  {
    id: 'role-depth',
    label: '職種別の深掘り',
    description: '志望職種に固有の観点で、設計判断の理由を答えられる。',
  },
]

const PITCH_TARGETS: Record<PitchMode, { min: number; max: number }> = {
  '1min': { min: 45, max: 75 },
  '3min': { min: 150, max: 210 },
}

export const MOCK_INTERVIEW_HISTORY_KEY = 'vr-forge.mock-interview.history.v1'
const MAX_HISTORY = 10
const GRADE_VALUES: readonly MockInterviewGrade[] = ['準備完了', '要補強', '基礎固め']

function pitchModeLabel(mode: PitchMode) {
  return mode === '3min' ? '3分' : '1分'
}

export function evaluatePitchDuration(
  mode: PitchMode,
  seconds: number,
): { status: PitchPacingStatus; targetMinSec: number; targetMaxSec: number; feedback: string } {
  const target = PITCH_TARGETS[mode] ?? PITCH_TARGETS['1min']
  const targetMinSec = target.min
  const targetMaxSec = target.max
  if (!Number.isFinite(seconds) || seconds <= 0) {
    return {
      status: 'idle',
      targetMinSec,
      targetMaxSec,
      feedback: `ピッチを計測すると、目安の ${targetMinSec} から ${targetMaxSec} 秒に対して評価します。`,
    }
  }
  if (seconds < targetMinSec) {
    return {
      status: 'short',
      targetMinSec,
      targetMaxSec,
      feedback: `目安の ${targetMinSec} から ${targetMaxSec} 秒より短めです。課題と数値の説明を足して ${targetMinSec} 秒以上を目指します。`,
    }
  }
  if (seconds <= targetMaxSec) {
    return {
      status: 'on-target',
      targetMinSec,
      targetMaxSec,
      feedback: `目安の ${targetMinSec} から ${targetMaxSec} 秒の範囲内です。この長さを保ちましょう。`,
    }
  }
  return {
    status: 'over',
    targetMinSec,
    targetMaxSec,
    feedback: `目安の ${targetMinSec} から ${targetMaxSec} 秒を超えています。要点を絞って ${targetMaxSec} 秒以内に収めます。`,
  }
}

export function scoreMockInterview(input: {
  walkthrough: InterviewWalkthrough
  answers: Record<string, string>
  rubric: Partial<Record<RubricCriterionId, boolean>>
  pitchMode: PitchMode
  pitchSeconds: number
}): {
  score: number
  grade: MockInterviewGrade
  answeredCount: number
  totalQuestions: number
  checkedCount: number
  missingCriteria: string[]
  pitchEval: { status: PitchPacingStatus; targetMinSec: number; targetMaxSec: number; feedback: string }
} {
  const answers = input.answers ?? {}
  const rubric = input.rubric ?? {}
  let checkedCount = 0
  const missingCriteria: string[] = []
  for (const criterion of RUBRIC_CRITERIA) {
    if (rubric[criterion.id] === true) checkedCount += 1
    else missingCriteria.push(criterion.label)
  }

  const totalQuestions = input.walkthrough.items.length
  let answeredCount = 0
  for (const item of input.walkthrough.items) {
    const answer = answers[item.id]
    if (typeof answer === 'string' && answer.trim().length > 0) answeredCount += 1
  }

  const rubricPoints = checkedCount * 12
  const answeredPoints = totalQuestions > 0 ? Math.round((answeredCount / totalQuestions) * 25) : 0
  const pitchEval = evaluatePitchDuration(input.pitchMode, input.pitchSeconds)
  const pitchPoints =
    pitchEval.status === 'on-target' ? 15 : pitchEval.status === 'short' || pitchEval.status === 'over' ? 8 : 0
  const score = Math.min(100, Math.max(0, rubricPoints + answeredPoints + pitchPoints))
  const grade: MockInterviewGrade = score >= 80 ? '準備完了' : score >= 50 ? '要補強' : '基礎固め'

  return {
    score,
    grade,
    answeredCount,
    totalQuestions,
    checkedCount,
    missingCriteria,
    pitchEval,
  }
}

export function buildMockInterviewReportMarkdown(input: {
  artifact: PortfolioArtifact
  walkthrough: InterviewWalkthrough
  answers: Record<string, string>
  rubric: Partial<Record<RubricCriterionId, boolean>>
  pitchMode: PitchMode
  pitchSeconds: number
  recordedAt?: string
}): string {
  const { artifact, walkthrough, answers, rubric, pitchMode, pitchSeconds } = input
  const scoring = scoreMockInterview({ walkthrough, answers, rubric, pitchMode, pitchSeconds })
  const recordedAt = normalizeDashes(input.recordedAt ?? new Date().toISOString())
  const title = markdownText(artifact.title || '無題')
  const lines: string[] = [
    `# ${title}${artifact.isSample === true ? '（サンプル）' : ''} 模擬面接レポート`,
    '',
    `- 記録日時: ${markdownText(recordedAt)}`,
    `- 職種: ${markdownText(walkthrough.roleLabel)}`,
    `- カテゴリ: ${markdownText(artifact.category || '未記入')}`,
    `- 対象機種: ${markdownText(artifact.targetHeadset || '未記入')}`,
    '',
    '## スコア',
    '',
    `- 総合: ${scoring.score} / 100`,
    `- 判定: ${markdownText(scoring.grade)}`,
    `- 回答済み: ${scoring.answeredCount} / ${scoring.totalQuestions}`,
    `- 自己評価チェック: ${scoring.checkedCount} / ${RUBRIC_CRITERIA.length}`,
    `- ピッチ: ${pitchModeLabel(pitchMode)}（${Number.isFinite(pitchSeconds) ? Math.max(0, Math.floor(pitchSeconds)) : 0} 秒）`,
    `- ピッチ評価: ${markdownText(scoring.pitchEval.feedback)}`,
    '',
  ]

  if (artifact.isSample === true) {
    lines.push(
      '> このレポートはサンプル作品に基づく模擬面接の記録です。実面接の前に自分の作品内容と計測値へ置き換えてください。',
      '',
    )
  }

  lines.push('## 自己評価チェック', '')
  for (const criterion of RUBRIC_CRITERIA) {
    const checked = rubric[criterion.id] === true
    lines.push(
      `- [${checked ? 'x' : ' '}] ${markdownText(criterion.label)}: ${markdownText(criterion.description)}`,
    )
  }
  lines.push('')
  if (scoring.missingCriteria.length) {
    lines.push('### 未確認の観点', '', ...scoring.missingCriteria.map((label) => `- ${markdownText(label)}`), '')
  }

  lines.push(
    '## ピッチ',
    '',
    markdownText(pitchMode === '3min' ? walkthrough.pitch3Min : walkthrough.pitch1Min),
    '',
    '## 想定 Q&A と回答メモ',
    '',
  )
  walkthrough.items.forEach((item, index) => {
    const rawAnswer = answers[item.id]
    const answer = typeof rawAnswer === 'string' ? rawAnswer.trim() : ''
    lines.push(
      `### Q${index + 1}. ${markdownText(item.question)}`,
      '',
      `- カテゴリ: ${markdownText(item.category)}`,
      `- 面接官の意図: ${markdownText(item.intent)}`,
      '',
      '**回答メモ**',
      '',
      answer ? markdownText(answer) : '未記入',
      '',
      `**深掘り質問**: ${markdownText(item.followUp)}`,
      '',
      '**回答ドラフト（参考）**',
      '',
      markdownText(item.answerDraft),
      '',
    )
  })

  if (walkthrough.missingPrompts.length) {
    lines.push(
      '## 補完が必要な項目',
      '',
      ...walkthrough.missingPrompts.map((prompt) => `- ${markdownText(prompt)}`),
      '',
    )
  }

  return normalizeDashes(lines.join('\n').trimEnd() + '\n')
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0
}

function parseRecord(value: unknown): MockInterviewSessionRecord | null {
  if (!isRecord(value)) return null
  const {
    id,
    recordedAt,
    artifactId,
    artifactTitle,
    role,
    roleLabel,
    pitchMode,
    pitchSeconds,
    score,
    grade,
    answeredCount,
    totalQuestions,
    checkedCount,
  } = value
  if (
    !isNonEmptyString(id) ||
    !isNonEmptyString(recordedAt) ||
    typeof artifactId !== 'string' ||
    typeof artifactTitle !== 'string' ||
    typeof role !== 'string' ||
    !Object.hasOwn({ graphics: true, client: true, techart: true }, role) ||
    typeof roleLabel !== 'string' ||
    (pitchMode !== '1min' && pitchMode !== '3min') ||
    !isFiniteNumber(pitchSeconds) ||
    pitchSeconds < 0 ||
    !isFiniteNumber(score) ||
    score < 0 ||
    score > 100 ||
    !GRADE_VALUES.includes(grade as MockInterviewGrade) ||
    !isFiniteNumber(answeredCount) ||
    answeredCount < 0 ||
    !isFiniteNumber(totalQuestions) ||
    totalQuestions < 0 ||
    !isFiniteNumber(checkedCount) ||
    checkedCount < 0
  ) {
    return null
  }
  return {
    id,
    recordedAt,
    artifactId,
    artifactTitle,
    role: role as PortfolioTheme,
    roleLabel,
    pitchMode,
    pitchSeconds,
    score,
    grade: grade as MockInterviewGrade,
    answeredCount,
    totalQuestions,
    checkedCount,
  }
}

function decodeMockInterviewHistory(raw: string | null): MockInterviewSessionRecord[] {
  if (raw === null) return []
  const parsed: unknown = JSON.parse(raw)
  if (!Array.isArray(parsed)) throw new TypeError('Mock interview history must be an array')
  const records: MockInterviewSessionRecord[] = []
  for (const entry of parsed) {
    const record = parseRecord(entry)
    if (record) records.push(record)
    if (records.length >= MAX_HISTORY) break
  }
  return records
}

export function parseMockInterviewHistory(raw: string | null): MockInterviewSessionRecord[] {
  try {
    return decodeMockInterviewHistory(raw)
  } catch {
    return []
  }
}

export function appendMockInterviewHistory(
  list: readonly MockInterviewSessionRecord[],
  record: MockInterviewSessionRecord,
  limit = MAX_HISTORY,
): MockInterviewSessionRecord[] {
  const cap = Number.isFinite(limit)
    ? Math.max(0, Math.min(MAX_HISTORY, Math.floor(limit)))
    : MAX_HISTORY
  return [record, ...list].slice(0, cap)
}

function historyStorage(): Storage | null {
  try {
    if (typeof window === 'undefined') return null
    return window.localStorage
  } catch {
    return null
  }
}

export function loadMockInterviewHistoryState():
  | { ok: true; records: MockInterviewSessionRecord[] }
  | { ok: false; records: MockInterviewSessionRecord[]; error: string } {
  const storage = historyStorage()
  if (!storage) return { ok: true, records: [] }
  try {
    return { ok: true, records: decodeMockInterviewHistory(storage.getItem(MOCK_INTERVIEW_HISTORY_KEY)) }
  } catch {
    return {
      ok: false,
      records: [],
      error: '保存済みの履歴データが破損しているため読み込めませんでした。履歴を消去して初期化してください。',
    }
  }
}

export function loadMockInterviewHistory(): MockInterviewSessionRecord[] {
  return loadMockInterviewHistoryState().records
}

export function accumulateElapsedMs(accumulatedMs: number, startedAt: number | null, now: number): number {
  const base = Number.isFinite(accumulatedMs) ? Math.max(0, accumulatedMs) : 0
  if (startedAt === null || !Number.isFinite(startedAt) || !Number.isFinite(now)) return base
  return base + Math.max(0, now - startedAt)
}

export function elapsedSecondsFromMs(ms: number): number {
  return Number.isFinite(ms) ? Math.max(0, Math.floor(ms / 1000)) : 0
}

export function persistMockInterviewRecord(
  record: MockInterviewSessionRecord,
  limit = MAX_HISTORY,
): { ok: true; records: MockInterviewSessionRecord[] } | { ok: false; error: string } {
  const storage = historyStorage()
  if (!storage) return { ok: false, error: 'ストレージを利用できません' }

  let history: MockInterviewSessionRecord[]
  try {
    history = decodeMockInterviewHistory(storage.getItem(MOCK_INTERVIEW_HISTORY_KEY))
  } catch {
    return { ok: false, error: '既存の履歴を読み込めません' }
  }

  const records = appendMockInterviewHistory(history, record, limit)
  try {
    storage.setItem(MOCK_INTERVIEW_HISTORY_KEY, JSON.stringify(records))
    return { ok: true, records }
  } catch {
    return { ok: false, error: 'ストレージに書き込めません' }
  }
}

export function saveMockInterviewHistory(list: readonly MockInterviewSessionRecord[]): boolean {
  const storage = historyStorage()
  if (!storage) return false
  try {
    storage.setItem(MOCK_INTERVIEW_HISTORY_KEY, JSON.stringify(list.slice(0, MAX_HISTORY)))
    return true
  } catch {
    // Quota, private mode, and SSR environments cannot persist the history.
    return false
  }
}

export function clearMockInterviewHistory(): boolean {
  const storage = historyStorage()
  if (!storage) return false
  try {
    storage.removeItem(MOCK_INTERVIEW_HISTORY_KEY)
    return true
  } catch {
    return false
  }
}
