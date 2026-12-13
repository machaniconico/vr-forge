import { useId, useState } from 'react'
import { frameTimePairs } from '@/core/portfolioEvidence'
import type { Benchmark, Snapshot } from '@/core/portfolioBuilder'

export function CompareImages({ before, after, swap }: { before: Snapshot; after: Snapshot; swap: () => void }) {
  const [value, setValue] = useState(50)
  const clip = useId()
  return <figure className="chart-section stack">
    <figcaption className="spread flex-wrap"><h3>Before / After 画像比較</h3><button onClick={swap}>画像を入れ替え</button></figcaption>
    <svg className="portfolio-image-compare" viewBox="0 0 800 450" role="img" aria-label={`Before: ${before.alt}、After: ${after.alt}`}>
      <defs><clipPath id={clip}><rect x="0" y="0" width={value * 8} height="450" /></clipPath></defs>
      <image href={before.pngBase64} width="800" height="450" />
      <g clipPath={`url(#${clip})`}>
        <rect width="800" height="450" className="compare-backdrop" />
        <image href={after.pngBase64} width="800" height="450" />
      </g>
      <line x1={value * 8} x2={value * 8} y1="0" y2="450" className="chart-target" />
    </svg>
    <label className="field"><span className="spread">After の表示範囲 <span className="num">{value}%</span></span>
      <input type="range" min="0" max="100" value={value} onChange={(e) => setValue(Number(e.target.value))} />
    </label>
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
