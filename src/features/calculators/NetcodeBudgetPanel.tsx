import { useState } from 'react'
import { StatusIndicator } from '@/components/instruments/StatusIndicator'
import { digits } from '@/components/ui/common'
import {
  evaluateNetcodeBudget, MTU_PAYLOAD_BYTES, NETCODE_LIMITS, NETCODE_PRESETS,
  sampleNetcodeScaling, type NetcodeInput,
} from '@/core/netcodeBudget'

const defaults = NETCODE_PRESETS[0]
const rangeLabels = {
  players: '参加人数', tickHz: '更新頻度', activeSpeakers: '同時話者数（自分を除く）', rttMs: '往復遅延（RTT）', jitterMs: 'ジッター',
}
const units = { players: '人', tickHz: 'Hz', activeSpeakers: '人', rttMs: 'ms', jitterMs: 'ms' }
const ranges = (Object.keys(rangeLabels) as (keyof typeof rangeLabels)[]).map(key =>
  [key, rangeLabels[key], defaults[key], ...NETCODE_LIMITS[key]] as const)
const choices = [
  ['trackingPoints', 'トラッキング', [6, 3, 11], ['6 点（頭・両手・腰・両足）', '3 点（頭・両手）', '11 点（フルトラ）']],
  ['compression', '圧縮方式', ['quantized-10bit', 'raw-float32', 'delta-quantized'], ['10 bit 量子化', '非圧縮（Float32）', '差分量子化']],
  ['voiceKbps', '音声（Opus・1 人あたり）', [32, 0, 16, 48], ['32 kbps', 'オフ', '16 kbps', '48 kbps']],
] as const
export const netcodeFields = [
  ...ranges,
  ...choices.map(([key, label, options]) => [key, label, options.map(String)] as const),
]

const statuses = { optimal: ['適正', 'ok'], caution: ['注意', 'warn'], overload: ['過負荷', 'error'] } as const

function ScalingChart({ input }: { input: NetcodeInput }) {
  const samples = sampleNetcodeScaling(input)
  const first = samples[0]
  const last = samples[samples.length - 1]
  const current = samples[input.players - first.players]
  const top = Math.ceil(last.clientDownKbps / 100) * 100
  const x = (n: number) => 60 + (n - first.players) * 330 / (last.players - first.players)
  const y = (kbps: number) => 126 - kbps * 110 / top
  return <figure className="w-full max-w-xl">
    <figcaption>参加人数とクライアント下り帯域（kbps）</figcaption>
    <svg viewBox="0 0 414 158" role="img" className="w-full num text-sm"
      aria-label={`下り帯域は 2 人で ${first.clientDownKbps.toFixed(1)} kbps、80 人で ${last.clientDownKbps.toFixed(1)} kbps。現在 ${input.players} 人で ${current.clientDownKbps.toFixed(1)} kbps`}>
      {[0, top / 2, top].map(value => <g key={value}>
        <line x1="60" x2="390" y1={y(value)} y2={y(value)} className="stroke-border" vectorEffect="non-scaling-stroke" />
        <text x="52" y={y(value) + 5} textAnchor="end" className="fill-muted-foreground">{value}</text>
      </g>)}
      {[2, 20, 40, 60, 80].map(n => <text key={n} x={x(n)} y="149" textAnchor="middle"
        className="fill-muted-foreground">{n}人</text>)}
      <polyline points={samples.map(p => x(p.players) + ',' + y(p.clientDownKbps)).join(' ')}
        fill="none" className="stroke-accent" strokeWidth="2" vectorEffect="non-scaling-stroke" />
      <line x1={x(input.players)} x2={x(input.players)} y1={y(current.clientDownKbps)} y2="126"
        strokeDasharray="4 4" className="stroke-foreground" vectorEffect="non-scaling-stroke" />
      <circle cx={x(input.players)} cy={y(current.clientDownKbps)} r="5" className="fill-foreground stroke-surface-2"
        vectorEffect="non-scaling-stroke" />
    </svg>
  </figure>
}

export function NetcodeBudgetPanel() {
  const [input, setInput] = useState<NetcodeInput>(defaults)
  const preset = NETCODE_PRESETS.find(p => netcodeFields.every(([key]) => p[key] === input[key]))
  const activeSpeakers = Math.min(input.activeSpeakers, input.players - 1)
  const result = evaluateNetcodeBudget({ ...input, activeSpeakers })
  const [status, tone] = statuses[result.status]
  function update(patch: Partial<NetcodeInput>) {
    setInput(current => ({ ...current, ...patch }))
  }
  return <div className="split">
    <section className="panel scroll pad">
      <div className="stack">
        <h2>同期設定</h2>
        <label className="field">プリセット
          <select value={preset?.id ?? ''} onChange={e => setInput(NETCODE_PRESETS.find(p => p.id === e.target.value) ?? defaults)}>
            <option value="" disabled>カスタム</option>
            {NETCODE_PRESETS.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        {choices.map(([key, label, options, labels]) => <label key={key} className="field">{label}
          <select value={input[key]} onChange={e => update({ [key]: options[e.target.selectedIndex] })}>
            {options.map((value, i) => <option key={value} value={value}>{labels[i]}</option>)}
          </select>
        </label>)}
        {ranges.map(([key, label, , min, max]) => {
          const muted = key === 'activeSpeakers' && !input.voiceKbps
          const value = key === 'activeSpeakers' ? activeSpeakers : input[key]
          const valueText = muted ? 'オフ' : value + ' ' + units[key]
          return <label key={key} className="field">
            <span className="spread">{label}<span className="num">{valueText}</span></span>
            <input type="range" className="w-full h-8" min={min} max={key === 'activeSpeakers' ? Math.min(max, input.players - 1) : max}
              disabled={muted} aria-label={label} aria-valuetext={valueText} value={value}
              onChange={e => update({ [key]: e.target.valueAsNumber })} />
          </label>
        })}
      </div>
    </section>
    <section className="panel scroll pad netcode-results" aria-label="帯域と同期遅延" tabIndex={0}>
      <div className="stack">
        <div role="status" aria-atomic="true">
          <div className="spread flex-wrap"><h2>クライアント下り</h2><StatusIndicator tone={tone}>{status}</StatusIndicator></div>
          <div className="num"><span className="value">{result.clientDownKbps.toFixed(2)}</span> kbps</div>
          <div className="spread flex-wrap">
            <span>体感モーション遅延 <strong className="num">{result.motionLatencyMs} ms</strong></span>
            <StatusIndicator tone={result.mtuExceeded ? 'warn' : 'ok'}>
              {result.mtuExceeded ? digits(`MTU 超過 ・ ${result.packetsPerTick} 分割`) : 'MTU 内'}
            </StatusIndicator>
          </div>
        </div>
        <table><tbody>
          <tr><th scope="row">クライアント上り（発話時）</th><td className="num text-right">{result.clientUpKbps.toFixed(2)} kbps</td></tr>
          <tr><th scope="row">サーバー総下り</th><td className="num text-right">{result.serverDownMbps.toFixed(3)} Mbps</td></tr>
          <tr><th scope="row">推奨補間バッファ</th><td className="num text-right">{result.interpBufferMs} ms</td></tr>
          <tr><th scope="row">上りパケット</th><td className="num text-right">{result.upPacketBytes} B</td></tr>
          <tr><th scope="row">下りペイロード / 上限</th><td className="num text-right">{result.downPayloadBytes} / {MTU_PAYLOAD_BYTES} B</td></tr>
        </tbody></table>
        <ScalingChart input={input} />
        <h3>最適化のヒント</h3>
        {result.advice.map(tip => <p key={tip}>{digits(tip)}</p>)}
      </div>
    </section>
  </div>
}
