import { useMemo, useState } from 'react'
import { Copy, Download } from 'lucide-react'
import { StatusIndicator, type StatusTone } from '@/components/instruments/StatusIndicator'
import { fail, toast } from '@/components/ui/common'
import { loadMockInterviewHistory } from '@/core/mockInterview'
import {
  buildPortfolioComparisonMatrix,
  buildPortfolioMatrixMarkdown,
  type PortfolioMatrixRow,
} from '@/core/portfolioMatrix'
import type { Benchmark, PortfolioArtifact, Snapshot } from '@/core/portfolioBuilder'
import { exportTextFile } from '@/lib/tauriBridge'

const readinessPresentation: Readonly<Record<
  PortfolioMatrixRow['readinessTag'],
  { label: string; tone: StatusTone }
>> = {
  ready: { label: '提出可能', tone: 'ok' },
  'needs-evidence': { label: '根拠補強', tone: 'warn' },
  draft: { label: '下書き', tone: 'off' },
}

export function PortfolioMatrixPanel({
  artifacts,
  snapshots,
  benchmarks,
  activeArtifactId,
  onSelectArtifact,
}: {
  artifacts: readonly PortfolioArtifact[]
  snapshots: readonly Snapshot[]
  benchmarks: readonly Benchmark[]
  activeArtifactId?: string
  onSelectArtifact?: (id: string) => void
}) {
  const [includeSamples, setIncludeSamples] = useState(true)
  const [selectedIds, setSelectedIds] = useState<string[] | null>(null)
  const mockHistory = useMemo(() => loadMockInterviewHistory(), [])

  const visible = useMemo(
    () => (includeSamples ? artifacts : artifacts.filter((artifact) => !artifact.isSample)),
    [artifacts, includeSamples],
  )
  const visibleIds = useMemo(() => visible.map((artifact) => artifact.id), [visible])
  const effectiveSelected = useMemo(() => {
    if (selectedIds === null) return new Set(visibleIds)
    const visibleSet = new Set(visibleIds)
    return new Set(selectedIds.filter((id) => visibleSet.has(id)))
  }, [selectedIds, visibleIds])

  const summary = useMemo(
    () =>
      buildPortfolioComparisonMatrix({
        artifacts,
        snapshots,
        benchmarks,
        mockHistory,
        selectedIds: selectedIds === null ? undefined : visibleIds.filter((id) => effectiveSelected.has(id)),
        includeSamples,
      }),
    [artifacts, snapshots, benchmarks, mockHistory, selectedIds, visibleIds, effectiveSelected, includeSamples],
  )

  function toggleArtifact(id: string, checked: boolean) {
    const next = new Set(effectiveSelected)
    if (checked) next.add(id)
    else {
      if (next.size <= 1) return
      next.delete(id)
    }
    setSelectedIds(visibleIds.filter((candidate) => next.has(candidate)))
  }

  async function copyMarkdown() {
    try {
      await navigator.clipboard.writeText(buildPortfolioMatrixMarkdown(summary))
      toast('比較マトリクスをコピーしました')
    } catch {
      toast('コピーできませんでした')
    }
  }

  async function saveMarkdown() {
    try {
      const path = await exportTextFile(
        'portfolio-comparison-matrix.md',
        buildPortfolioMatrixMarkdown(summary),
      )
      if (path) toast('比較マトリクスを保存しました')
    } catch (error) {
      fail(error)
    }
  }

  return (
    <section className="stack text-sm" aria-label="複数作品の横断比較マトリクス">
      <div className="row flex-wrap gap-x-4 gap-y-2">
        <label className="row gap-1.5">
          <input
            type="checkbox"
            checked={!includeSamples}
            onChange={(event) => setIncludeSamples(!event.target.checked)}
          />
          自作のみ
        </label>
        <div className="row flex-wrap gap-x-3 gap-y-1" role="group" aria-label="比較する作品を選択">
          {visible.map((artifact) => (
            <label key={artifact.id} className="row gap-1.5">
              <input
                type="checkbox"
                checked={effectiveSelected.has(artifact.id)}
                onChange={(event) => toggleArtifact(artifact.id, event.target.checked)}
              />
              <span className="max-w-[14rem] truncate">{artifact.title || '無題'}</span>
            </label>
          ))}
        </div>
      </div>

      <div role="status" className="row flex-wrap gap-x-4 gap-y-1 text-muted-foreground">
        <span>{`比較対象 ${summary.totalShown} 件`}</span>
        <span>{`提出可能 ${summary.readyCount} 件`}</span>
        <span className="num tabular-nums">{`平均カバレッジ ${summary.averageCoverage}%`}</span>
      </div>

      {summary.rows.length === 0 ? (
        <p className="text-muted-foreground">比較対象の作品がありません。</p>
      ) : (
        <div
          className="overflow-x-auto rounded-[8px] border"
          role="region"
          aria-label="作品の横断比較表"
          tabIndex={0}
        >
          <table className="w-full text-xs tabular-nums [&_:is(th,td)]:px-2 [&_:is(th,td)]:py-1.5">
            <thead>
              <tr>
                <th scope="col" className="whitespace-nowrap text-left">作品</th>
                <th scope="col" className="whitespace-nowrap text-left">区分</th>
                <th scope="col" className="whitespace-nowrap text-left">対象機種</th>
                <th scope="col" className="whitespace-nowrap text-right">根拠カバレッジ</th>
                <th scope="col" className="whitespace-nowrap text-right">STAR</th>
                <th scope="col" className="whitespace-nowrap text-left">代表指標 (Before → After)</th>
                <th scope="col" className="whitespace-nowrap text-right">警告</th>
                <th scope="col" className="whitespace-nowrap text-left">状態</th>
              </tr>
            </thead>
            <tbody>
              {summary.rows.map((row) => {
                const readiness = readinessPresentation[row.readinessTag]
                const selected = activeArtifactId === row.artifactId
                return (
                  <tr key={row.artifactId} aria-current={selected ? 'true' : undefined}>
                    <th scope="row" className="max-w-[13rem] whitespace-normal wrap-anywhere text-left">
                      {onSelectArtifact ? (
                        <button
                          type="button"
                          className="link inline-block min-h-0 max-w-full p-0 text-left text-xs whitespace-normal"
                          onClick={() => onSelectArtifact(row.artifactId)}
                        >
                          {row.title || '無題'}
                        </button>
                      ) : (
                        <span>{row.title || '無題'}</span>
                      )}
                      {row.isSample && (
                        <span className="ml-1.5 inline-block whitespace-nowrap rounded-chip border px-1 text-muted-foreground">
                          サンプル
                        </span>
                      )}
                    </th>
                    <td className="whitespace-nowrap">{row.category}</td>
                    <td className="whitespace-nowrap">{row.targetHeadset}</td>
                    <td className="whitespace-nowrap text-right">
                      {`${row.coveredAxes}/${row.totalAxes} (${row.coveragePercent}%)`}
                    </td>
                    <td className="whitespace-nowrap text-right">
                      {`${row.starFilledCount}/${row.starTotalCount}`}
                    </td>
                    <td>
                      {row.headlineMetric ? (
                        <>
                          {`${row.headlineMetric.label}: `}
                          <span className="whitespace-nowrap">
                            {`${row.headlineMetric.before} → ${row.headlineMetric.after}`}
                          </span>
                          <span className="block whitespace-nowrap text-muted-foreground">{row.headlineMetric.deltaText}</span>
                        </>
                      ) : '-'}
                    </td>
                    <td className="whitespace-nowrap text-right">{row.warningCount}</td>
                    <td className="whitespace-nowrap">
                      <StatusIndicator tone={readiness.tone}>{readiness.label}</StatusIndicator>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      <div className="row flex-wrap gap-2">
        <button type="button" onClick={() => void copyMarkdown()}>
          <Copy aria-hidden />
          Markdown コピー
        </button>
        <button type="button" onClick={() => void saveMarkdown()}>
          <Download aria-hidden />
          .md 保存
        </button>
      </div>
    </section>
  )
}
