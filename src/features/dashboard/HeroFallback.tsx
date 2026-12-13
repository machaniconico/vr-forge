/** 3D の読み込み前、WebGL 失敗時、reduced-motion 用の上面視の光学図。画角は実値で描く */
export function HeroFallback({
  fovHorizontal,
  distanceM,
  ipdMm,
}: {
  fovHorizontal: number
  distanceM: number
  ipdMm: number
}) {
  const tan = Math.tan((Math.min(150, Math.max(10, fovHorizontal)) * Math.PI) / 360)
  const centre = 280
  const base = 292
  const spread = 26
  // 左右の端が枠内に収まる到達距離
  const reach = Math.min(222, (270 - spread) / tan)
  const converge = reach * 0.66
  const eyes = [
    { x: centre - spread, name: 'L', color: 'var(--color-accent)' },
    { x: centre + spread, name: 'R', color: 'var(--color-foreground)' },
  ]
  return (
    <svg
      viewBox="0 0 560 360"
      className="absolute inset-0 w-full h-full px-3 py-14"
      role="img"
      aria-label={`上面視の模式図。水平 FOV ${fovHorizontal} 度、収束面 ${distanceM} m、IPD ${ipdMm} mm`}
    >
      {[1, 2, 3, 4].map((i) => (
        <circle
          key={i}
          cx={centre}
          cy={base}
          r={(reach * i) / 4}
          fill="none"
          stroke="var(--color-border)"
          strokeDasharray="3 5"
        />
      ))}
      {eyes.map((eye) => {
        // 収束面で左右の中心が光軸に一致するように傾ける
        const middle = eye.x + (centre - eye.x) * (reach / converge)
        const half = tan * reach
        const points = `${eye.x},${base} ${middle - half},${base - reach} ${middle + half},${base - reach}`
        return (
          <g key={eye.name}>
            <polygon points={points} fill={eye.color} fillOpacity="0.06" stroke={eye.color} strokeOpacity="0.8" />
            <circle cx={eye.x} cy={base} r="13" fill="var(--color-surface-2)" stroke={eye.color} strokeWidth="2" />
            <text x={eye.x} y={base + 32} textAnchor="middle" fill={eye.color} className="num" fontSize="14">
              {eye.name}
            </text>
          </g>
        )
      })}
      <line x1={centre} y1={base} x2={centre} y2={base - reach - 8} stroke="var(--color-temper-a)" strokeOpacity="0.6" />
      <line
        x1={centre - tan * converge}
        y1={base - converge}
        x2={centre + tan * converge}
        y2={base - converge}
        stroke="var(--color-temper-a)"
        strokeWidth="2"
      />
      <circle cx={centre} cy={base - converge} r="7" fill="none" stroke="var(--color-temper-a)" />
      <text x={centre + 14} y={base - converge - 8} fill="var(--color-muted-foreground)" className="num" fontSize="13">
        収束 {distanceM} m
      </text>
    </svg>
  )
}
