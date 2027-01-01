import { useEffect, useMemo, useState } from 'react'
import { Bot, Copy, Download, Pause, Play, RotateCcw, Save, Trash2 } from 'lucide-react'
import { app, hub } from '@/components/ui/common'
import { normalizeDashes } from '@/core/content'
import { errorMessage, formatTimestamp } from '@/core/display'
import {
  accumulateElapsedMs,
  buildMockInterviewReportMarkdown,
  clearMockInterviewHistory,
  elapsedSecondsFromMs,
  evaluatePitchDuration,
  loadMockInterviewHistoryState,
  persistMockInterviewRecord,
  RUBRIC_CRITERIA,
  scoreMockInterview,
  type MockInterviewSessionRecord,
  type PitchMode,
  type PitchPacingStatus,
  type RubricCriterionId,
} from '@/core/mockInterview'
import {
  portfolioThemes,
  type Benchmark,
  type PortfolioArtifact,
  type PortfolioTheme,
} from '@/core/portfolioBuilder'
import { buildInterviewWalkthrough } from '@/core/portfolioInterviewQa'
import { SAMPLE_ARTIFACTS, SAMPLE_BENCHMARKS } from '@/data/samplePortfolio'
import { exportTextFile } from '@/lib/tauriBridge'
import { useAppStore } from '@/store/useAppStore'

const roleOrder: readonly PortfolioTheme[] = ['graphics', 'client', 'techart']

const PACING_LABELS: Record<PitchPacingStatus, string> = {
  idle: '待機中',
  short: '短め',
  'on-target': '目標範囲',
  over: '長め',
}

const PACING_CLASSES: Record<PitchPacingStatus, string> = {
  idle: 'text-muted-foreground',
  short: 'text-warning',
  'on-target': 'text-success',
  over: 'text-warning',
}

function formatClock(totalSeconds: number) {
  const seconds = Number.isFinite(totalSeconds) ? Math.max(0, Math.floor(totalSeconds)) : 0
  const minutes = Math.floor(seconds / 60)
  const remainder = seconds % 60
  return `${String(minutes).padStart(2, '0')}:${String(remainder).padStart(2, '0')}`
}

function mergeArtifacts(storeArtifacts: readonly PortfolioArtifact[]): PortfolioArtifact[] {
  const merged: PortfolioArtifact[] = []
  const seen = new Set<string>()
  for (const item of [...storeArtifacts, ...SAMPLE_ARTIFACTS]) {
    if (seen.has(item.id)) continue
    seen.add(item.id)
    merged.push(item)
  }
  return merged
}

function mergeBenchmarks(storeBenchmarks: readonly Benchmark[]): Benchmark[] {
  const merged: Benchmark[] = []
  const seen = new Set<string>()
  for (const item of [...storeBenchmarks, ...SAMPLE_BENCHMARKS]) {
    if (seen.has(item.id)) continue
    seen.add(item.id)
    merged.push(item)
  }
  return merged
}

function createSessionId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  return `mock-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

export function MockInterviewSimulator() {
  const storeArtifacts = useAppStore((state) => state.artifacts)
  const storeBenchmarks = useAppStore((state) => state.benchmarks)
  const deepLinkArtifactId = useAppStore((s) => s.deepLinkPayload?.presetParams.artifactId)
  const artifacts = useMemo(() => mergeArtifacts(storeArtifacts), [storeArtifacts])
  const benchmarks = useMemo(() => mergeBenchmarks(storeBenchmarks), [storeBenchmarks])

  const [artifactId, setArtifactId] = useState(typeof deepLinkArtifactId === 'string' ? deepLinkArtifactId : '')
  const [role, setRole] = useState<PortfolioTheme>('graphics')
  const [pitchMode, setPitchMode] = useState<PitchMode>('1min')
  const [running, setRunning] = useState(false)
  const [accumulatedMs, setAccumulatedMs] = useState(0)
  const [startedAt, setStartedAt] = useState<number | null>(null)
  const [nowMs, setNowMs] = useState(() => Date.now())
  const [answers, setAnswers] = useState<Record<string, string>>({})
  const [rubric, setRubric] = useState<Partial<Record<RubricCriterionId, boolean>>>({})
  const [historyState, setHistoryState] = useState(loadMockInterviewHistoryState)
  const history = historyState.records
  const historyError = historyState.ok ? null : historyState.error
  const [busy, setBusy] = useState<'copy' | 'export' | ''>('')

  const artifact = artifacts.find((item) => item.id === artifactId) ?? artifacts[0] ?? SAMPLE_ARTIFACTS[0]
  const walkthrough = useMemo(() => buildInterviewWalkthrough(artifact, role, benchmarks), [artifact, role, benchmarks])
  const linkedArtifactId = artifacts.find((item) => item.id === deepLinkArtifactId)?.id

  useEffect(() => {
    if (linkedArtifactId !== undefined) setArtifactId(linkedArtifactId)
  }, [linkedArtifactId])

  useEffect(() => {
    setAnswers({})
    setRubric({})
    setRunning(false)
    setAccumulatedMs(0)
    setStartedAt(null)
    setNowMs(Date.now())
  }, [artifact.id])

  useEffect(() => {
    if (!running) return
    const timer = window.setInterval(() => setNowMs(Date.now()), 200)
    return () => window.clearInterval(timer)
  }, [running])

  const totalMs = accumulateElapsedMs(accumulatedMs, running ? startedAt : null, nowMs)
  const seconds = elapsedSecondsFromMs(totalMs)
  const pitchEval = evaluatePitchDuration(pitchMode, seconds)
  const scoring = scoreMockInterview({
    walkthrough,
    answers,
    rubric,
    pitchMode,
    pitchSeconds: seconds,
  })
  const markdown = useMemo(
    () => buildMockInterviewReportMarkdown({ artifact, walkthrough, answers, rubric, pitchMode, pitchSeconds: seconds }),
    [artifact, walkthrough, answers, rubric, pitchMode, seconds],
  )

  function startTimer() {
    if (running) return
    const current = Date.now()
    setStartedAt(current)
    setNowMs(current)
    setRunning(true)
  }

  function pauseTimer() {
    if (!running) return
    const current = Date.now()
    setAccumulatedMs((previous) => accumulateElapsedMs(previous, startedAt, current))
    setStartedAt(null)
    setNowMs(current)
    setRunning(false)
  }

  function changePitchMode(next: PitchMode) {
    setPitchMode(next)
    setRunning(false)
    setAccumulatedMs(0)
    setStartedAt(null)
    setNowMs(Date.now())
  }

  function resetTimer() {
    setRunning(false)
    setAccumulatedMs(0)
    setStartedAt(null)
    setNowMs(Date.now())
  }

  function buildAiPrompt() {
    const pitchLabel = pitchMode === '3min' ? '3分' : '1分'
    return normalizeDashes([
      '以下は模擬面接の記録です。作品の事実と登録済みの数値だけを使って、回答メモの改善点と面接官からの追加質問を3点ずつ挙げてください。数値や実績を新しく作らないでください。',
      `職種: ${walkthrough.roleLabel}`,
      `作品: ${artifact.title}`,
      `ピッチ: ${pitchLabel} / ${seconds} 秒（${PACING_LABELS[pitchEval.status]}）`,
      `自己評価スコア: ${scoring.score} / 100（${scoring.grade}）`,
      scoring.missingCriteria.length
        ? `未確認の観点: ${scoring.missingCriteria.join('、')}`
        : '未確認の観点: なし',
      ...walkthrough.items.flatMap((item, index) => [
        `Q${index + 1}. ${item.question}`,
        `回答メモ: ${answers[item.id]?.trim() || '未記入'}`,
        `模範回答ドラフト: ${item.answerDraft}`,
      ]),
    ].join('\n'))
  }

  function recordSession() {
    const recordNow = Date.now()
    const currentMs = accumulateElapsedMs(accumulatedMs, running ? startedAt : null, recordNow)
    const currentSeconds = elapsedSecondsFromMs(currentMs)
    const evaluation = scoreMockInterview({ walkthrough, answers, rubric, pitchMode, pitchSeconds: currentSeconds })
    const record: MockInterviewSessionRecord = {
      id: createSessionId(),
      recordedAt: new Date(recordNow).toISOString(),
      artifactId: artifact.id,
      artifactTitle: artifact.title,
      role,
      roleLabel: walkthrough.roleLabel,
      pitchMode,
      pitchSeconds: currentSeconds,
      score: evaluation.score,
      grade: evaluation.grade,
      answeredCount: evaluation.answeredCount,
      totalQuestions: evaluation.totalQuestions,
      checkedCount: evaluation.checkedCount,
    }
    const result = persistMockInterviewRecord(record)
    if (result.ok) {
      setHistoryState(result)
      if (running) setNowMs(recordNow)
      app().pushToast({ level: 'success', message: '模擬面接の結果を記録しました' })
    } else {
      setHistoryState({ ok: false, records: history, error: result.error })
      app().pushToast({
        level: 'error',
        message: `模擬面接の結果を保存できませんでした（${result.error}）`,
      })
    }
  }

  function clearHistory() {
    if (clearMockInterviewHistory()) {
      setHistoryState({ ok: true, records: [] })
      app().pushToast({ level: 'success', message: '模擬面接の履歴を消去しました' })
    } else {
      app().pushToast({
        level: 'error',
        message: '模擬面接の履歴を消去できませんでした（ストレージを利用できません）',
      })
    }
  }

  async function copyMarkdown() {
    setBusy('copy')
    try {
      await navigator.clipboard.writeText(markdown)
      app().pushToast({ level: 'success', message: '模擬面接レポートの Markdown をコピーしました' })
    } catch (error) {
      app().pushToast({ level: 'error', message: errorMessage(error, 'Markdown をコピーできませんでした') })
    } finally {
      setBusy('')
    }
  }

  async function exportMarkdown() {
    setBusy('export')
    try {
      const path = await exportTextFile('mock-interview.md', markdown)
      if (path) app().pushToast({ level: 'success', message: `${path} を書き出しました` })
    } catch (error) {
      app().pushToast({ level: 'error', message: errorMessage(error, 'Markdown を書き出せませんでした') })
    } finally {
      setBusy('')
    }
  }

  return (
    <div className="stack py-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <label className="field min-w-0 flex-[1_1_280px]">
          <span className="text-xs text-muted-foreground">作品</span>
          <select
            aria-label="模擬面接の作品"
            className="w-full min-w-[min(280px,100%)]"
            value={artifact.id}
            onChange={(event) => setArtifactId(event.target.value)}
          >
            {artifacts.map((item) => (
              <option key={item.id} value={item.id}>
                {item.title}
                {item.isSample ? '（サンプル）' : ''}
              </option>
            ))}
          </select>
        </label>
        <div className="segmented self-end!" role="group" aria-label="職種">
          {roleOrder.map((key) => (
            <button
              type="button"
              key={key}
              className="whitespace-normal"
              aria-pressed={role === key}
              onClick={() => setRole(key)}
            >
              {portfolioThemes[key]}
            </button>
          ))}
        </div>
      </div>

      <section className="panel p-3 stack gap-2" aria-label="ピッチタイマー">
        <div className="spread flex-wrap gap-2">
          <h3 className="text-sm">ピッチタイマー</h3>
          <div className="segmented" role="group" aria-label="ピッチの長さ">
            <button
              type="button"
              aria-pressed={pitchMode === '1min'}
              onClick={() => changePitchMode('1min')}
            >
              1分
            </button>
            <button
              type="button"
              aria-pressed={pitchMode === '3min'}
              onClick={() => changePitchMode('3min')}
            >
              3分
            </button>
          </div>
        </div>
        <div className="spread flex-wrap gap-2">
          <span className="num tabular-nums text-3xl font-semibold" role="timer" aria-label="経過時間">
            {formatClock(seconds)}
          </span>
          <span className={`text-xs ${PACING_CLASSES[pitchEval.status]}`}>
            {PACING_LABELS[pitchEval.status]}
          </span>
        </div>
        <p className="text-xs text-muted-foreground" role="status">
          {pitchEval.feedback}
        </p>
        <div className="row flex-wrap">
          <button type="button" className="primary" disabled={running} onClick={startTimer}>
            <Play size={14} aria-hidden="true" />
            開始
          </button>
          <button type="button" disabled={!running} onClick={pauseTimer}>
            <Pause size={14} aria-hidden="true" />
            一時停止
          </button>
          <button type="button" disabled={totalMs === 0 && !running} onClick={resetTimer}>
            <RotateCcw size={14} aria-hidden="true" />
            リセット
          </button>
        </div>
        <details>
          <summary>参考スクリプト（{pitchMode === '3min' ? '3分' : '1分'}）</summary>
          <p className="text-sm whitespace-pre-wrap">
            {pitchMode === '3min' ? walkthrough.pitch3Min : walkthrough.pitch1Min}
          </p>
        </details>
      </section>

      <section className="stack gap-2" aria-label="想定 Q&A">
        <h3 className="text-sm">想定 Q&A（回答メモ）</h3>
        {walkthrough.items.map((item, index) => (
          <article key={item.id} className="border rounded-[8px] p-3 stack gap-2">
            <div className="spread flex-wrap gap-2">
              <h4 className="text-sm">
                Q{index + 1}. {item.question}
              </h4>
              <span className="text-xs text-muted-foreground">{item.category}</span>
            </div>
            <p className="text-xs text-muted-foreground">意図: {item.intent}</p>
            <label className="field">
              <span className="text-xs text-muted-foreground">回答メモ</span>
              <textarea
                rows={3}
                value={answers[item.id] ?? ''}
                onChange={(event) => {
                  const value = event.target.value
                  setAnswers((current) => ({ ...current, [item.id]: value }))
                }}
              />
            </label>
            <p className="text-xs text-muted-foreground">深掘り: {item.followUp}</p>
            <details>
              <summary>模範回答ドラフト</summary>
              <p className="text-sm whitespace-pre-wrap">{item.answerDraft}</p>
            </details>
          </article>
        ))}
      </section>

      <section className="border rounded-[8px] p-3 stack gap-2" aria-label="自己評価チェック">
        <div className="spread flex-wrap gap-2">
          <h3 className="text-sm">自己評価チェック</h3>
          <span className="num text-xs text-muted-foreground">
            {scoring.checkedCount} / {RUBRIC_CRITERIA.length}
          </span>
        </div>
        {RUBRIC_CRITERIA.map((criterion) => (
          <label key={criterion.id} className="row items-start gap-2">
            <input
              type="checkbox"
              checked={rubric[criterion.id] === true}
              onChange={(event) => {
                const checked = event.currentTarget.checked
                setRubric((current) => ({ ...current, [criterion.id]: checked }))
              }}
            />
            <span className="stack gap-1">
              <strong className="text-sm">{criterion.label}</strong>
              <span className="text-xs text-muted-foreground">{criterion.description}</span>
            </span>
          </label>
        ))}
      </section>

      <section className="border rounded-[8px] p-3 stack gap-1" aria-label="現在のスコア" role="status">
        <div className="spread flex-wrap gap-2">
          <strong className="text-sm">現在のスコア</strong>
          <span className="num text-lg tabular-nums">
            {scoring.score} / 100
          </span>
        </div>
        <div className="row flex-wrap text-xs text-muted-foreground">
          <span
            className={
              scoring.grade === '準備完了'
                ? 'text-success'
                : scoring.grade === '要補強'
                  ? 'text-warning'
                  : 'text-muted-foreground'
            }
          >
            {scoring.grade}
          </span>
          <span className="num">
            回答 {scoring.answeredCount} / {scoring.totalQuestions}
          </span>
          <span className="num">
            チェック {scoring.checkedCount} / {RUBRIC_CRITERIA.length}
          </span>
        </div>
        {scoring.missingCriteria.length > 0 && (
          <p className="text-xs text-warning">未確認の観点: {scoring.missingCriteria.join('、')}</p>
        )}
      </section>

      <div className="row flex-wrap">
        <button type="button" className="primary" disabled={!!busy} onClick={recordSession}>
          <Save size={14} aria-hidden="true" />
          結果を記録
        </button>
        <button type="button" disabled={!!busy} onClick={() => void copyMarkdown()}>
          <Copy size={14} aria-hidden="true" />
          {busy === 'copy' ? 'コピー中' : 'Markdown をコピー'}
        </button>
        <button type="button" disabled={!!busy} onClick={() => void exportMarkdown()}>
          <Download size={14} aria-hidden="true" />
          {busy === 'export' ? '書き出し中' : '.md を書き出し'}
        </button>
        <button type="button" onClick={() => hub(buildAiPrompt())}>
          <Bot size={14} aria-hidden="true" />
          AI で模擬面接講評
        </button>
      </div>

      <section className="stack gap-2" aria-label="最近の記録">
        <div className="spread flex-wrap gap-2">
          <h3 className="text-sm">
            最近の記録{' '}
            <span className="num text-xs text-muted-foreground">{history.length} / 10</span>
          </h3>
          <button type="button" className="destructive" disabled={history.length === 0 && !historyError} onClick={clearHistory}>
            <Trash2 size={14} aria-hidden="true" />
            履歴を消去
          </button>
        </div>
        {historyError && <p className="text-xs text-warning" role="status">{historyError}</p>}
        {history.length > 0 ? (
          <ul className="stack gap-1">
            {history.slice(0, 10).map((record) => (
              <li key={record.id} className="border rounded-[8px] p-2 stack gap-1">
                <div className="spread flex-wrap gap-2">
                  <strong className="text-sm">{record.artifactTitle}</strong>
                  <span className="num text-xs">{record.score} / 100</span>
                </div>
                <div className="row flex-wrap text-xs text-muted-foreground">
                  <span>{record.grade}</span>
                  <span>{record.roleLabel}</span>
                  <span className="num">
                    {record.pitchMode === '3min' ? '3分' : '1分'} / {formatClock(record.pitchSeconds)}
                  </span>
                  <span className="num">
                    回答 {record.answeredCount} / {record.totalQuestions}
                  </span>
                  <span>{formatTimestamp(record.recordedAt)}</span>
                </div>
              </li>
            ))}
          </ul>
        ) : !historyError && (
          <p className="text-xs text-muted-foreground">記録はまだありません。</p>
        )}
      </section>
    </div>
  )
}
