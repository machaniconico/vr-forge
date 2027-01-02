import { useMemo, useRef, useState, type ReactNode } from 'react'
import { ArrowLeftRight, Copy, Save, TriangleAlert } from 'lucide-react'
import { useShallow } from 'zustand/react/shallow'
import { StatusIndicator, type StatusTone } from '@/components/instruments/StatusIndicator'
import { fail, toast } from '@/components/ui/common'
import { errorMessage } from '@/core/display'
import { evaluateEvidenceCoverage } from '@/core/evidenceCoverage'
import { loadMockInterviewHistory } from '@/core/mockInterview'
import {
  MAX_REVIEW_SNAPSHOT_BYTES,
  SAMPLE_REVIEW_SNAPSHOT_PAIR,
  buildSnapshotDiffMarkdown,
  buildTeamReviewSnapshot,
  diffTeamReviewSnapshots,
  parseTeamReviewSnapshot,
  type ArtifactCoverageDiffRow,
  type ReviewSnapshotReadinessInput,
  type SkillDiffRow,
  type TeamReviewSnapshot,
  type TeamReviewSnapshotDiff,
} from '@/core/reviewSnapshotDiff'
import { exportTextFile } from '@/lib/tauriBridge'
import { useAppStore } from '@/store/useAppStore'

const EMPTY_READINESS: ReviewSnapshotReadinessInput = {
  score: 0,
  checklist: [],
  skills: [],
}

const STATUS_LABELS: Record<SkillDiffRow['status'], string> = {
  improved: '改善',
  regressed: '悪化',
  unchanged: '変化なし',
  added: '追加',
  removed: '削除',
}

const TREND_META: Record<
  TeamReviewSnapshotDiff['overallTrend'],
  { label: string; tone: StatusTone; className: string }
> = {
  improved: { label: '改善', tone: 'ok', className: 'text-success' },
  regressed: { label: '悪化', tone: 'error', className: 'text-destructive' },
  mixed: { label: '混在', tone: 'warn', className: 'text-warning' },
  unchanged: { label: '変化なし', tone: 'off', className: 'text-muted-foreground' },
}

function deltaClassName(value: number) {
  return value > 0 ? 'text-success' : value < 0 ? 'text-destructive' : 'text-muted-foreground'
}

function statusClassName(status: SkillDiffRow['status'] | ArtifactCoverageDiffRow['status']) {
  if (status === 'improved' || status === 'added') return 'text-success'
  if (status === 'regressed' || status === 'removed') return 'text-destructive'
  return 'text-muted-foreground'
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

function Kpi({
  label,
  value,
  detail,
  valueClassName,
}: {
  label: string
  value: ReactNode
  detail: string
  valueClassName?: string
}) {
  return (
    <div className="stack !gap-0.5 rounded-[8px] border border-border bg-surface-0 px-3 py-2">
      <span className="text-[12px] text-muted-foreground">{label}</span>
      <span className={'num tabular-nums font-semibold ' + (valueClassName ?? '')}>{value}</span>
      <span className="num text-[12px] text-muted-foreground tabular-nums">{detail}</span>
    </div>
  )
}

export function SnapshotDiffPanel({ readiness }: { readiness?: ReviewSnapshotReadinessInput }) {
  const [baseline, setBaseline] = useState<TeamReviewSnapshot | null>(null)
  const [comparison, setComparison] = useState<{
    baseline: TeamReviewSnapshot
    target: TeamReviewSnapshot
  } | null>(null)
  const [error, setError] = useState('')
  const baselineInputRef = useRef<HTMLInputElement>(null)

  const input = useAppStore(
    useShallow((s) => ({ artifacts: s.artifacts, snapshots: s.snapshots, benchmarks: s.benchmarks })),
  )
  const mockHistory = useMemo(() => loadMockInterviewHistory(), [])
  const coverage = useMemo(
    () => evaluateEvidenceCoverage({ ...input, mockHistory }),
    [input, mockHistory],
  )
  const current = useMemo(
    () => buildTeamReviewSnapshot({ readiness: readiness ?? EMPTY_READINESS, coverage }),
    [readiness, coverage],
  )
  const report = useMemo(() => {
    if (!comparison) return null
    const diff = diffTeamReviewSnapshots(comparison.baseline, comparison.target)
    return {
      diff,
      markdown: buildSnapshotDiffMarkdown(comparison.baseline, comparison.target, diff),
    }
  }, [comparison])

  async function copyCurrentJson() {
    try {
      await navigator.clipboard.writeText(JSON.stringify(current, null, 2))
      toast('現在のワークスペース JSON をコピーしました')
    } catch (copyError) {
      fail(copyError)
    }
  }

  async function saveCurrentJson() {
    try {
      const exported = await exportTextFile('review-snapshot.json', JSON.stringify(current, null, 2))
      if (exported) toast('レビュースナップショットを保存しました')
    } catch (saveError) {
      fail(saveError)
    }
  }

  async function copyMarkdown() {
    if (!report) return
    try {
      await navigator.clipboard.writeText(report.markdown)
      toast('比較レポートの Markdown をコピーしました')
    } catch (copyError) {
      fail(copyError)
    }
  }

  async function saveMarkdown() {
    if (!report) return
    try {
      const exported = await exportTextFile('review-snapshot-diff.md', report.markdown)
      if (exported) toast('比較レポートの Markdown を保存しました')
    } catch (saveError) {
      fail(saveError)
    }
  }

  async function loadBaselineFile(file: File) {
    setError('')
    try {
      if (file.size > MAX_REVIEW_SNAPSHOT_BYTES) {
        throw new Error('レビュースナップショットが 2 MiB を超えています。')
      }
      const parsed = parseTeamReviewSnapshot(await file.text())
      setBaseline(parsed)
      setComparison(null)
      toast('ベースラインスナップショットを読み込みました')
    } catch (loadError) {
      setError(errorMessage(loadError, 'ベースラインを読み込めませんでした'))
    }
  }

  function loadSample() {
    setError('')
    setBaseline(SAMPLE_REVIEW_SNAPSHOT_PAIR.baseline)
    setComparison({
      baseline: SAMPLE_REVIEW_SNAPSHOT_PAIR.baseline,
      target: SAMPLE_REVIEW_SNAPSHOT_PAIR.target,
    })
  }

  function compareCurrent() {
    if (!baseline) return
    setError('')
    setComparison({ baseline, target: current })
  }

  const trend = report ? TREND_META[report.diff.overallTrend] : null

  return (
    <section aria-labelledby="snapshot-diff-heading" className="panel">
      <div className="spread flex-wrap gap-2 px-5 py-3 border-b border-border">
        <div className="stack !gap-0.5">
          <h2 id="snapshot-diff-heading">共有用レビュースナップショット比較</h2>
          <span className="text-[12px] text-muted-foreground">
            現在の準備度と作品カバレッジを JSON に保存し、ベースラインと差分比較します。
          </span>
        </div>
        <div className="row flex-wrap">
          <button type="button" onClick={() => void copyCurrentJson()}>
            <Copy aria-hidden />
            JSON コピー
          </button>
          <button type="button" onClick={() => void saveCurrentJson()}>
            <Save aria-hidden />
            .json 保存
          </button>
          <button type="button" disabled={!report} onClick={() => void copyMarkdown()}>
            <Copy aria-hidden />
            Markdown コピー
          </button>
          <button type="button" disabled={!report} onClick={() => void saveMarkdown()}>
            <Save aria-hidden />
            .md 保存
          </button>
        </div>
      </div>

      <div className="stack !gap-3 px-5 py-4">
        <div className="spread flex-wrap gap-2 rounded-[8px] border border-border bg-surface-0 px-3 py-2">
          <div className="row flex-wrap">
            <input
              hidden
              ref={baselineInputRef}
              type="file"
              accept=".json"
              onChange={(event) => {
                const file = event.currentTarget.files?.[0]
                event.currentTarget.value = ''
                if (file) void loadBaselineFile(file)
              }}
            />
            <button type="button" onClick={() => baselineInputRef.current?.click()}>
              ベースライン JSON を選択
            </button>
            <button type="button" onClick={loadSample}>
              <ArrowLeftRight aria-hidden />
              サンプル比較を読込
            </button>
            <button type="button" disabled={!baseline} onClick={compareCurrent}>
              <ArrowLeftRight aria-hidden />
              現在値と比較
            </button>
          </div>
          <span className="text-[12px] text-muted-foreground">
            {baseline ? `読込済み: ${baseline.label}` : 'ベースライン未読込'}
          </span>
        </div>

        {error && (
          <p role="alert" className="row text-destructive">
            <TriangleAlert aria-hidden />
            {error}
          </p>
        )}

        {!report && (
          <p className="text-sm text-muted-foreground">
            {baseline
              ? `ベースライン「${baseline.label}」を読み込みました。「現在値と比較」で差分を表示します。`
              : 'ベースラインを読み込むと差分を表示します。現在のスナップショットは JSON で共有できます。'}
          </p>
        )}

        {report && comparison && trend && (
          <div className="stack !gap-3">
            <div className="row flex-wrap text-[12px] text-muted-foreground">
              <span>{comparison.baseline.label}</span>
              <ArrowLeftRight aria-hidden />
              <span>{comparison.target.label}</span>
            </div>

            <div className="grid grid-cols-2 gap-2 xl:grid-cols-4">
              <Kpi
                label="準備度差分"
                value={signedNumber(report.diff.readinessDelta)}
                detail={`${comparison.baseline.readinessScore} → ${comparison.target.readinessScore}`}
                valueClassName={deltaClassName(report.diff.readinessDelta)}
              />
              <Kpi
                label="チェックリスト"
                value={signedNumber(report.diff.checklistDoneDelta)}
                detail={`${comparison.baseline.checklistDone} → ${comparison.target.checklistDone} / ${comparison.target.checklistTotal}`}
                valueClassName={deltaClassName(report.diff.checklistDoneDelta)}
              />
              <Kpi
                label="平均カバレッジ"
                value={signedNumber(report.diff.averageCoverageDelta, '%')}
                detail={`${comparison.baseline.averageCoverage}% → ${comparison.target.averageCoverage}%`}
                valueClassName={deltaClassName(report.diff.averageCoverageDelta)}
              />
              <Kpi
                label="総合判定"
                value={<StatusIndicator tone={trend.tone}>{trend.label}</StatusIndicator>}
                detail={`改善 ${report.diff.improvedCount} / 悪化 ${report.diff.regressedCount}`}
                valueClassName={trend.className}
              />
            </div>

            <div className="stack !gap-1.5">
              <h3>スキル差分</h3>
              {report.diff.skillDiffs.length === 0 ? (
                <p className="text-[12px] text-muted-foreground">スキル差分はありません。</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[480px] num tabular-nums text-[13px]">
                    <thead>
                      <tr>
                        <th scope="col" className="text-left">トラック</th>
                        <th scope="col" className="text-right">ベースライン</th>
                        <th scope="col" className="text-right">比較対象</th>
                        <th scope="col" className="text-right">差分</th>
                        <th scope="col" className="text-left">状態</th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.diff.skillDiffs.map((row) => (
                        <tr key={row.trackId}>
                          <th scope="row" className="text-left font-normal">{row.label}</th>
                          <td className="text-right">{displayNumber(row.before)}</td>
                          <td className="text-right">{displayNumber(row.after)}</td>
                          <td className={'text-right ' + deltaClassName(row.delta ?? 0)}>
                            {displayDelta(row.delta)}
                          </td>
                          <td className={'text-left ' + statusClassName(row.status)}>
                            {STATUS_LABELS[row.status]}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="stack !gap-1.5">
              <h3>作品カバレッジ差分</h3>
              {report.diff.artifactDiffs.length === 0 ? (
                <p className="text-[12px] text-muted-foreground">作品カバレッジ差分はありません。</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[640px] num tabular-nums text-[13px]">
                    <thead>
                      <tr>
                        <th scope="col" className="text-left">作品</th>
                        <th scope="col" className="text-right">ベースライン</th>
                        <th scope="col" className="text-right">比較対象</th>
                        <th scope="col" className="text-right">差分</th>
                        <th scope="col" className="text-left">解消 / 新規不足</th>
                        <th scope="col" className="text-left">状態</th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.diff.artifactDiffs.map((row) => (
                        <tr key={row.artifactId}>
                          <th scope="row" className="text-left font-normal">{row.title}</th>
                          <td className="text-right">{displayNumber(row.beforePercent, '%')}</td>
                          <td className="text-right">{displayNumber(row.afterPercent, '%')}</td>
                          <td className={'text-right ' + deltaClassName(row.deltaPercent ?? 0)}>
                            {displayDelta(row.deltaPercent, '%')}
                          </td>
                          <td className="text-left text-[12px] text-muted-foreground">
                            {row.resolvedKeys.length > 0 && `解消: ${row.resolvedKeys.join(', ')}`}
                            {row.resolvedKeys.length > 0 && row.newlyMissingKeys.length > 0 && ' / '}
                            {row.newlyMissingKeys.length > 0 && `新規不足: ${row.newlyMissingKeys.join(', ')}`}
                            {row.resolvedKeys.length === 0 && row.newlyMissingKeys.length === 0 && 'なし'}
                          </td>
                          <td className={'text-left ' + statusClassName(row.status)}>
                            {STATUS_LABELS[row.status]}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </section>
  )
}
