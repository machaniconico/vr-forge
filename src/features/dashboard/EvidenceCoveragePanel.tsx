import { useMemo } from 'react'
import { ArrowRight, CheckCircle, Circle } from 'lucide-react'
import { useShallow } from 'zustand/react/shallow'
import { ArcGauge } from '@/components/instruments/ArcGauge'
import { app, digits } from '@/components/ui/common'
import { evaluateEvidenceCoverage } from '@/core/evidenceCoverage'
import { loadMockInterviewHistory } from '@/core/mockInterview'
import { useAppStore } from '@/store/useAppStore'

export function EvidenceCoveragePanel() {
  const input = useAppStore(
    useShallow((s) => ({ artifacts: s.artifacts, snapshots: s.snapshots, benchmarks: s.benchmarks })),
  )
  const mockHistory = useMemo(() => loadMockInterviewHistory(), [])
  const summary = useMemo(
    () => evaluateEvidenceCoverage({ ...input, mockHistory }),
    [input, mockHistory],
  )
  const topMissing = summary.topMissing

  return (
    <section aria-labelledby="coverage-heading" className="panel">
      <div className="spread flex-wrap gap-2 px-5 py-3 border-b">
        <div className="stack !gap-0.5">
          <h2 id="coverage-heading">作品別の提出根拠カバレッジ</h2>
          <span className="text-[12px] text-muted-foreground">
            {digits(`準備完了 ${summary.readyArtifacts} / ${summary.totalArtifacts} 作品`)}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span className="text-[12px] text-muted-foreground" aria-hidden="true">平均</span>
          <ArcGauge value={summary.averageCoverage} max={100} label="平均カバレッジ" size={48} />
        </div>
      </div>
      {summary.totalArtifacts === 0 ? (
        <div className="stack px-5 py-4">
          <p className="text-muted-foreground">
            自作作品がまだ登録されていません。作品を追加すると提出根拠の充足率を自動診断します。
          </p>
          <div className="row flex-wrap">
            <button
              className="primary"
              onClick={() => app().openDeepLink({ targetTab: 'portfolio', presetParams: { panel: 'artifacts' } })}
            >
              <ArrowRight aria-hidden />
              作品を作成する
            </button>
            <button
              onClick={() => app().openDeepLink({ targetTab: 'academy', presetParams: { panel: 'mock-interview' } })}
            >
              模擬面接を試す
            </button>
          </div>
        </div>
      ) : (
        <div className="stack !gap-3 px-5 py-4">
          {topMissing && (
            <div className="spread flex-wrap gap-2 border border-warning rounded-[8px] px-3 py-2">
              <span className="row flex-wrap text-warning">
                <span>最も不足している項目:</span>
                <strong>{topMissing.label}</strong>
                <span className="num">{`${topMissing.count} 作品`}</span>
              </span>
              <button onClick={() => app().openDeepLink(topMissing.deepLink)}>
                最初の不足作品へ
                <ArrowRight aria-hidden />
              </button>
            </div>
          )}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
            {summary.items.map((item) => (
              <article key={item.artifactId} className="border rounded-[8px] p-3 stack !gap-2">
                <div className="spread items-start gap-2">
                  <div className="stack !gap-0.5 min-w-0">
                    <h3 className="truncate">{digits(item.title)}</h3>
                    <span className="text-[12px] text-muted-foreground truncate">{digits(item.category)}</span>
                  </div>
                  <div className="row shrink-0">
                    <span className="num tabular-nums font-semibold">{`${item.coveragePercent}%`}</span>
                    <span className="num text-[12px] text-muted-foreground">
                      {`${item.completedCount} / ${item.totalCount}`}
                    </span>
                  </div>
                </div>
                <div className="row flex-wrap !gap-1.5">
                  {item.ready && <span className="text-[12px] text-success">提出準備完了</span>}
                  {item.bestMockScore !== null && (
                    <span className="border border-success rounded-[4px] px-1.5 text-[12px] text-success">
                      {digits(`模擬面接 最高 ${item.bestMockScore} / 100`)}
                    </span>
                  )}
                  {item.preflightWarningCount > 0 && (
                    <span className="border border-warning rounded-[4px] px-1.5 text-[12px] text-warning">
                      {digits(`事前チェック ${item.preflightWarningCount} 件`)}
                    </span>
                  )}
                </div>
                <div className="stack !gap-1">
                  {item.checks.map((check) => (
                    <button
                      key={check.key}
                      className="list check row !gap-2 !px-2 !py-1.5"
                      onClick={() => app().openDeepLink(check.deepLink)}
                    >
                      {check.complete ? (
                        <CheckCircle aria-label="完了" className="text-success shrink-0" />
                      ) : (
                        <Circle aria-label="未完了" className="text-warning shrink-0" />
                      )}
                      <span className="stack !gap-0 min-w-0 flex-1">
                        <span className="truncate">{digits(check.label)}</span>
                        <small className="truncate text-muted-foreground">{digits(check.detail)}</small>
                      </span>
                      <ArrowRight aria-hidden className="shrink-0" />
                    </button>
                  ))}
                </div>
              </article>
            ))}
          </div>
        </div>
      )}
    </section>
  )
}
