import { useState } from 'react'
import { Copy, Save } from 'lucide-react'
import { StatusIndicator } from '@/components/instruments/StatusIndicator'
import { app, fail, toast } from '@/components/ui/common'
import {
  THERMAL_BATTERY_DEFAULTS, THERMAL_BATTERY_PRESETS,
  buildThermalBatteryMarkdown, evaluateThermalBattery,
  type ThermalBatteryInput, type ThrottleRisk,
} from '@/core/thermalBatteryBudget'

const riskLabels: Readonly<Record<ThrottleRisk, string>> = {
  low: '低', moderate: '中', high: '高',
}
const riskTones = { low: 'ok', moderate: 'warn', high: 'error' } as const
const riskText = { low: 'text-success', moderate: 'text-warning', high: 'text-destructive' } as const
const round2 = (value: number) => Number(value.toFixed(2))
const signed = (value: number) => (value > 0 ? '+' : '') + value.toFixed(2)

export function ThermalBatteryPanel() {
  const [input, setInput] = useState<ThermalBatteryInput>(() => ({ ...THERMAL_BATTERY_DEFAULTS }))
  const [busy, setBusy] = useState<'' | 'copy' | 'save'>('')
  const result = evaluateThermalBattery(input)
  const settings = result.input
  const preset = THERMAL_BATTERY_PRESETS.find((item) =>
    item.batteryWh === input.batteryWh && item.tdpLimitW === input.tdpLimitW)
  const presetLabel = preset?.name ?? 'カスタム'
  const optimizedHeadroomW = result.effectiveTdpW - result.optimized.totalPowerW

  function update(patch: Partial<ThermalBatteryInput>) {
    setInput((current) => ({ ...current, ...patch }))
  }

  function applyPreset(id: string) {
    const next = THERMAL_BATTERY_PRESETS.find((item) => item.id === id)
    if (!next) return
    update({ batteryWh: next.batteryWh, tdpLimitW: next.tdpLimitW })
  }

  function numberField(
    key: 'batteryWh' | 'tdpLimitW', label: string, min: number, max: number, step: number, unit: string,
  ) {
    const value = input[key]
    return <label className="field min-w-0 !gap-1">
      <span className="spread gap-2">{label}<span className="text-xs text-muted-foreground">{unit}</span></span>
      <input className="num tabular-nums" type="number" min={min} max={max} step={step}
        aria-label={label}
        value={Number.isFinite(value) ? value : ''}
        onChange={(event) => update({ [key]: event.target.valueAsNumber })}
        onBlur={() => { if (value !== settings[key]) update({ [key]: settings[key] }) }} />
    </label>
  }

  function rangeField(
    key: 'renderScale' | 'gpuLoadPct' | 'cpuLoadPct' | 'wirelessStreamingMbps' | 'ambientTempC',
    label: string, min: number, max: number, step: number, display: (value: number) => string,
  ) {
    const value = settings[key]
    return <label className="field !gap-0">
      <span className="spread">{label}<span className="num tabular-nums">{display(value)}</span></span>
      <input type="range" className="w-full" min={min} max={max} step={step} value={value}
        aria-label={label} aria-valuetext={display(value)}
        onChange={(event) => update({ [key]: event.target.valueAsNumber })} />
    </label>
  }

  async function copyMarkdown() {
    setBusy('copy')
    try {
      await navigator.clipboard.writeText(buildThermalBatteryMarkdown(settings, result, presetLabel))
      toast('バッテリー・熱設計の Markdown をコピーしました')
    } catch (error) { fail(error) }
    finally { setBusy('') }
  }

  async function saveBenchmark() {
    setBusy('save')
    try {
      app().saveBenchmark({
        id: crypto.randomUUID(),
        createdAt: new Date().toISOString(),
        title: 'バッテリー・熱設計 / ' + presetLabel,
        category: 'optimization',
        headsetId: preset?.headsetId ?? app().selectedHeadsetId,
        source: 'simulation',
        inputs: {
          preset: presetLabel,
          batteryWh: settings.batteryWh,
          tdpLimitW: settings.tdpLimitW,
          refreshHz: settings.refreshHz,
          renderScale: settings.renderScale,
          gpuLoadPct: settings.gpuLoadPct,
          cpuLoadPct: settings.cpuLoadPct,
          passthroughEnabled: settings.passthroughEnabled,
          wirelessStreamingMbps: settings.wirelessStreamingMbps,
          ambientTempC: settings.ambientTempC,
        },
        beforeMetrics: {
          '総消費電力 W': round2(result.totalPowerW),
          '熱余力 W': round2(result.thermalHeadroomW),
          '駆動時間 分': result.runtimeMinutes,
        },
        afterMetrics: {
          '総消費電力 W': round2(result.optimized.totalPowerW),
          '熱余力 W': round2(optimizedHeadroomW),
          '駆動時間 分': result.optimized.runtimeMinutes,
          '消費電力削減 W': round2(result.optimized.powerSavedW),
          '駆動時間延長 分': result.optimized.runtimeGainMinutes,
        },
        notes: buildThermalBatteryMarkdown(settings, result, presetLabel),
      })
      await app().savePersistence()
      if (app().persistenceError) return
      toast('Portfolio ベンチマークを保存しました')
    } catch (error) { fail(error) }
    finally { setBusy('') }
  }

  const kpis = [
    {
      label: '推定駆動時間',
      value: result.runtimeMinutes + ' 分',
      note: result.runtimeHours.toFixed(2) + ' 時間',
      className: 'text-foreground',
    },
    {
      label: '総消費電力',
      value: result.totalPowerW.toFixed(2) + ' W',
      note: '内訳合計',
      className: 'text-foreground',
    },
    {
      label: '熱余力',
      value: signed(result.thermalHeadroomW) + ' W',
      note: '実効 TDP ' + result.effectiveTdpW.toFixed(2) + ' W',
      className: riskText[result.throttleRisk],
    },
    {
      label: 'スロットリングリスク',
      value: riskLabels[result.throttleRisk],
      note: result.estimatedThrottleMinutes === null
        ? '余裕あり'
        : '約 ' + result.estimatedThrottleMinutes + ' 分で低下',
      className: riskText[result.throttleRisk],
    },
  ]

  return <div className="split">
    <section className="panel scroll pad min-w-0" aria-label="バッテリー・熱設計の入力">
      <div className="stack !gap-2">
        <h2>バッテリー・熱設計</h2>
        <div className="stack !gap-1.5">
          <span className="text-sm text-muted-foreground">HMD プリセット</span>
          <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="HMD プリセット">
            {THERMAL_BATTERY_PRESETS.map((item) => <button key={item.id} type="button" className="min-h-11 whitespace-normal"
              aria-pressed={preset?.id === item.id} onClick={() => applyPreset(item.id)}>{item.name}</button>)}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          {numberField('batteryWh', 'バッテリー容量', 5, 100, 0.01, 'Wh')}
          {numberField('tdpLimitW', 'TDP 上限', 4, 30, 0.1, 'W')}
        </div>

        <label className="field min-w-0 !gap-1">リフレッシュレート
          <select value={settings.refreshHz}
            onChange={(event) => update({ refreshHz: Number(event.target.value) })}>
            {[72, 80, 90, 120].map((hz) => <option key={hz} value={hz}>{hz} Hz</option>)}
          </select>
        </label>

        {rangeField('renderScale', 'レンダースケール', 0.7, 1.5, 0.05, (value) => value.toFixed(2))}
        {rangeField('gpuLoadPct', 'GPU 負荷', 10, 100, 1, (value) => Math.round(value) + '%')}
        {rangeField('cpuLoadPct', 'CPU 負荷', 10, 100, 1, (value) => Math.round(value) + '%')}

        <label className="row">
          <input type="checkbox" checked={settings.passthroughEnabled}
            onChange={(event) => update({ passthroughEnabled: event.target.checked })} />
          パススルーを有効にする
        </label>

        {rangeField('wirelessStreamingMbps', 'ワイヤレスストリーミング', 0, 500, 10,
          (value) => Math.round(value) + ' Mbps')}
        {rangeField('ambientTempC', '環境温度', 10, 40, 1, (value) => Math.round(value) + '°C')}
      </div>
    </section>

    <section className="panel scroll pad min-w-0" aria-label="バッテリー・熱設計の評価" tabIndex={0}>
      <div className="stack !gap-2">
        <div className="stack !gap-1.5" role="status">
          <div className="spread flex-wrap gap-2">
            <h2>{presetLabel} · {settings.refreshHz} Hz</h2>
            <StatusIndicator tone={riskTones[result.throttleRisk]}>
              スロットリングリスク {riskLabels[result.throttleRisk]}
            </StatusIndicator>
          </div>
          <p className="text-sm text-muted-foreground">
            バッテリー {settings.batteryWh.toFixed(2)} Wh / TDP 上限 {settings.tdpLimitW.toFixed(2)} W /
            環境 {Math.round(settings.ambientTempC)}°C
          </p>
        </div>

        <dl className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,11rem),1fr))] gap-2">
          {kpis.map((item) => <div key={item.label} className="rounded-[8px] border bg-surface-0 px-3 py-2">
            <dt className="text-sm text-muted-foreground">{item.label}</dt>
            <dd className={'num tabular-nums ' + item.className}>
              <span className="value">{item.value}</span>
              <span className="block text-[12px] text-muted-foreground">{item.note}</span>
            </dd>
          </div>)}
        </dl>

        <h3>消費電力の内訳</h3>
        <div className="overflow-x-auto rounded-[8px] border" role="region" aria-label="消費電力の内訳" tabIndex={0}>
          <table className="[&_th]:py-1.5 [&_td]:py-1.5">
            <thead><tr>
              <th scope="col">項目</th>
              <th scope="col" className="text-right">電力 W</th>
            </tr></thead>
            <tbody>
              {[
                ['ディスプレイ', result.displayPowerW],
                ['SoC (GPU/CPU)', result.socPowerW],
                ['パススルー', result.passthroughPowerW],
                ['ワイヤレスストリーミング', result.wirelessPowerW],
              ].map(([label, value]) => <tr key={String(label)}>
                <th scope="row">{label}</th>
                <td className="num text-right tabular-nums">{(value as number).toFixed(2)}</td>
              </tr>)}
              <tr>
                <th scope="row">合計</th>
                <td className="num text-right tabular-nums"><strong>{result.totalPowerW.toFixed(2)}</strong></td>
              </tr>
            </tbody>
          </table>
        </div>

        <section className="stack !gap-2 rounded-[8px] border bg-surface-0 px-3 py-2" aria-label="Before → After エコプロファイル">
          <div className="spread flex-wrap gap-2">
            <h3>Before → After エコプロファイル</h3>
            <span className="text-sm text-muted-foreground">
              72 Hz / スケール {result.optimized.renderScale.toFixed(2)} / GPU {result.optimized.gpuLoadPct}%
            </span>
          </div>
          <dl className="grid grid-cols-2 gap-2">
            <div>
              <dt className="text-sm text-muted-foreground">消費電力削減</dt>
              <dd className={'num tabular-nums ' + (result.optimized.powerSavedW > 0 ? 'text-success' : 'text-muted-foreground')}>
                {result.optimized.powerSavedW.toFixed(2)} W（{result.totalPowerW.toFixed(2)} → {result.optimized.totalPowerW.toFixed(2)}）
              </dd>
            </div>
            <div>
              <dt className="text-sm text-muted-foreground">駆動時間延長</dt>
              <dd className={'num tabular-nums ' + (result.optimized.runtimeGainMinutes > 0 ? 'text-success' : 'text-muted-foreground')}>
                +{result.optimized.runtimeGainMinutes} 分（{result.runtimeMinutes} → {result.optimized.runtimeMinutes} 分）
              </dd>
            </div>
          </dl>
        </section>

        <h3>推奨アクション</h3>
        <ol className="list-decimal space-y-1 pl-5">
          {result.recommendations.map((item, index) => <li key={index}>{item}</li>)}
        </ol>

        <div className="actions flex-wrap border-t pt-2">
          <button type="button" className="min-h-11" disabled={!!busy} onClick={() => void copyMarkdown()}>
            <Copy size={16} aria-hidden />{busy === 'copy' ? 'コピー中' : 'Markdown をコピー'}
          </button>
          <button type="button" className="primary min-h-11" disabled={!!busy} onClick={() => void saveBenchmark()}>
            <Save size={16} aria-hidden />{busy === 'save' ? '保存中' : 'ベンチマーク保存'}
          </button>
        </div>
      </div>
    </section>
  </div>
}
