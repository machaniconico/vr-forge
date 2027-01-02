import { useMemo, useRef, useState } from 'react'
import { Check, Copy, Save, TriangleAlert } from 'lucide-react'
import { FileDrop } from '@/components/ui/FileDrop'
import { app, fail, toast } from '@/components/ui/common'
import { errorMessage } from '@/core/display'
import {
  MAX_PROFILER_BYTES, buildProfilerComparisonMarkdown, compareProfilerLogs, diagnoseProfilerComparison,
  parseProfilerLog, profilerSamples, type ProfilerLog, type summarizeFrameTimes,
} from '@/core/profilerLogParser'
import { useAppStore } from '@/store/useAppStore'
import { SavedBenchmarks } from './CalculatorCharts'

import { PROFILER_CATEGORY } from '@/data/catalog'
type Side = 'before' | 'after'
type Summary = ReturnType<typeof summarizeFrameTimes>
const metricNames = { frame: 'フレーム時間', gpu: 'GPU 時間', cpu: 'CPU 時間', fps: 'FPS から換算' }
const sides = { before: 'Before', after: 'After' }
const logExtensions = '.csv,.tsv,.txt,.json'
const fixed = (value: number) => value.toFixed(2)
const signed = (value: number) => (value > 0 ? '+' : '') + fixed(value)

function LogInput({ side, log, onLoad }: { side: Side; log?: ProfilerLog; onLoad: (log: ProfilerLog) => void }) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const pending = useRef(false)
  const fileInput = useRef<HTMLInputElement>(null)
  async function load(file?: File) {
    if (pending.current) return
    pending.current = true
    setBusy(true)
    setError('')
    try {
      if (file && !/\.(csv|tsv|txt|json)$/i.test(file.name)) throw new Error('CSV、TSV、TXT、JSON を選んでください。')
      if (file && file.size > MAX_PROFILER_BYTES) throw new Error('ログは 32 MiB 以下にしてください。')
      onLoad(file ? parseProfilerLog(await file.text(), file.name) :
        parseProfilerLog(profilerSamples[side], 'Quest 3 模擬 OVR Metrics ' + sides[side] + '.csv'))
    } catch (error) {
      setError(errorMessage(error, 'ログを読み込めませんでした。'))
    } finally {
      pending.current = false
      setBusy(false)
    }
  }
  const sampleButton = <button type="button" className={log ? 'text-xs px-2 py-1' : 'min-h-11'}
    aria-label={sides[side] + ' のサンプル読込'} disabled={busy} onClick={() => void load()}>サンプル読込</button>

  return <section className="stack min-w-0 !gap-2">
    {log ? <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-control border bg-surface-1 px-3 py-2"
      onDragOver={event => {
        if (!event.dataTransfer.types.includes('Files')) return
        event.preventDefault()
        event.dataTransfer.dropEffect = busy ? 'none' : 'copy'
      }}
      onDrop={event => {
        if (!event.dataTransfer.types.includes('Files')) return
        event.preventDefault()
        const file = event.dataTransfer.files[0]
        if (file && !busy) void load(file)
      }}>
      <div className="min-w-0 flex-1 basis-48">
        <p className="wrap-anywhere text-sm"><strong>{sides[side]}</strong> · {log.filename}</p>
        <p className="text-xs text-muted-foreground">
          {metricNames[log.metric]} · {log.samplesMs.length.toLocaleString()} 件
          {log.skippedRows > 0 && ' · 無効行 ' + log.skippedRows.toLocaleString() + ' 件'}
        </p>
      </div>
      <input ref={fileInput} hidden type="file" accept={logExtensions} disabled={busy} onChange={event => {
        const file = event.target.files?.[0]
        event.target.value = ''
        if (file) void load(file)
      }} />
      <div className="flex flex-wrap gap-1.5">
        <button type="button" className="text-xs px-2 py-1" aria-label={sides[side] + ' のファイルを再読込'}
          disabled={busy} onClick={() => fileInput.current?.click()}>再読込</button>
        {sampleButton}
      </div>
    </div> : <FileDrop label={sides[side]} hint="CSV / TSV / JSON をドロップ" accept={logExtensions} onFile={load} disabled={busy}>
      {sampleButton}
    </FileDrop>}
    {busy && <p role="status">読み込み中</p>}
    {error && <p role="alert" className="text-destructive row"><TriangleAlert />{error}</p>}
  </section>
}

function samplePoints(samples: readonly number[]) {
  const step = Math.ceil(samples.length / 360)
  const points: { index: number; ms: number }[] = []
  for (let start = 0; start < samples.length; start += step) {
    let min = start, max = start
    for (let i = start + 1; i < Math.min(start + step, samples.length); i++) {
      if (samples[i] < samples[min]) min = i
      if (samples[i] > samples[max]) max = i
    }
    for (const index of min === max ? [min] : [Math.min(min, max), Math.max(min, max)]) {
      points.push({ index, ms: samples[index] })
    }
  }
  const last = samples.length - 1
  if (points.at(-1)?.index !== last) points.push({ index: last, ms: samples[last] })
  return points
}

function Timeline({ before, after, budget, max, hz }: {
  before: ProfilerLog; after: ProfilerLog; budget: number; max: number; hz: number
}) {
  const [cursor, setCursor] = useState(0)
  const series = useMemo(() => [samplePoints(before.samplesMs), samplePoints(after.samplesMs)], [before, after])
  const length = Math.max(before.samplesMs.length, after.samplesMs.length)
  const index = Math.min(cursor, length - 1)
  const midpoint = Math.round(length / 2)
  const plotLeft = 56, plotRight = 620, plotTop = 24, plotBottom = 180
  const plotWidth = plotRight - plotLeft
  const maxTick = Math.ceil(max * 1.14)
  const x = (index: number) => plotLeft + index / Math.max(1, length - 1) * plotWidth
  const y = (ms: number) => plotBottom - ms / maxTick * (plotBottom - plotTop)
  const readings = [before.samplesMs[index], after.samplesMs[index]]
  return <figure className="stack min-w-0">
    <figcaption className="spread flex-wrap gap-2">
      <h3>{before.metric === 'gpu' || before.metric === 'cpu' ? metricNames[before.metric] : 'フレームタイム'}推移</h3>
      <span className="num text-sm text-muted-foreground">{hz} Hz · 予算 {fixed(budget)} ms</span>
    </figcaption>
    <p className="text-sm"><span>Before（破線）</span> / <span className="text-accent">After（実線）</span> / <span className="text-warning">● スパイク（予算の 1.25 倍超）</span></p>
    <svg viewBox="0 0 640 204" className="h-auto w-full max-w-3xl self-center bg-surface-0 rounded-control" role="img"
      aria-label="Before と After の計測値を記録順で重ねたグラフ"
      onPointerMove={event => {
        const bounds = event.currentTarget.getBoundingClientRect()
        const localX = (event.clientX - bounds.left) / bounds.width * 640
        setCursor(Math.max(0, Math.min(length - 1, Math.round((localX - plotLeft) / plotWidth * (length - 1)))))
      }}>
      {[0, budget, maxTick].map(tick =>
        <line key={tick} x1={plotLeft} x2={plotRight} y1={y(tick)} y2={y(tick)}
          stroke="var(--color-border)" strokeOpacity="0.4" />)}
      <line x1={plotLeft} x2={plotLeft} y1={plotTop} y2={plotBottom} stroke="var(--color-border-strong)" />
      <line x1={plotLeft} x2={plotRight} y1={y(budget)} y2={y(budget)} stroke="var(--color-warning)" strokeDasharray="3 4" />
      <g fill="var(--color-muted-foreground)" fontSize="12" textAnchor="end">
        <text x={plotLeft - 6} y="13" fontSize="11">ms</text>
        <text x={plotLeft - 6} y={plotTop + 4}>{maxTick >= 100000 ? maxTick.toExponential(1) : maxTick}</text>
        <text x={plotLeft - 6} y={Math.min(y(budget) + 4, plotBottom - 10)}>{fixed(budget)}</text>
        <text x={plotLeft - 6} y={plotBottom + 4}>0</text>
        <text x={plotLeft} y="192" textAnchor="start">1</text>
        {midpoint > 1 && <text x={x(midpoint - 1)} y="192" textAnchor="middle">{midpoint}</text>}
        {length > 1 && <text x={plotRight} y="192">{length} サンプル</text>}
      </g>
      {series.map((points, side) => <g key={side}>
        <polyline points={points.map(point => x(point.index) + ',' + y(point.ms)).join(' ')} fill="none"
          stroke={side ? 'var(--color-accent)' : 'var(--color-foreground)'} strokeDasharray={side ? undefined : '5 3'} strokeWidth="1.7" />
        {points.filter(point => point.ms > budget * 1.25).map(point =>
          <circle key={point.index} cx={x(point.index)} cy={y(point.ms)} r="2.3" fill="var(--color-warning)" />)}
      </g>)}
      <line x1={x(index)} x2={x(index)} y1={plotTop} y2={plotBottom} stroke="var(--color-border-strong)" />
    </svg>
    <label className="field text-sm">
      <span className="num">サンプル {index + 1} · Before {readings[0] === undefined ? 'データなし' : fixed(readings[0]) + ' ms'} · After {readings[1] === undefined ? 'データなし' : fixed(readings[1]) + ' ms'}</span>
      <input type="range" min="0" max={length - 1} value={index} disabled={length === 1}
        aria-label="確認するサンプル" onChange={event => setCursor(Number(event.target.value))} />
    </label>
  </figure>
}

const benchmarkMetrics = (stats: Summary) => ({
  'フレーム間隔 平均 ms': stats.meanMs, 'フレーム間隔 P50 ms': stats.p50Ms,
  'フレーム間隔 P95 ms': stats.p95Ms, 'フレーム間隔 P99 ms': stats.p99Ms, 'フレーム間隔 最大 ms': stats.maxMs,
  '予算超過率 %': stats.missRatePct, 'スパイク数': stats.spikeCount, 'サンプル数': stats.count,
})

export default function ProfilerLogCompare() {
  const [before, setBefore] = useState<ProfilerLog>()
  const [after, setAfter] = useState<ProfilerLog>()
  const [hz, setHz] = useState(90)
  const [saving, setSaving] = useState(false)
  const [attachTo, setAttachTo] = useState('')
  const artifacts = useAppStore(state => state.artifacts)
  const comparison = useMemo(() => before && after ? compareProfilerLogs(before, after, hz) : undefined, [before, after, hz])
  const diagnosis = useMemo(() => before && after ? diagnoseProfilerComparison(before, after, hz) : undefined, [before, after, hz])
  async function copyMarkdown() {
    if (!before || !after) return
    try {
      await navigator.clipboard.writeText(buildProfilerComparisonMarkdown(before, after, hz))
      toast('比較レポートの Markdown をコピーしました')
    } catch (error) { fail(error) }
  }
  async function save() {
    if (!comparison?.comparable || !before || !after || saving) return
    setSaving(true)
    const metric = metricNames[before.metric]
    const metrics = (summary: Summary) => {
      const values = benchmarkMetrics(summary)
      return before.metric === 'gpu' || before.metric === 'cpu'
        ? Object.fromEntries(Object.entries(values).map(([label, value]) => [label.replace('フレーム間隔', metric), value]))
        : values
    }
    const simulated = [before, after].some(log => log.filename.startsWith('Quest 3 模擬 OVR Metrics '))
    try {
      const benchmarkId = crypto.randomUUID()
      const target = attachTo ? app().artifacts.find(item => item.id === attachTo && !item.isSample) : undefined
      if (attachTo && !target) throw new Error('添付先の作品を選び直してください。')
      app().saveBenchmark({
        id: benchmarkId, createdAt: new Date().toISOString(),
        title: 'プロファイラ比較 / ' + after.filename,
        category: PROFILER_CATEGORY, headsetId: app().selectedHeadsetId,
        source: simulated ? 'simulation' : 'profiler-log',
        inputs: { hz, before: before.filename, after: after.filename, beforeMetric: before.metric, afterMetric: after.metric },
        beforeMetrics: metrics(comparison.before), afterMetrics: metrics(comparison.after),
        notes: 'P95 が目標予算以内で合格。Before ' + (comparison.beforePass ? '合格' : '超過') +
          ' → After ' + (comparison.afterPass ? '合格' : '超過') + '。' + (simulated ? '模擬ログを含みます。' : ''),
      })
      if (target) {
        app().saveArtifact({ ...target, benchmarkIds: [...new Set([...target.benchmarkIds, benchmarkId])] })
      }
      await app().savePersistence()
      if (!app().persistenceError) toast('ベンチマークを保存しました', true)
    } catch (error) { fail(error) } finally { setSaving(false) }
  }
  return <section className="panel scroll pad flex-1 min-h-0">
    <div className="stack">
      <div className="spread flex-wrap gap-2">
        <h2>プロファイラ CSV 比較</h2>
        <div className="row flex-wrap gap-2">
          <label className="row">目標リフレッシュレート
            <select value={hz} onChange={event => setHz(Number(event.target.value))}>
              {[72, 80, 90, 120].map(value =>
                <option key={value} value={value}>{value} Hz</option>)}
            </select>
          </label>
          <label className="row">添付先
            <select aria-label="添付先の作品" className="min-w-0" value={attachTo}
              onChange={event => setAttachTo(event.target.value)}>
              <option value="">ベンチマークのみ保存</option>
              {artifacts.filter(item => !item.isSample).map(item =>
                <option key={item.id} value={item.id}>{item.title}</option>)}
            </select>
          </label>
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <LogInput side="before" log={before} onLoad={setBefore} />
        <LogInput side="after" log={after} onLoad={setAfter} />
      </div>
      {comparison && before && after ? <>
        {comparison.comparable ? <>
          <Timeline before={before} after={after} budget={comparison.before.budgetMs}
            hz={hz} max={Math.max(comparison.before.maxMs, comparison.after.maxMs, comparison.before.budgetMs)} />
          <div className="row flex-wrap text-sm" aria-label="P95 の予算判定">
            {(['before', 'after'] as const).map(side => {
              const pass = side === 'before' ? comparison.beforePass : comparison.afterPass
              const Icon = pass ? Check : TriangleAlert
              return <span key={side} className={'row ' + (pass ? 'text-success' : 'text-warning')}>
                <Icon aria-hidden="true" />{sides[side]} P95 {pass ? '合格' : '予算超過'}
              </span>
            })}
          </div>
          {diagnosis && <section className="panel border p-3 stack" aria-label="比較診断">
            <div className="spread flex-wrap gap-2">
              <h3 className={'row ' + (diagnosis.verdict === 'stable-pass' ? 'text-success'
                : diagnosis.verdict === 'pass-with-spikes' ? 'text-warning' : 'text-destructive')}>
                {diagnosis.verdict === 'stable-pass'
                  ? <Check aria-hidden="true" /> : <TriangleAlert aria-hidden="true" />}
                {diagnosis.headline}
              </h3>
              <span className="num text-sm text-muted-foreground">
                {hz} Hz · 予算 {fixed(diagnosis.budgetMs)} ms
              </span>
            </div>
            <p className="text-sm">{diagnosis.summary}</p>
            <div className="row flex-wrap gap-x-6 gap-y-1 text-sm">
              <span className="row">ジッター (P99 - P50)
                <span className="num">{fixed(diagnosis.beforeJitterMs)} → {fixed(diagnosis.afterJitterMs)} ms</span>
              </span>
              <span className="row">最大連続超過
                <span className="num">{diagnosis.beforeMaxStreak} → {diagnosis.afterMaxStreak} 件</span>
              </span>
            </div>
            <ul className="list-disc pl-5 text-sm">
              {diagnosis.recommendations.map(item => <li key={item}>{item}</li>)}
            </ul>
          </section>}
          <div className="overflow-x-auto">
            <table className="num">
              <thead><tr>{['指標', 'Before', 'After', '削減量'].map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
              <tbody>
                {(['meanMs', 'p50Ms', 'p95Ms', 'p99Ms', 'maxMs'] as const).map((key, i) => <tr key={key}>
                  <th scope="row">{['平均', 'P50', 'P95', 'P99', '最大'][i]} ms</th>
                  <td>{fixed(comparison.before[key])}</td><td>{fixed(comparison.after[key])}</td>
                  <td>{signed(comparison.reductions[key].ms)} ms ({signed(comparison.reductions[key].pct)}%)</td>
                </tr>)}
                <tr><th scope="row">予算超過率</th><td>{fixed(comparison.before.missRatePct)}%</td>
                  <td>{fixed(comparison.after.missRatePct)}%</td><td>{signed(comparison.missRateReductionPctPoints)} pt</td></tr>
                <tr><th scope="row">スパイク数</th><td>{comparison.before.spikeCount}</td><td>{comparison.after.spikeCount}</td>
                  <td>{comparison.before.spikeCount - comparison.after.spikeCount}</td></tr>
              </tbody>
            </table>
          </div>
          <div className="row flex-wrap">
            <button type="button" onClick={() => void copyMarkdown()}>
              <Copy />Markdown をコピー
            </button>
            <button type="button" className="primary" disabled={saving} onClick={() => void save()}>
              <Save />{saving ? '保存中' : 'Before/After をベンチマーク保存'}
            </button>
          </div>
        </> : <p role="alert" className="row text-warning"><TriangleAlert />同じ種類の計測値を持つログを選んでください。</p>}
      </> : <p className="text-muted-foreground">Before と After の両方を読み込むと比較できます。</p>}
      <div className="min-w-0 overflow-x-auto"><SavedBenchmarks category={PROFILER_CATEGORY} /></div>
    </div>
  </section>
}
