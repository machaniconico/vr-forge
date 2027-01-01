import { benchmarkSourceLabels, metricDeltas } from './benchmarks'
import { markdownText, normalizeDashes } from './content'
import {
  portfolioThemes,
  type Benchmark,
  type PortfolioArtifact,
  type PortfolioTheme,
} from './portfolioBuilder'
import { summarizeMetricDeltas, type MetricDeltaRow } from './portfolioEvidence'

export type InterviewQaCategory = '課題と設計' | '数値と検証' | '担当範囲と制約' | '職種別深掘り'

export interface InterviewQaItem {
  id: string
  category: InterviewQaCategory
  question: string
  intent: string
  answerDraft: string
  followUp: string
}

export interface InterviewWalkthrough {
  role: PortfolioTheme
  roleLabel: string
  roleCoaching: string
  pitch1Min: string
  pitch3Min: string
  items: readonly InterviewQaItem[]
  missingPrompts: readonly string[]
}

function formatExact(value: number) {
  if (!Number.isFinite(value)) return '-'
  return value === 0 ? '0' : String(value)
}

function formatDelta(value: number) {
  if (!Number.isFinite(value)) return '-'
  if (value === 0) return '0'
  if (Number.isSafeInteger(value)) return String(value)
  return Number(value.toPrecision(12)).toString()
}

type MetricRow = MetricDeltaRow | { label: string; side: 'Before' | 'After'; value: number }

function formatPercent(value: number) {
  if (value === 0) return '0.0%'
  const magnitude = Math.abs(value)
  return `${value > 0 ? '+' : '-'}${magnitude < 0.05 ? '<0.1' : magnitude.toFixed(1)}%`
}

function formatMetricRow(row: MetricRow, provenance: string) {
  if ('side' in row) return `${row.label}: ${formatExact(row.value)}（${row.side} のみ${provenance}）`
  const before = formatExact(row.before)
  const after = formatExact(row.after)
  const delta = row.delta === null
    ? '差分は計測外'
    : row.direction === 'unchanged'
      ? '変化なし'
      : `${row.delta > 0 ? '+' : ''}${formatDelta(row.delta)}`
  const percent = row.percentChange === null ? '' : `、${formatPercent(row.percentChange)}`
  return `${row.label}: ${before} → ${after}（${delta}${percent}${provenance}）`
}

function linkedBenchmarks(artifact: PortfolioArtifact, benchmarks: readonly Benchmark[]) {
  const seen = new Set<string>()
  const linked: Benchmark[] = []
  for (const id of artifact.benchmarkIds ?? []) {
    if (seen.has(id)) continue
    seen.add(id)
    const found = benchmarks.find((benchmark) => benchmark.id === id)
    if (found) linked.push(found)
  }
  return linked
}

function deduplicateMetricKeys(metrics: Benchmark['beforeMetrics'], opposite: Benchmark['beforeMetrics']) {
  const entries = Object.entries(metrics)
  const keysByLabel = new Map<string, Map<number, string>>()
  for (const [key, value] of entries) {
    if (!Number.isFinite(value)) continue
    const label = normalizeDashes(key)
    let keysByValue = keysByLabel.get(label)
    if (!keysByValue) {
      keysByValue = new Map()
      keysByLabel.set(label, keysByValue)
    }
    const previousKey = keysByValue.get(value)
    if (previousKey === undefined || (Object.hasOwn(opposite, key) && !Object.hasOwn(opposite, previousKey))) {
      keysByValue.set(value, key)
    }
  }
  return Object.fromEntries(entries.filter(([key, value]) =>
    !Number.isFinite(value) || keysByLabel.get(normalizeDashes(key))?.get(value) === key,
  ))
}

function uniqueFiniteMetricKeys(metrics: Benchmark['beforeMetrics']) {
  const labels = new Map<string, string | null>()
  for (const [key, value] of Object.entries(metrics)) {
    if (!Number.isFinite(value)) continue
    const label = normalizeDashes(key)
    const previousKey = labels.get(label)
    if (previousKey === undefined) labels.set(label, key)
    else if (previousKey !== null && metrics[previousKey] !== value) labels.set(label, null)
  }
  return labels
}

function collectMetrics(artifact: PortfolioArtifact, benchmarks: readonly Benchmark[]) {
  const linked = linkedBenchmarks(artifact, benchmarks)
  const highlights: { key: string; row: MetricRow; provenance: string }[] = []
  let hasPairs = false

  function addMetrics(record: PortfolioArtifact | Benchmark, provenance = '') {
    const rawBefore = record.beforeMetrics ?? {}
    const rawAfter = record.afterMetrics ?? {}
    const deduplicatedBefore = deduplicateMetricKeys(rawBefore, rawAfter)
    const deduplicatedAfter = deduplicateMetricKeys(rawAfter, rawBefore)
    const beforeLabels = uniqueFiniteMetricKeys(deduplicatedBefore)
    const afterLabels = uniqueFiniteMetricKeys(deduplicatedAfter)
    const pairedLabels = new Set<string>()
    for (const [label, beforeKey] of beforeLabels) {
      const afterKey = afterLabels.get(label)
      if (beforeKey !== null && afterKey != null) pairedLabels.add(label)
    }
    const remapPairedLabels = (metrics: Benchmark['beforeMetrics'], keys: typeof beforeLabels) => Object.fromEntries(
      Object.entries(metrics).flatMap(([key, value]): [string, number][] => {
        const label = normalizeDashes(key)
        if (!pairedLabels.has(label)) return [[key, value]]
        return keys.get(label) === key ? [[label, value]] : []
      }),
    )
    const before = remapPairedLabels(deduplicatedBefore, beforeLabels)
    const after = remapPairedLabels(deduplicatedAfter, afterLabels)
    const pairs = new Map(summarizeMetricDeltas(before, after).map((row) => [row.label, row]))
    if (pairs.size) hasPairs = true

    for (const metric of metricDeltas(before, after)) {
      const label = normalizeDashes(metric.label)
      let row: MetricRow | undefined = pairs.get(metric.label)
      if (!row) {
        if (metric.before !== undefined && metric.after !== undefined) continue
        const value = metric.before ?? metric.after
        if (value === undefined || !Number.isFinite(value)) continue
        row = { label, value, side: metric.before === undefined ? 'After' : 'Before' }
      }

      const key = JSON.stringify([label, metric.before, metric.after])
      if (highlights.some((entry) => entry.key === key && entry.provenance === provenance)) continue

      if (provenance) {
        const artifactEntry = highlights.find((entry) => entry.key === key && entry.provenance === '')
        if (artifactEntry) {
          artifactEntry.provenance = provenance
          continue
        }
      }

      highlights.push({ key, row: { ...row, label }, provenance })
    }
  }

  addMetrics(artifact)
  for (const benchmark of linked) {
    const sourceLabel = benchmark.source ? benchmarkSourceLabels[benchmark.source] : '計測元未記録'
    const headsetId = normalizeDashes(trimmed(benchmark.headsetId))
    const provenance = headsetId ? `、${sourceLabel} / ${headsetId}` : `、${sourceLabel}`
    addMetrics(benchmark, normalizeDashes(provenance))
  }
  const metricText = highlights.map(({ row, provenance }) => formatMetricRow(row, provenance)).join(' / ')
  return { metricText, linked, hasPairs }
}

function trimmed(value: string | undefined | null) {
  return typeof value === 'string' ? value.trim() : ''
}

function oneLine(value: string | undefined | null, fallback: string) {
  const text = trimmed(value)
  return (text || fallback).replace(/\s+/g, ' ')
}

function sentence(value: string | undefined | null, fallback: string) {
  const text = oneLine(value, fallback)
  return /[。！？!?.]$/.test(text) ? text : `${text}。`
}

interface RoleGuidance {
  focus: string
  primary: {
    id: string
    question: string
    intent: string
    followUp: string
  }
  secondary: {
    id: string
    question: string
    intent: string
    answer: (context: InterviewContext) => string
    followUp: string
  }
}

interface InterviewContext {
  designIntent: string
  scope: string
  externalAssets: string
  result: string
  learning: string
  reproduction: string
}

const roleGuidance: Record<PortfolioTheme, RoleGuidance> = {
  graphics: {
    focus: 'GPU 時間、シェーダー (shader)、ドローコール (draw call)、LOD',
    primary: {
      id: 'role-graphics-gpu',
      question: 'GPU 時間とシェーダー、ドローコール、LOD のうち、どの項目を検討しましたか？',
      intent: 'グラフィックス職の視点で、GPU 負荷の内訳とシェーダー・描画提出・LOD の設計を確認します。',
      followUp: 'シェーダー命令数、オーバードロー、LOD 段数を比較した場合、どのような条件でしたか？',
    },
    secondary: {
      id: 'role-graphics-quality',
      question: '見た目と GPU 負荷のバランスをどう判断しましたか？',
      intent: '品質と性能のトレードオフを、設計意図・再現手順・学びから確認します。',
      answer: ({ designIntent, reproduction, result, learning }) =>
        `設計意図は${sentence(designIntent, '未記入')} 再現条件は${sentence(reproduction, '未記入')} 結果は${sentence(result, '未記入')} 学びは${sentence(learning, '未記入')}`,
      followUp: 'LOD やシェーダー バリアントを増やす場合、品質と GPU 時間をどう検証しますか？',
    },
  },
  client: {
    focus: 'フレームペーシング (frame pacing)、OpenXR、入力 (input)、ライフサイクル (lifecycle)',
    primary: {
      id: 'role-client-runtime',
      question: 'フレームペーシング、OpenXR の入力、アプリのライフサイクルのうち、どこが設計に関係しましたか？',
      intent: 'クライアント職の視点で、フレームペーシング、OpenXR、入力、ライフサイクルの整合を確認します。',
      followUp: '入力の再捕捉やポーズ復帰を検証した場合、フレーム落ちや状態不整合をどう確認しましたか？',
    },
    secondary: {
      id: 'role-client-verification',
      question: '入力の安定性やフレーム時間の変動について、どこまで検証できましたか？',
      intent: '端末上での検証手順と、再現性・制約の説明を確認します。',
      answer: ({ designIntent, scope, reproduction, result, learning }) =>
        `設計意図は${sentence(designIntent, '未記入')} 自作範囲は${sentence(scope, '未記入')} 再現条件は${sentence(reproduction, '未記入')} 結果は${sentence(result, '未記入')} 学びは${sentence(learning, '未記入')}`,
      followUp: 'フレーム時間の p95 や入力遅延を計測した場合、どの端末と条件で比較しましたか？',
    },
  },
  techart: {
    focus: '制作パイプライン (pipeline)、自動化 (automation)、VRAM、VRChat の制約',
    primary: {
      id: 'role-techart-pipeline',
      question: '制作パイプラインに自動化や VRAM・VRChat の制約が関係した場合、どう対応しましたか？',
      intent: 'テクニカルアート職の視点で、パイプライン自動化、VRAM、VRChat 制約の設計を確認します。',
      followUp: '手作業で確認した項目と、自動化した項目があれば、その入力と出力を教えてください。',
    },
    secondary: {
      id: 'role-techart-standardize',
      question: 'パイプラインの検査項目や再現手順を、チームに共有するとしたら何を伝えますか？',
      intent: '制作フローの再現性と、制約・学びの共有方法を確認します。',
      answer: ({ scope, externalAssets, reproduction, result, learning }) =>
        `自作範囲は${sentence(scope, '未記入')} 外部アセットは${sentence(externalAssets, '未記入')} 再現条件は${sentence(reproduction, '未記入')} 結果は${sentence(result, '未記入')} 学びは${sentence(learning, '未記入')}`,
      followUp: 'VRAM 使用量や VRChat 向けアセットを検査する場合、別プロジェクトでも再現するには何が必要ですか？',
    },
  },
}

export function buildInterviewWalkthrough(
  artifact: PortfolioArtifact,
  role: PortfolioTheme,
  benchmarks: readonly Benchmark[] = [],
): InterviewWalkthrough {
  const resolvedRole: PortfolioTheme = Object.hasOwn(portfolioThemes, role) ? role : 'client'
  const guidance = roleGuidance[resolvedRole]
  const roleLabel = portfolioThemes[resolvedRole]
  const roleCoaching = `面接では ${roleLabel} の観点（${guidance.focus}）から、設計判断の根拠や、該当する場合は未実施の理由を説明すると説得力が高まります。`
  const { metricText, linked, hasPairs } = collectMetrics(artifact, benchmarks)

  const title = oneLine(artifact.title, '無題')
  const category = oneLine(artifact.category, 'カテゴリ未記入')
  const targetHeadset = oneLine(artifact.targetHeadset, '対象機種未記入')
  const summary = trimmed(artifact.summary)
  const designIntent = trimmed(artifact.designIntent)
  const starProblem = trimmed(artifact.starProblem)
  const starApproach = trimmed(artifact.starApproach)
  const starResult = trimmed(artifact.starResult)
  const starLearning = trimmed(artifact.starLearning)
  const selfMadeScope = trimmed(artifact.selfMadeScope)
  const externalAssets = trimmed(artifact.externalAssets)
  const tags = (artifact.tags ?? []).map((tag) => tag.trim()).filter(Boolean)
  const tagsText = tags.length ? tags.join('、') : '技術タグ未設定'
  const reproductionSteps = (artifact.reproduction ?? []).map((step) => step.trim()).filter(Boolean)
  const reproduction = reproductionSteps.map((step, index) => `${index + 1}. ${step}`).join(' / ')

  const metricSentence = metricText
    ? `計測値は ${metricText}。`
    : 'Before / After の計測値は未登録です。'
  const benchmarkSentence = linked.length
    ? `関連ベンチマークは ${linked.map((benchmark) => `${oneLine(benchmark.title, '計測')}（${oneLine(benchmark.headsetId, '機種未記入')}）`).join('、')} です。`
    : '関連ベンチマークの登録はありません。'

  const isSample = artifact.isSample === true
  const missingPrompts: string[] = []
  if (isSample) missingPrompts.push('サンプル作品です。実面接で使う前に自分の作品内容・計測値へ置き換えてください。')
  if (!trimmed(artifact.starProblem)) missingPrompts.push('STAR の「課題」を入力してください。')
  if (!trimmed(artifact.starResult)) missingPrompts.push('STAR の「数値結果」を入力してください。')
  if (!trimmed(artifact.selfMadeScope)) missingPrompts.push('「自作範囲」を入力してください。')
  if (!trimmed(artifact.designIntent)) missingPrompts.push('「設計意図」を入力してください。')
  if (!metricText) missingPrompts.push('Before / After の計測値を登録してください。')
  else if (!hasPairs) missingPrompts.push('比較できるように、同じ項目の Before / After の計測値を両方登録してください。')

  const context: InterviewContext = {
    designIntent,
    scope: selfMadeScope,
    externalAssets,
    result: starResult,
    learning: starLearning,
    reproduction,
  }

  const items: InterviewQaItem[] = [
    {
      id: 'problem-design',
      category: '課題と設計',
      question: `${title} で最初に解いた課題と、設計意図を教えてください。`,
      intent: '課題設定の背景と、なぜその設計判断に至ったかを確認します。',
      answerDraft: `${title}（${category} / ${targetHeadset}）の概要は${sentence(summary, '未記入')} 課題は${sentence(starProblem, '未記入')} 設計意図は${sentence(designIntent, '未記入')} アプローチは${sentence(starApproach, '未記入')}`,
      followUp: 'その課題を選んだ根拠と、別の設計案を採らなかった理由は何ですか？',
    },
    {
      id: 'metrics-evidence',
      category: '数値と検証',
      question: 'Before / After の数値と、その検証方法をどう説明しますか？',
      intent: '数値の意味、計測条件、再現性を事実ベースで確認します。',
      answerDraft: `検証結果は${sentence(starResult, '未記入')} ${metricSentence} ${benchmarkSentence} 再現条件は${sentence(reproduction, '未記入')}`,
      followUp: 'この数値は実測ですか推定ですか。計測条件と、測れていない項目は何ですか？',
    },
    {
      id: 'scope-constraints',
      category: '担当範囲と制約',
      question: '自作した範囲と、外部アセット・制約はどこまでですか？',
      intent: '担当範囲の境界と、外部依存を隠さず説明できるか確認します。',
      answerDraft: `自作範囲は${sentence(selfMadeScope, '未記入')} 外部アセットは${sentence(externalAssets, '未記入')} 対象機種は ${targetHeadset}、技術タグは ${tagsText} です。学びは${sentence(starLearning, '未記入')}`,
      followUp: '外部アセットに頼らず再現できる部分と、ライセンスや差し替えの制約は何ですか？',
    },
    {
      id: guidance.primary.id,
      category: '職種別深掘り',
      question: guidance.primary.question,
      intent: guidance.primary.intent,
      answerDraft: `アプローチは${sentence(starApproach, '未記入')} ${metricSentence}`,
      followUp: guidance.primary.followUp,
    },
    {
      id: guidance.secondary.id,
      category: '職種別深掘り',
      question: guidance.secondary.question,
      intent: guidance.secondary.intent,
      answerDraft: guidance.secondary.answer(context),
      followUp: guidance.secondary.followUp,
    },
  ]

  const pitch1Min = normalizeDashes([
    isSample ? '【サンプル】' : '',
    `${title}（${category} / ${targetHeadset}）。`,
    `概要は${sentence(summary, '未記入')}`,
    `設計意図は${sentence(designIntent, '未記入')}`,
    `課題は${sentence(starProblem, '未記入')}`,
    `自作範囲は${sentence(selfMadeScope, '未記入')}`,
    metricText ? `検証では ${metricText}。` : '検証数値は未登録です。',
  ].join(''))

  const pitch3Min = normalizeDashes([
    ...(isSample ? ['【サンプル】この台本は完成見本（サンプル）に基づいています。'] : []),
    `【課題】${sentence(starProblem, '未記入')}`,
    `【設計意図】${sentence(designIntent, '未記入')}`,
    `【概要】${sentence(summary, '未記入')}`,
    `【アプローチ】${sentence(starApproach, '未記入')}`,
    `【自作範囲】${sentence(selfMadeScope, '未記入')}`,
    `【外部アセット】${sentence(externalAssets, '未記入')}`,
    `【技術タグ】${tagsText}`,
    `【再現条件】${sentence(reproduction, '未記入')}`,
    `【数値結果】${sentence(starResult, '未記入')}`,
    `【計測値】${metricSentence}${linked.length ? ` ${benchmarkSentence}` : ''}`,
    `【学び】${sentence(starLearning, '未記入')}`,
  ].join('\n'))

  const normalizedItems = items.map((item) => ({
    ...item,
    question: normalizeDashes(item.question),
    intent: normalizeDashes(item.intent),
    answerDraft: normalizeDashes(item.answerDraft),
    followUp: normalizeDashes(item.followUp),
  }))

  return {
    role: resolvedRole,
    roleLabel,
    roleCoaching,
    pitch1Min,
    pitch3Min,
    items: normalizedItems,
    missingPrompts: missingPrompts.map(normalizeDashes),
  }
}

export function buildInterviewQaMarkdown(artifact: PortfolioArtifact, walkthrough: InterviewWalkthrough): string {
  const title = markdownText(oneLine(artifact.title, '無題'))
  const lines: string[] = [
    `# ${title}${artifact.isSample === true ? '（サンプル）' : ''} 面接 Q&A・技術解説`,
    '',
    `- 職種: ${markdownText(walkthrough.roleLabel)}`,
    `- カテゴリ: ${markdownText(oneLine(artifact.category, '未記入'))}`,
    `- 対象機種: ${markdownText(oneLine(artifact.targetHeadset, '未記入'))}`,
    '',
    '## 1 分ピッチ',
    '',
    markdownText(walkthrough.pitch1Min),
    '',
    '## 3 分ウォークスルー',
    '',
    walkthrough.pitch3Min.split(/\r\n?|\n/).map(markdownText).join('\n\n'),
    '',
    '## 職種別の補足ポイント',
    '',
    markdownText(walkthrough.roleCoaching),
    '',
    '## 想定 Q&A',
    '',
  ]
  walkthrough.items.forEach((item, index) => {
    lines.push(
      `### Q${index + 1}. ${markdownText(item.question)}`,
      '',
      `- カテゴリ: ${markdownText(item.category)}`,
      `- 面接官の意図: ${markdownText(item.intent)}`,
      '',
      '**回答ドラフト**',
      '',
      markdownText(item.answerDraft),
      '',
      `**深掘り質問**: ${markdownText(item.followUp)}`,
      '',
    )
  })
  if (walkthrough.missingPrompts.length) {
    lines.push('## 補完が必要な項目', '', ...walkthrough.missingPrompts.map((prompt) => `- ${markdownText(prompt)}`), '')
  }
  return normalizeDashes(lines.join('\n').trimEnd() + '\n')
}
