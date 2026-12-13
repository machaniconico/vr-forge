import type { SkillScore } from '@/core/readiness'
export function RadarChart({ skills }: { skills: SkillScore[] }) {
  const xy = (i: number, r: number) => [
    190 + r * Math.sin((i * Math.PI) / 3),
    150 - r * Math.cos((i * Math.PI) / 3),
  ]
  const shape = (r: number) => skills.map((_, i) => xy(i, r).join(',')).join(' ')
  return (
    <svg
      viewBox="36 0 308 306"
      role="img"
      aria-label={skills.map((s) => s.label + ' ' + s.score).join('、')}
      className="mx-auto w-full max-w-[460px]"
    >
      {[20, 40, 60, 80, 100].map((r) => (
        <polygon
          key={r}
          points={shape(r)}
          fill="none"
          stroke={r === 100 ? 'var(--color-border-strong)' : 'var(--color-border)'}
        />
      ))}
      {skills.map(({ label, score }, i) => {
        const [x, y] = xy(i, 132),
          [a, b] = xy(i, 100)
        return (
          <g key={label}>
            <line x1={190} y1={150} x2={a} y2={b} stroke="var(--color-border)" />
            <text x={x} y={y - 2} textAnchor="middle" fill="var(--color-muted-foreground)" fontSize="17">
              {label}
            </text>
            <text className="num" x={x} y={y + 18} textAnchor="middle" fill="currentColor" fontSize="17">
              {score}
            </text>
            <circle
              cx="190"
              cy="150"
              r="3"
              fill="currentColor"
              style={{
                transform:
                  'translate(' +
                  xy(i, score)
                    .map((v, j) => v - (j ? 150 : 190) + 'px')
                    .join(',') +
                  ')',
                transition: 'transform 200ms ease-out',
              }}
            />
          </g>
        )
      })}
      <polygon
        className="radar-shape"
        points={skills.map(({ score }, i) => xy(i, score).join(',')).join(' ')}
        stroke="currentColor"
        strokeWidth="2"
        fill="currentColor"
        fillOpacity=".14"
      />
    </svg>
  )
}
