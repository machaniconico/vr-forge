import { useState } from 'react'
import { app, fail, toast } from '@/components/ui/common'
import {
  buildComparisonBenchmarkNotes, buildComparisonMetricsMap, compareModelAudits, formatMetricRow, formatModelAuditComparisonMarkdown,
  SAMPLE_MODEL_AUDIT_COMPARISON, type ModelAuditComparison, type ModelAuditSnapshot,
} from '@/core/modelAuditCompare'
import { MODEL_AUDIT_CATEGORY } from '@/data/catalog'
import { exportTextFile } from '@/lib/tauriBridge'
import type { AuditedModel } from './modelAuditScene'

const tones = {
  improved: 'text-success', regressed: 'text-destructive', mixed: 'text-warning',
  unchanged: 'text-muted-foreground', unavailable: 'text-muted-foreground',
}
const labels = { improved: '改善', mixed: '混在', regressed: '悪化', unchanged: '変化なし' }

function stem(name: string) {
  const safe = name.replace(/\.(glb|vrm)$/i, '').replace(/[^\p{L}\p{N}_-]+/gu, '_')
  return Array.from(safe).slice(0, 28).join('') || 'model'
}

async function saveComparison(comparison: ModelAuditComparison) {
  const { before, after, pcRank, questRank } = comparison
  const sample = !!(before.sample || after.sample)
  app().saveBenchmark({
    id: crypto.randomUUID(), createdAt: new Date().toISOString(),
    title: (sample ? '【サンプル】' : '') + 'モデル監査比較 / ' + before.name + ' → ' + after.name,
    headsetId: app().selectedHeadsetId, category: MODEL_AUDIT_CATEGORY, source: 'model-audit',
    inputs: {
      beforeModel: before.name, model: after.name, sample,
      beforePcRank: pcRank.before, pcRank: pcRank.after,
      beforeQuestRank: questRank.before, questRank: questRank.after,
    },
    beforeMetrics: buildComparisonMetricsMap(before),
    afterMetrics: buildComparisonMetricsMap(after),
    notes: buildComparisonBenchmarkNotes(comparison),
  })
  await app().savePersistence()
  if (!app().persistenceError) toast('比較をベンチマークに保存しました', true)
}

function Results({ comparison }: { comparison: ModelAuditComparison }) {
  const { before, after, pcRank, questRank, rankComparisonNote, metrics, verdict, summary } = comparison
  return <>
    <dl className="grid grid-cols-2 gap-3 wrap-anywhere">
      {[before, after].map((model, i) => <div key={i}>
        <dt className="text-muted-foreground">{i ? 'After' : 'Before'}{model.sample && '（サンプル）'}</dt>
        <dd className="font-semibold">{model.name}</dd>
      </div>)}
    </dl>
    <div role="status" className="row flex-wrap gap-2">
      <strong className={'rounded-chip border border-border px-2 py-1 ' + tones[verdict]}>{labels[verdict]}</strong>
      {summary}
      {rankComparisonNote && <p className="basis-full text-muted-foreground">{rankComparisonNote}</p>}
    </div>
    {([['VRChat PC', pcRank], ['Quest', questRank]] as const).map(([label, rank]) =>
      <div className="spread flex-wrap gap-1" key={label}>
        <span>{label} 推定 Rank</span>
        <strong className={'num tabular-nums ' + tones[rank.direction]}>
          {rank.before} → {rank.after}（{labels[rank.direction]}）
        </strong>
      </div>)}
    <div className="overflow-x-auto" role="region" aria-label="監査項目の比較" tabIndex={0}>
      <table className="num tabular-nums whitespace-nowrap text-sm">
        <thead><tr>{['項目', 'Before', 'After', '差分', '変化率'].map((label, i) =>
          <th key={label} scope="col" className={i ? 'text-right' : 'text-left'}>{label}</th>)}</tr></thead>
        <tbody>{metrics.map(metric => {
          const [label, first, second, delta, percent] = formatMetricRow(metric)
          const tone = 'text-right ' + tones[metric.direction]
          return <tr key={metric.key}>
            <th scope="row" className="text-left">{label}</th>
            <td className="text-right">{first}</td><td className="text-right">{second}</td>
            <td className={tone}>{delta}</td><td className={tone}>{percent}</td>
          </tr>
        })}</tbody>
      </table>
    </div>
    <p className="text-muted-foreground">差分は After − Before。算出できない値は「対象外」と表示します。</p>
  </>
}

export function ModelAuditComparePanel({ currentModel, disabled }: { currentModel?: AuditedModel; disabled?: boolean }) {
  const [pinned, setPinned] = useState<ModelAuditSnapshot>()
  const [reversedFor, setReversedFor] = useState<ModelAuditSnapshot['stats']>()
  const [demo, setDemo] = useState(false)
  const [busy, setBusy] = useState<'benchmark' | 'report'>()
  const locked = disabled || !!busy
  // Keep only plain statistics. A new load always starts as After, even after swapping.
  const current = currentModel && { name: currentModel.name, sample: currentModel.sample, stats: currentModel.stats }
  const reversed = current && reversedFor === current.stats
  const pair = demo ? SAMPLE_MODEL_AUDIT_COMPARISON
    : pinned && current && pinned.stats !== current.stats
      ? { before: reversed ? current : pinned, after: reversed ? pinned : current }
      : undefined
  const comparison = pair && compareModelAudits(pair.before, pair.after)

  function pin(snapshot?: ModelAuditSnapshot) {
    setPinned(snapshot)
    setReversedFor(undefined)
    setDemo(false)
  }

  async function save(kind: 'benchmark' | 'report') {
    if (!comparison || locked) return
    setBusy(kind)
    try {
      if (kind === 'benchmark') await saveComparison(comparison)
      else {
        const filename = stem(comparison.after.name) + '_vs_' + stem(comparison.before.name) + '_audit.md'
        if (await exportTextFile(filename, formatModelAuditComparisonMarkdown(comparison))) toast('比較レポートを保存しました')
      }
    } catch (cause) { fail(cause) } finally { setBusy(undefined) }
  }

  return <section className="stack min-w-0 text-sm border-y border-border py-3" aria-label="モデルの比較監査">
    <div className="spread flex-wrap gap-2">
      <h3>ビフォー・アフター比較</h3>
      {(demo || pinned?.sample || pair?.before.sample || pair?.after.sample) &&
        <span className="rounded-chip border border-border px-2 py-1 text-warning">サンプルデータ</span>}
    </div>
    <div className="actions">
      <button disabled={locked || !current} onClick={() => pin(current)}>現在のモデルを Before に固定</button>
      <button disabled={locked} onClick={() => setDemo(!demo)}>{demo ? 'サンプル比較を閉じる' : 'サンプル比較を表示'}</button>
      {pair && !demo && <button disabled={locked} onClick={() => setReversedFor(reversed ? undefined : current?.stats)}>
        Before / After 入替
      </button>}
      {(demo || pinned) && <button disabled={locked} onClick={() => pin()}>比較をクリア</button>}
    </div>
    {comparison ? <>
      <Results comparison={comparison} />
      <div className="actions">
        <button className="primary" disabled={locked} onClick={() => void save('benchmark')}>
          {busy === 'benchmark' ? '保存中' : '比較をベンチマーク保存'}
        </button>
        <button disabled={locked} onClick={() => void save('report')}>
          {busy === 'report' ? '保存中' : '比較レポート保存 (.md)'}
        </button>
      </div>
    </> : <p role="status" className="text-muted-foreground wrap-anywhere">
      {pinned ? <>Before に「{pinned.name}」を固定しました。After の GLB / VRM を上にドロップしてください。</>
        : 'モデルを読み込んで Before に固定し、次に最適化後のモデルを読み込みます。'}
    </p>}
  </section>
}
