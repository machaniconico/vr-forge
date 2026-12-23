import { useEffect, useState } from 'react'
import { RANKS, rankOf } from '@/core/readiness'

const TICKS = 50
const fill = {
  D: 'var(--color-temper-d)',
  C: 'var(--color-temper-c)',
  B: 'var(--color-temper-b)',
  A: 'var(--color-temper-a)',
  S: 'var(--color-temper-s)',
} as const

// 点灯の演出はセッションで 1 回だけ
let ignited = false

/** 焼き色 5 段の刻印ゲージ。色だけに意味を持たせず Rank の文字を併記する */
export function TemperGauge({ score }: { score: number }) {
  const value = Math.max(0, Math.min(100, score))
  const rank = rankOf(value)
  const [animate] = useState(() => !ignited)
  useEffect(() => {
    ignited = true
  }, [])
  return (
    <div
      role="meter"
      aria-label="就職準備度"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={value}
      aria-valuetext={`${value} 点、Rank ${rank}`}
    >
      <svg viewBox={`0 0 ${TICKS * 8} 22`} preserveAspectRatio="none" className="block w-full h-[22px]" aria-hidden>
        {Array.from({ length: TICKS }, (_, i) => {
          const point = (i * 100) / TICKS
          const lit = value > point
          const boundary = RANKS.some((step) => step.min > 0 && step.min >= point && step.min < point + 100 / TICKS)
          return (
            <rect
              key={i}
              x={i * 8 + 1}
              y={lit || boundary ? 0 : 5}
              width={5}
              height={lit || boundary ? 22 : 17}
              className={lit && animate ? 'temper-ignite' : undefined}
              style={
                {
                  fill: lit ? fill[rankOf(point)] : 'var(--color-border-strong)',
                  '--tick': i,
                } as React.CSSProperties
              }
            />
          )
        })}
      </svg>
      <div className="flex text-[12px] num mt-1" aria-hidden>
        {RANKS.map((step, i) => (
          <span
            key={step.rank}
            className={step.rank === rank ? 'text-foreground font-medium' : 'text-muted-foreground'}
            style={{ width: (RANKS[i + 1]?.min ?? 100) - step.min + '%' }}
          >
            {step.rank}
          </span>
        ))}
      </div>
    </div>
  )
}
