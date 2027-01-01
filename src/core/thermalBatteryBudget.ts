import { clamp } from './spatialMath'
import { markdownText, normalizeDashes } from './content'

export interface ThermalBatteryPreset {
  id: string
  headsetId?: string
  name: string
  batteryWh: number
  tdpLimitW: number
}

export const THERMAL_BATTERY_PRESETS = [
  { id: 'quest-3', headsetId: 'quest-3', name: 'Quest 3', batteryWh: 19.44, tdpLimitW: 11.5 },
  { id: 'quest-3s', headsetId: 'quest-3s', name: 'Quest 3S', batteryWh: 16.65, tdpLimitW: 10.5 },
  { id: 'pico-4-ultra', headsetId: 'pico-4-ultra', name: 'PICO 4 Ultra', batteryWh: 21.9, tdpLimitW: 12.0 },
  { id: 'vision-pro', headsetId: 'vision-pro', name: 'Apple Vision Pro', batteryWh: 35.9, tdpLimitW: 18.0 },
] as const satisfies readonly ThermalBatteryPreset[]

export interface ThermalBatteryInput {
  batteryWh: number
  tdpLimitW: number
  refreshHz: number
  renderScale: number
  gpuLoadPct: number
  cpuLoadPct: number
  passthroughEnabled: boolean
  wirelessStreamingMbps: number
  ambientTempC: number
}

export type ThrottleRisk = 'low' | 'moderate' | 'high'

export interface ThermalBatteryOptimized {
  refreshHz: number
  renderScale: number
  gpuLoadPct: number
  totalPowerW: number
  runtimeMinutes: number
  runtimeGainMinutes: number
  powerSavedW: number
}

export interface ThermalBatteryResult {
  input: ThermalBatteryInput
  displayPowerW: number
  socPowerW: number
  passthroughPowerW: number
  wirelessPowerW: number
  totalPowerW: number
  ambientPenalty: number
  effectiveTdpW: number
  thermalHeadroomW: number
  runtimeHours: number
  runtimeMinutes: number
  throttleRisk: ThrottleRisk
  estimatedThrottleMinutes: number | null
  optimized: ThermalBatteryOptimized
  recommendations: string[]
}

export const THERMAL_BATTERY_DEFAULTS: ThermalBatteryInput = {
  batteryWh: 19.44,
  tdpLimitW: 11.5,
  refreshHz: 90,
  renderScale: 1,
  gpuLoadPct: 75,
  cpuLoadPct: 55,
  passthroughEnabled: false,
  wirelessStreamingMbps: 0,
  ambientTempC: 24,
}

const REFRESH_RATES = [72, 80, 90, 120] as const
const EPS = 1e-9

const finiteOr = (value: unknown, fallback: number) =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback

function normalizeRefresh(raw: number) {
  return REFRESH_RATES.reduce<number>((best, hz) =>
    Math.abs(hz - raw) < Math.abs(best - raw) ? hz : best, 90)
}

function normalizeInput(input: Partial<ThermalBatteryInput>): ThermalBatteryInput {
  const defaults = THERMAL_BATTERY_DEFAULTS
  return {
    batteryWh: clamp(finiteOr(input.batteryWh, defaults.batteryWh), 5, 100),
    tdpLimitW: clamp(finiteOr(input.tdpLimitW, defaults.tdpLimitW), 4, 30),
    refreshHz: normalizeRefresh(finiteOr(input.refreshHz, defaults.refreshHz)),
    renderScale: clamp(finiteOr(input.renderScale, defaults.renderScale), 0.7, 1.5),
    gpuLoadPct: clamp(finiteOr(input.gpuLoadPct, defaults.gpuLoadPct), 10, 100),
    cpuLoadPct: clamp(finiteOr(input.cpuLoadPct, defaults.cpuLoadPct), 10, 100),
    passthroughEnabled: input.passthroughEnabled === true,
    wirelessStreamingMbps: clamp(finiteOr(input.wirelessStreamingMbps, defaults.wirelessStreamingMbps), 0, 500),
    ambientTempC: clamp(finiteOr(input.ambientTempC, defaults.ambientTempC), 10, 40),
  }
}

function powerBreakdown(settings: ThermalBatteryInput) {
  const displayPowerW = 1.6 + (settings.refreshHz / 90) * 1.1
  const socPowerW = 1.2
    + (settings.gpuLoadPct / 100) * 4.8 * (settings.renderScale ** 1.35)
    + (settings.cpuLoadPct / 100) * 2.4
  const passthroughPowerW = settings.passthroughEnabled ? 1.85 : 0
  const wirelessPowerW = settings.wirelessStreamingMbps > 0
    ? 0.9 + (settings.wirelessStreamingMbps / 500) * 1.5
    : 0
  const totalPowerW = displayPowerW + socPowerW + passthroughPowerW + wirelessPowerW
  return { displayPowerW, socPowerW, passthroughPowerW, wirelessPowerW, totalPowerW }
}

export function evaluateThermalBattery(input: Partial<ThermalBatteryInput>): ThermalBatteryResult {
  const settings = normalizeInput(input)
  const power = powerBreakdown(settings)

  const ambientPenalty = Math.max(0, settings.ambientTempC - 25) * 0.14
  const effectiveTdpW = Math.max(2.5, settings.tdpLimitW - ambientPenalty)
  const thermalHeadroomW = effectiveTdpW - power.totalPowerW

  const runtimeHours = settings.batteryWh / power.totalPowerW
  const runtimeMinutes = Math.round(runtimeHours * 60)

  const throttleRisk: ThrottleRisk = thermalHeadroomW < -0.5 - EPS
    ? 'high'
    : thermalHeadroomW < 1.0 - EPS ? 'moderate' : 'low'
  const estimatedThrottleMinutes = throttleRisk === 'low'
    ? null
    : Math.max(3, Math.round(18 / Math.max(0.5, 1.2 - thermalHeadroomW)))

  const optimizedSettings: ThermalBatteryInput = {
    ...settings,
    refreshHz: 72,
    renderScale: Math.min(settings.renderScale, 0.9),
    gpuLoadPct: Math.max(10, settings.gpuLoadPct - 15),
  }
  const optimizedPower = powerBreakdown(optimizedSettings).totalPowerW
  const optimizedRuntimeMinutes = Math.round((settings.batteryWh / optimizedPower) * 60)
  const optimized: ThermalBatteryOptimized = {
    refreshHz: optimizedSettings.refreshHz,
    renderScale: optimizedSettings.renderScale,
    gpuLoadPct: optimizedSettings.gpuLoadPct,
    totalPowerW: optimizedPower,
    runtimeMinutes: optimizedRuntimeMinutes,
    runtimeGainMinutes: optimizedRuntimeMinutes - runtimeMinutes,
    powerSavedW: power.totalPowerW - optimizedPower,
  }

  const recommendations: string[] = []
  if (throttleRisk !== 'low') {
    const changes: string[] = []
    if (settings.refreshHz > optimized.refreshHz) changes.push(`${optimized.refreshHz} Hz`)
    if (settings.renderScale > optimized.renderScale) {
      changes.push(`レンダースケール ${optimized.renderScale.toFixed(2)}`)
    }
    if (settings.gpuLoadPct > optimized.gpuLoadPct) {
      changes.push(`GPU 負荷 ${settings.gpuLoadPct}% → ${optimized.gpuLoadPct}%`)
    }
    const warning = `熱余力が ${thermalHeadroomW.toFixed(2)} W と不足しています。`
    const optimization = changes.length
      ? `${changes.join('・')} で約 ${optimized.runtimeGainMinutes} 分延長できます。`
      : ''
    recommendations.push(warning + optimization)
  }
  if (settings.ambientTempC > 25) {
    recommendations.push(
      `環境温度 ${settings.ambientTempC}°C で放熱余力が ${ambientPenalty.toFixed(2)} W 低下します。25°C 以下の環境で使用してください。`,
    )
  }
  if (settings.wirelessStreamingMbps > 0) {
    recommendations.push(
      `ワイヤレスストリーミングで ${power.wirelessPowerW.toFixed(2)} W 消費しています。帯域を下げるか有線接続で駆動時間を延ばせます。`,
    )
  }
  if (settings.passthroughEnabled) {
    recommendations.push(
      `パススルーで ${power.passthroughPowerW.toFixed(2)} W 消費しています。常時表示を避けると発熱を抑えられます。`,
    )
  }
  if (!recommendations.length) {
    recommendations.push(
      `推定駆動時間は ${runtimeMinutes} 分、熱余力は ${thermalHeadroomW.toFixed(2)} W です。この設定は熱予算に収まっています。`,
    )
  }

  return {
    input: settings,
    ...power,
    ambientPenalty,
    effectiveTdpW,
    thermalHeadroomW,
    runtimeHours,
    runtimeMinutes,
    throttleRisk,
    estimatedThrottleMinutes,
    optimized,
    recommendations: recommendations.slice(0, 3),
  }
}

const riskLabels: Readonly<Record<ThrottleRisk, string>> = {
  low: '低',
  moderate: '中',
  high: '高',
}

const fixed = (value: number) => value.toFixed(2)

export function buildThermalBatteryMarkdown(
  input: ThermalBatteryInput,
  result: ThermalBatteryResult,
  presetLabel?: string,
): string {
  const settings = result.input ?? input
  const label = presetLabel?.trim()
  const lines = [
    '# バッテリー・熱設計',
    '',
    ...(label ? [`- 機種: ${markdownText(label)}`] : []),
    `- バッテリー容量: ${fixed(settings.batteryWh)} Wh`,
    `- TDP 上限: ${fixed(settings.tdpLimitW)} W`,
    `- リフレッシュレート: ${settings.refreshHz} Hz`,
    `- レンダースケール: ${fixed(settings.renderScale)}`,
    `- GPU 負荷: ${Math.round(settings.gpuLoadPct)}%`,
    `- CPU 負荷: ${Math.round(settings.cpuLoadPct)}%`,
    `- パススルー: ${settings.passthroughEnabled ? '有効' : '無効'}`,
    `- ワイヤレスストリーミング: ${fixed(settings.wirelessStreamingMbps)} Mbps`,
    `- 環境温度: ${fixed(settings.ambientTempC)}°C`,
    '',
    '## 消費電力の内訳',
    '',
    '| 項目 | 電力 W |',
    '| --- | ---: |',
    `| ディスプレイ | ${fixed(result.displayPowerW)} |`,
    `| SoC (GPU/CPU) | ${fixed(result.socPowerW)} |`,
    `| パススルー | ${fixed(result.passthroughPowerW)} |`,
    `| ワイヤレスストリーミング | ${fixed(result.wirelessPowerW)} |`,
    `| 合計 | ${fixed(result.totalPowerW)} |`,
    '',
    '## 熱・駆動時間',
    '',
    `- 環境ペナルティ: ${fixed(result.ambientPenalty)} W`,
    `- 実効 TDP: ${fixed(result.effectiveTdpW)} W`,
    `- 熱余力: ${fixed(result.thermalHeadroomW)} W`,
    `- 推定駆動時間: ${fixed(result.runtimeHours)} 時間（${result.runtimeMinutes} 分）`,
    `- スロットリングリスク: ${riskLabels[result.throttleRisk]}`,
    `- 推定スロットリング時間: ${result.estimatedThrottleMinutes === null ? 'なし' : result.estimatedThrottleMinutes + ' 分'}`,
    '',
    '## エコプロファイル比較',
    '',
    `- 最適化設定: 72 Hz / レンダースケール ${fixed(result.optimized.renderScale)} / GPU 負荷 ${result.optimized.gpuLoadPct}%`,
    `- 最適化後の消費電力: ${fixed(result.optimized.totalPowerW)} W`,
    `- 消費電力削減: ${fixed(result.optimized.powerSavedW)} W`,
    `- 駆動時間: ${result.runtimeMinutes} 分 → ${result.optimized.runtimeMinutes} 分（+${result.optimized.runtimeGainMinutes} 分）`,
    '',
    '## 推奨アクション',
    '',
    ...result.recommendations.map((item) => `- ${markdownText(item)}`),
  ]
  return normalizeDashes(lines.join('\n') + '\n')
}
