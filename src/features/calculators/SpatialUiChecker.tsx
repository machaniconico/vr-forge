import { useState } from 'react'
import { StatusIndicator, type StatusTone } from '@/components/instruments/StatusIndicator'
import { digits } from '@/components/ui/common'
import {
  evaluateSpatialUi, usableSpatialPpd, SPATIAL_UI_LIMITS, SPATIAL_UI_PRESETS, VAC_BOUNDARIES, type SpatialUiInput,
} from '@/core/spatialUi'

type Settings = Omit<SpatialUiInput, 'ppd'>
const defaults = SPATIAL_UI_PRESETS[1]
const labels: Record<keyof Settings, string> = {
  distanceM: '表示距離 m', canvasWidthM: 'キャンバス幅 m',
  canvasWidthPx: '横解像度 px', fontSizePx: 'フォントサイズ px',
}
export const spatialFields = (Object.keys(labels) as (keyof Settings)[]).map(key => {
  const [min, max] = SPATIAL_UI_LIMITS[key]
  const step = key === 'distanceM' || key === 'canvasWidthM' ? 0.01 : 1
  return [key, labels[key], defaults[key], min, max, step] as const
})

const ranks = {
  optimal: ['最適', 'ok'], readable: ['読める（最適未満）', 'warn'], marginal: ['やや小さい', 'warn'], 'too-small': ['小さすぎる', 'error'],
} as const
const zones = {
  danger: ['危険', 'error', '眼精疲労や二重像のリスクが高い距離です。'],
  caution: ['注意', 'warn', '短時間だけ使う操作パネル向けです。'],
  comfort: ['快適', 'ok', '長時間の作業に適した距離です。'],
  far: ['遠景', 'off', '遠くから見る看板などに適した距離です。'],
} as const
const colors: Record<StatusTone, string> = {
  error: 'fill-destructive', warn: 'fill-warning', ok: 'fill-success', off: 'fill-muted-foreground',
}

function VacScale({ distance, zone }: { distance: number; zone: keyof typeof zones }) {
  const [min, max] = SPATIAL_UI_LIMITS.distanceM
  const ticks = [min, ...VAC_BOUNDARIES, max]
  // 近距離の狭い区間も読めるよう、ゾーンごとに等幅で表示する。
  const i = Object.keys(zones).indexOf(zone)
  const x = 20 + 84 * (i + (distance - ticks[i]) / (ticks[i + 1] - ticks[i]))
  return (
    <svg viewBox="0 0 376 78" className="w-full max-w-xl text-sm" role="img"
      aria-label={`VAC 距離図、現在 ${distance} m、${zones[zone][0]}。快適範囲は 1.2〜3 m`}>
      {Object.values(zones).map(([name, tone], index) => (
        <g key={name} transform={`translate(${20 + index * 84} 0)`}>
          <text x="42" y="16" textAnchor="middle" className="fill-foreground">{name}</text>
          <rect y="32" width="84" height="8" className={colors[tone]} />
        </g>
      ))}
      {ticks.map((tick, index) => (
        <g key={tick} transform={`translate(${20 + index * 84} 0)`}>
          <path d="M0 40V48" className="stroke-muted-foreground" />
          <text y="64" textAnchor="middle" className="fill-muted-foreground num">{tick}</text>
        </g>
      ))}
      <path d="M-5 22H5L0 29Z M-1 29H1V46H-1Z" transform={`translate(${x} 0)`}
        className="fill-foreground stroke-surface-2" />
    </svg>
  )
}

export function SpatialUiChecker({ ppd, name }: { ppd: number; name: string }) {
  const [settings, setSettings] = useState<Settings>(defaults)
  const [invalid, setInvalid] = useState<Partial<Record<keyof Settings, string>>>({})
  if (!usableSpatialPpd(ppd)) return (
    <section className="panel pad stack">
      <h2>{digits(name)}</h2>
      <p role="status">PPD を計算できません。「光学 PPD / FOV」で片眼の解像度と視野角を設定してください。</p>
    </section>
  )
  const valid = Object.keys(invalid).length === 0
  function change(key: keyof Settings, value: string, ok: boolean) {
    const next = { ...invalid }
    if (ok) {
      delete next[key]
      setSettings({ ...settings, [key]: Number(value) })
    } else next[key] = value
    setInvalid(next)
  }
  const result = evaluateSpatialUi({ ...settings, ppd })
  const [rank, rankTone] = ranks[result.readability]
  const [zone, zoneTone, hint] = zones[result.vacZone]
  const size = result.recommendedMinFontPx
  const exceeds = size > SPATIAL_UI_LIMITS.fontSizePx[1]
  return (
    <div className="split">
      <div className="panel scroll pad">
        <div className="stack">
          <div className="spread"><h2>{digits(name)}</h2><span className="num">{ppd.toFixed(2)} PPD</span></div>
          <label className="field">プリセット
            <select value={SPATIAL_UI_PRESETS.findIndex(p => valid && spatialFields.every(([k]) => p[k] === settings[k]))}
              onChange={e => { setSettings(SPATIAL_UI_PRESETS[Number(e.target.value)]); setInvalid({}) }}>
              <option value={-1} disabled>カスタム</option>
              {SPATIAL_UI_PRESETS.map((p, index) => <option key={p.name} value={index}>{p.name}（{p.distanceM} m）</option>)}
            </select>
          </label>
          {spatialFields.map(([key, label, , min, max, step]) => {
            const error = invalid[key] !== undefined
            return <div key={key}>
              <label className="spread">{label}
                <input type="number" className="num w-28 text-right" min={min} max={max} step={step} required
                  value={invalid[key] ?? settings[key]} aria-invalid={error} aria-describedby={error ? key : undefined}
                  onChange={e => change(key, e.target.value, e.target.validity.valid)} />
              </label>
              <input type="range" className="w-full h-8" min={min} max={max} step={step}
                aria-label={label + ' スライダー'} value={settings[key]} onChange={e => change(key, e.target.value, true)} />
              {error && <small id={key} className="text-destructive">{digits(`${min}〜${max} の範囲で ${step} 刻みで入力してください。`)}</small>}
            </div>
          })}
        </div>
      </div>
      <section className="panel scroll pad">
        {!valid ? <p role="status">入力範囲を確認してください。</p> : <div className="stack">
          <div className="spread" role="status">
            <h2>空間 UI 可読性</h2><StatusIndicator tone={rankTone}>{rank}</StatusIndicator>
          </div>
          <div className="num"><span className="value">{result.arcmin.toFixed(1)}</span> 角分</div>
          <table><tbody>
            <tr><th scope="row">HMD 上の文字の高さ</th><td className="num text-right">{result.renderedPx.toFixed(2)} px</td></tr>
            <tr><th scope="row">文字の物理高さ</th><td className="num text-right">{result.charHeightMm.toFixed(2)} mm</td></tr>
            <tr><th scope="row">パネルの水平視角</th><td className="num text-right">{result.canvasFovDeg.toFixed(2)}°</td></tr>
          </tbody></table>
          <div className="spread flex-wrap">
            <strong>{digits(`推奨最小フォントサイズ ${size} px`)}</strong>
            <button className="primary" disabled={exceeds || size === settings.fontSizePx}
              onClick={() => setSettings({ ...settings, fontSizePx: size })}>
              {size === settings.fontSizePx ? '適用済み' : '推奨値を適用'}
            </button>
          </div>
          {exceeds && <p className="text-warning">{digits('上限の 160 px を超えています。キャンバス幅を広げるか、表示距離を短くしてください。')}</p>}
          <p className="text-muted-foreground">{digits('視角 20 角分以上、HMD 上で 14 px 以上が「最適」の目安です。')}</p>
          <div className="spread flex-wrap border-t border-border pt-4" role="status">
            <h2>輻輳調節矛盾（VAC）</h2>
            <StatusIndicator tone={zoneTone}>{digits(`${settings.distanceM} m`)} {zone}</StatusIndicator>
          </div>
          <VacScale distance={settings.distanceM} zone={result.vacZone} />
          <p>{hint}</p>
          <small className="text-muted-foreground">距離の単位は m。各ゾーンを等幅で表示しています。</small>
        </div>}
      </section>
    </div>
  )
}
