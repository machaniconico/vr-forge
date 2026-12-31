import { useId, useState } from 'react'
import { frameTimePairs, summarizeMetricDeltas } from '@/core/portfolioEvidence'
import type { Benchmark, Snapshot } from '@/core/portfolioBuilder'

function formatMetricNumber(value: number, decimals = 2) {
  if (value !== 0 && Math.abs(value) < 0.01) return Number(value.toPrecision(3)).toString()
  return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(decimals)))
}

function formatMetricPair(before: number, after: number, unchanged: boolean): [string, string] {
  if (unchanged) return [formatMetricNumber(before), formatMetricNumber(after)]
  for (let decimals = 2; decimals <= 6; decimals++) {
    const left = formatMetricNumber(before, decimals)
    const right = formatMetricNumber(after, decimals)
    if (left !== right) return [left, right]
  }
  return [String(before), String(after)]
}

function formatPercentChange(value: number) {
  if (value === 0) return '0.0%'
  const magnitude = Math.abs(value)
  return `${value > 0 ? '+' : '-'}${magnitude < 0.05 ? '<0.1' : magnitude.toFixed(1)}%`
}

export function CompareImages({ before, after, swap }: { before: Snapshot; after: Snapshot; swap: () => void }) {
  const [value, setValue] = useState(50)
  const [mode, setMode] = useState<'slider' | 'side-by-side'>('slider')
  const clip = useId()
  const sliderId = useId()
  return <figure className="chart-section stack">
    <figcaption className="spread flex-wrap">
      <h3>Before / After 画像比較</h3>
      <div className="row flex-wrap">
        <div className="segmented" role="group" aria-label="比較モード">
          <button type="button" aria-pressed={mode === 'slider'} onClick={() => setMode('slider')}>スライダー比較</button>
          <button type="button" aria-pressed={mode === 'side-by-side'} onClick={() => setMode('side-by-side')}>並べて比較</button>
        </div>
        <button type="button" onClick={swap}>画像を入れ替え</button>
      </div>
    </figcaption>
    {mode === 'slider' ? <>
      <svg className="portfolio-image-compare" viewBox="0 0 800 450" role="img" aria-label={`Before: ${before.alt}、After: ${after.alt}`}>
        <defs><clipPath id={clip}><rect x="0" y="0" width={value * 8} height="450" /></clipPath></defs>
        <image href={before.pngBase64} width="800" height="450" />
        <g clipPath={`url(#${clip})`}>
          <rect width="800" height="450" className="compare-backdrop" />
          <image href={after.pngBase64} width="800" height="450" />
        </g>
        <line x1={value * 8} x2={value * 8} y1="0" y2="450" className="chart-target" />
      </svg>
      <div className="spread flex-wrap text-xs">
        <span>After: {after.alt}</span>
        <span>Before: {before.alt}</span>
      </div>
      <div className="stack gap-1">
        <label htmlFor={sliderId} className="spread">After の表示範囲 <span className="num">{value}%</span></label>
        <div className="row">
          <input id={sliderId} className="flex-1 min-w-0" type="range" min="0" max="100" value={value} onChange={(e) => setValue(Number(e.target.value))} />
          <div className="row" role="group" aria-label="表示範囲のプリセット">
            {[0, 50, 100].map((preset) => (
              <button type="button" key={preset} aria-pressed={value === preset} onClick={() => setValue(preset)}>
                {preset}%
              </button>
            ))}
          </div>
        </div>
      </div>
    </> : <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
      <div className="stack gap-1">
        <img className="portfolio-image-compare object-contain" src={before.pngBase64} alt={`Before: ${before.alt}`} />
        <span className="text-xs">Before · {before.alt}</span>
      </div>
      <div className="stack gap-1">
        <img className="portfolio-image-compare object-contain" src={after.pngBase64} alt={`After: ${after.alt}`} />
        <span className="text-xs">After · {after.alt}</span>
      </div>
    </div>}
  </figure>
}

export function MetricDeltaSummary({ before, after }: { before: Benchmark['beforeMetrics']; after: Benchmark['afterMetrics'] }) {
  const headingId = useId()
  const rows = summarizeMetricDeltas(before, after)
  if (!rows.length) return null
  return <figure className="chart-section">
    <figcaption id={headingId}>指標の Before / After 差分</figcaption>
    <div className="overflow-x-auto">
      <table aria-labelledby={headingId} className="w-full text-xs">
        <thead>
          <tr>
            <th scope="col" className="text-left">指標</th>
            <th scope="col" className="text-right">Before</th>
            <th scope="col" className="text-right">After</th>
            <th scope="col" className="text-right">変化</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const [beforeText, afterText] = formatMetricPair(row.before, row.after, row.direction === 'unchanged')
            return <tr key={row.label}>
              <th scope="row" className="text-left font-normal">{row.label}</th>
              <td className="num text-right">{beforeText}</td>
              <td className="num text-right">{afterText}</td>
              <td className="num text-right">
                {row.delta === null ? '計測外' : <>{row.delta > 0 ? '+' : ''}{formatMetricNumber(row.delta)}</>}
                {row.percentChange !== null && (
                  <> ({formatPercentChange(row.percentChange)})</>
                )}
              </td>
            </tr>
          })}
        </tbody>
      </table>
    </div>
  </figure>
}

export function FrameTimeEvidence({ before, after }: { before: Benchmark['beforeMetrics']; after: Benchmark['afterMetrics'] }) {
  const rows = frameTimePairs(before, after)
  if (!rows.length) return null
  const max = Math.max(1, ...rows.flatMap((row) => [row.before, row.after]))
  return <figure className="chart-section">
    <figcaption>フレームタイム比較（ms）</figcaption>
    {rows.map(({ label, before, after }) => <div key={label}>
      <strong>{label}</strong>
      <svg className="instrument-wave" viewBox="0 0 400 63" role="img" aria-label={`Before ${before} ms、After ${after} ms`}>
        <text x="0" y="20">Before {before}</text><rect className="chart-budget" x="112" y="8" width={before / max * 285} height="15" />
        <text x="0" y="48">After {after}</text><rect className="chart-bar" x="112" y="36" width={after / max * 285} height="15" />
      </svg>
    </div>)}
  </figure>
}
