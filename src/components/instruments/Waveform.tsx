export interface WavePoint { x: number; y: number }

export function Waveform({ points, label, unit, target }: {
  points: readonly WavePoint[]
  label: string
  unit: string
  target?: number
}) {
  if (points.length < 2) return <p className="text-muted-foreground">波形の表示に必要なサンプルを待っています。</p>
  const low = Math.min(0, ...points.map((point) => point.y))
  const high = Math.max(low + 0.01, target ?? 0, ...points.map((point) => point.y))
  const first = points[0].x, last = points[points.length - 1].x
  const y = (value: number) => 104 - (value - low) / (high - low) * 77
  return (
    <svg className="instrument-wave" viewBox="0 0 460 132" role="img" aria-label={label}>
      <path d="M10 27V104H450" className="chart-axis" />
      <text x="2" y="17">{Number(high.toFixed(2))} {unit}</text>
      <text x="2" y="124">{Number(low.toFixed(2))} {unit}</text>
      {target !== undefined && <line x1="10" x2="450" y1={y(target)} y2={y(target)} className="chart-target"><title>目標 {target.toFixed(2)} {unit}</title></line>}
      <polyline className="chart-trace" points={points.map((point, i) =>
        (10 + 440 * (last > first ? (point.x - first) / (last - first) : i / (points.length - 1))).toFixed(1) + ',' + y(point.y).toFixed(1),
      ).join(' ')} />
      <text x="450" y="124" textAnchor="end">{label}</text>
    </svg>
  )
}
