/** 270 度の円弧ゲージ。中央に達成数を数字で併記する */
export function ArcGauge({
  value,
  max,
  label,
  size = 48,
}: {
  value: number
  max: number
  label: string
  size?: number
}) {
  const ratio = max > 0 ? Math.max(0, Math.min(1, value / max)) : 0
  const radius = 20
  const length = 2 * Math.PI * radius * 0.75
  const arc = {
    cx: 24,
    cy: 24,
    r: radius,
    fill: 'none',
    strokeWidth: 4,
    transform: 'rotate(135 24 24)',
    strokeDasharray: `${length} ${2 * Math.PI * radius}`,
  }
  return (
    <svg
      viewBox="0 0 48 48"
      width={size}
      height={size}
      role="img"
      aria-label={`${label} ${value} / ${max}`}
      className="shrink-0"
    >
      <circle {...arc} stroke="var(--color-border-strong)" strokeOpacity="0.75" />
      {ratio > 0 && (
        <circle
          {...arc}
          stroke={ratio === 1 ? 'var(--color-success)' : 'var(--color-foreground)'}
          strokeDasharray={`${length * ratio} ${2 * Math.PI * radius}`}
        />
      )}
      <text x="24" y="29" textAnchor="middle" fill="var(--color-foreground)" className="num" fontSize="13">
        {value}/{max}
      </text>
    </svg>
  )
}
