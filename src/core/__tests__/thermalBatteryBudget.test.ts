import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { ThermalBatteryPanel } from '../../features/calculators/ThermalBatteryPanel'
import { HEADSETS } from '../headsets'
import {
  THERMAL_BATTERY_DEFAULTS, THERMAL_BATTERY_PRESETS,
  buildThermalBatteryMarkdown, evaluateThermalBattery,
} from '../thermalBatteryBudget'

const noEmDash = /[\u2014\u2015]/

describe('evaluateThermalBattery', () => {
  it('evaluates the default Quest 3 profile', () => {
    const result = evaluateThermalBattery({})
    expect(result.input).toEqual(THERMAL_BATTERY_DEFAULTS)
    expect(result.displayPowerW).toBeCloseTo(2.7, 5)
    expect(result.socPowerW).toBeCloseTo(6.12, 5)
    expect(result.passthroughPowerW).toBe(0)
    expect(result.wirelessPowerW).toBe(0)
    expect(result.totalPowerW).toBeCloseTo(8.82, 5)
    expect(result.ambientPenalty).toBe(0)
    expect(result.effectiveTdpW).toBeCloseTo(11.5, 5)
    expect(result.thermalHeadroomW).toBeCloseTo(2.68, 5)
    expect(result.runtimeHours).toBeCloseTo(19.44 / 8.82, 5)
    expect(result.runtimeMinutes).toBe(132)
    expect(result.throttleRisk).toBe('low')
    expect(result.estimatedThrottleMinutes).toBeNull()
  })

  it('exposes the four HMD presets with their battery and TDP values', () => {
    expect(THERMAL_BATTERY_PRESETS.map((preset) => [preset.name, preset.batteryWh, preset.tdpLimitW])).toEqual([
      ['Quest 3', 19.44, 11.5],
      ['Quest 3S', 16.65, 10.5],
      ['PICO 4 Ultra', 21.9, 12.0],
      ['Apple Vision Pro', 35.9, 18.0],
    ])
  })

  it('maps the presets to matching headset IDs in the catalog', () => {
    const headsetIds = THERMAL_BATTERY_PRESETS.map((preset) => preset.headsetId)
    expect(headsetIds).toEqual(['quest-3', 'quest-3s', 'pico-4-ultra', 'vision-pro'])
    const catalogIds = HEADSETS.map((headset) => headset.id)
    for (const id of headsetIds) expect(catalogIds).toContain(id)
  })

  it('clamps numeric ranges and snaps refresh rates to allowed values', () => {
    const low = evaluateThermalBattery({
      batteryWh: -10, tdpLimitW: 1, refreshHz: 10, renderScale: 0.1,
      gpuLoadPct: 0, cpuLoadPct: 0, wirelessStreamingMbps: -20, ambientTempC: 0,
    })
    expect(low.input).toMatchObject({
      batteryWh: 5, tdpLimitW: 4, refreshHz: 72, renderScale: 0.7,
      gpuLoadPct: 10, cpuLoadPct: 10, wirelessStreamingMbps: 0, ambientTempC: 10,
    })
    const high = evaluateThermalBattery({
      batteryWh: 1000, tdpLimitW: 100, refreshHz: 500, renderScale: 9,
      gpuLoadPct: 999, cpuLoadPct: 999, wirelessStreamingMbps: 999, ambientTempC: 99,
    })
    expect(high.input).toMatchObject({
      batteryWh: 100, tdpLimitW: 30, refreshHz: 120, renderScale: 1.5,
      gpuLoadPct: 100, cpuLoadPct: 100, wirelessStreamingMbps: 500, ambientTempC: 40,
    })
    expect(evaluateThermalBattery({ refreshHz: 84 }).input.refreshHz).toBe(80)
    expect(evaluateThermalBattery({ refreshHz: 86 }).input.refreshHz).toBe(90)
    expect(evaluateThermalBattery({ refreshHz: 110 }).input.refreshHz).toBe(120)
  })

  it('falls back to defaults for non-finite inputs and non-boolean flags', () => {
    const result = evaluateThermalBattery({
      batteryWh: Number.NaN,
      tdpLimitW: Number.POSITIVE_INFINITY,
      refreshHz: Number.NEGATIVE_INFINITY,
      renderScale: Number.NaN,
      gpuLoadPct: Number.POSITIVE_INFINITY,
      cpuLoadPct: Number.NaN,
      passthroughEnabled: 'yes' as unknown as boolean,
      wirelessStreamingMbps: Number.NaN,
      ambientTempC: Number.NEGATIVE_INFINITY,
    })
    expect(result.input).toEqual({ ...THERMAL_BATTERY_DEFAULTS, passthroughEnabled: false })
    expect(Number.isFinite(result.totalPowerW)).toBe(true)
  })

  it('increases power monotonically with refresh rate, scale and CPU load', () => {
    const powers = (values: number[], key: 'refreshHz' | 'renderScale' | 'cpuLoadPct') =>
      values.map((value) => evaluateThermalBattery({ [key]: value }).totalPowerW)
    for (const series of [
      powers([72, 80, 90, 120], 'refreshHz'),
      powers([0.7, 0.9, 1.0, 1.4], 'renderScale'),
      powers([10, 40, 70, 100], 'cpuLoadPct'),
    ]) {
      expect(series).toEqual([...series].sort((a, b) => a - b))
      expect(new Set(series).size).toBe(series.length)
    }
  })

  it('adds fixed passthrough and per-bitrate wireless power', () => {
    const off = evaluateThermalBattery({})
    const passthrough = evaluateThermalBattery({ passthroughEnabled: true })
    expect(passthrough.passthroughPowerW).toBeCloseTo(1.85, 5)
    expect(passthrough.totalPowerW - off.totalPowerW).toBeCloseTo(1.85, 5)

    const wireless100 = evaluateThermalBattery({ wirelessStreamingMbps: 100 })
    const wireless400 = evaluateThermalBattery({ wirelessStreamingMbps: 400 })
    expect(wireless100.wirelessPowerW).toBeCloseTo(0.9 + 0.2 * 1.5, 5)
    expect(wireless400.wirelessPowerW).toBeCloseTo(0.9 + 0.8 * 1.5, 5)
    expect(wireless400.totalPowerW).toBeGreaterThan(wireless100.totalPowerW)
    expect(wireless100.totalPowerW).toBeGreaterThan(off.totalPowerW)
  })

  it('reduces effective TDP as ambient temperature rises above 25 C', () => {
    const cool = evaluateThermalBattery({ tdpLimitW: 20, ambientTempC: 24 })
    const warm = evaluateThermalBattery({ tdpLimitW: 20, ambientTempC: 36 })
    expect(cool.ambientPenalty).toBe(0)
    expect(warm.ambientPenalty).toBeCloseTo((36 - 25) * 0.14, 5)
    expect(warm.effectiveTdpW).toBeCloseTo(20 - 1.54, 5)
    expect(warm.effectiveTdpW).toBeLessThan(cool.effectiveTdpW)
    expect(warm.thermalHeadroomW).toBeLessThan(cool.thermalHeadroomW)
    const floor = evaluateThermalBattery({ tdpLimitW: 4, ambientTempC: 40 })
    expect(floor.effectiveTdpW).toBe(2.5)
  })

  it('classifies low, moderate and high throttle risk with estimated minutes', () => {
    const low = evaluateThermalBattery({})
    expect(low.throttleRisk).toBe('low')
    expect(low.estimatedThrottleMinutes).toBeNull()

    const moderate = evaluateThermalBattery({ gpuLoadPct: 100, ambientTempC: 34 })
    expect(moderate.thermalHeadroomW).toBeGreaterThan(-0.5)
    expect(moderate.thermalHeadroomW).toBeLessThan(1)
    expect(moderate.throttleRisk).toBe('moderate')
    expect(moderate.estimatedThrottleMinutes).toBe(18)

    const high = evaluateThermalBattery({
      batteryWh: 35.9, tdpLimitW: 4, refreshHz: 120, renderScale: 1.5,
      gpuLoadPct: 100, cpuLoadPct: 100, passthroughEnabled: true,
      wirelessStreamingMbps: 500, ambientTempC: 40,
    })
    expect(high.thermalHeadroomW).toBeLessThan(-0.5)
    expect(high.throttleRisk).toBe('high')
    expect(high.estimatedThrottleMinutes).toBe(3)
  })

  it('classifies -0.5 W of headroom as moderate despite floating-point rounding', () => {
    const result = evaluateThermalBattery({ gpuLoadPct: 16, cpuLoadPct: 68, tdpLimitW: 5.8 })
    expect(result.thermalHeadroomW).toBeCloseTo(-0.5, 9)
    expect(result.throttleRisk).toBe('moderate')
  })

  it('computes an eco profile at 72 Hz with reduced scale and GPU load', () => {
    const result = evaluateThermalBattery({ renderScale: 1.4, gpuLoadPct: 80 })
    expect(result.optimized.refreshHz).toBe(72)
    expect(result.optimized.renderScale).toBe(0.9)
    expect(result.optimized.gpuLoadPct).toBe(65)
    expect(result.optimized.powerSavedW).toBeGreaterThan(0)
    expect(result.optimized.runtimeGainMinutes).toBeGreaterThan(0)
    expect(result.optimized.totalPowerW).toBeLessThan(result.totalPowerW)
    expect(result.optimized.runtimeMinutes).toBe(
      Math.round((result.input.batteryWh / result.optimized.totalPowerW) * 60),
    )

    const floor = evaluateThermalBattery({ renderScale: 0.7, gpuLoadPct: 10 })
    expect(floor.optimized.renderScale).toBe(0.7)
    expect(floor.optimized.gpuLoadPct).toBe(10)
    expect(floor.optimized.powerSavedW).toBeGreaterThan(0)
  })

  it('recommends the GPU load reduction when refresh rate and render scale are already optimized', () => {
    const result = evaluateThermalBattery({ refreshHz: 72, renderScale: 0.9, tdpLimitW: 4 })
    const recommendations = result.recommendations.join('\n')
    expect(recommendations).not.toContain('72 Hz')
    expect(recommendations).not.toContain('レンダースケール')
    expect(recommendations).toContain('GPU 負荷 75% → 60%')
  })

  it('reports insufficient headroom when the eco profile has no changes to recommend', () => {
    const result = evaluateThermalBattery({ refreshHz: 72, renderScale: 0.9, gpuLoadPct: 10, tdpLimitW: 4 })
    expect(result.recommendations).toEqual([
      `熱余力が ${result.thermalHeadroomW.toFixed(2)} W と不足しています。`,
    ])
  })

  it('returns one to three concise Japanese recommendations', () => {
    const low = evaluateThermalBattery({})
    expect(low.recommendations).toHaveLength(1)
    expect(low.recommendations[0]).toContain('推定駆動時間')

    const crowded = evaluateThermalBattery({
      gpuLoadPct: 100, ambientTempC: 38, passthroughEnabled: true, wirelessStreamingMbps: 300,
    })
    expect(crowded.recommendations.length).toBeGreaterThanOrEqual(1)
    expect(crowded.recommendations.length).toBeLessThanOrEqual(3)
    expect(crowded.recommendations.join('\n')).toContain('熱余力')
  })
})

describe('buildThermalBatteryMarkdown', () => {
  it('renders the breakdown, result, eco comparison and escaped label without em-dashes', () => {
    const result = evaluateThermalBattery({})
    const label = '*Quest*\u2014<b>3</b> | `code`'
    const markdown = buildThermalBatteryMarkdown(result.input, result, label)
    expect(markdown).toContain('# バッテリー・熱設計')
    expect(markdown).toContain('## 消費電力の内訳')
    expect(markdown).toContain('| 合計 | 8.82 |')
    expect(markdown).toContain('推定駆動時間: 2.20 時間（132 分）')
    expect(markdown).toContain('## エコプロファイル比較')
    expect(markdown).toContain('## 推奨アクション')
    expect(markdown).toContain('\\*Quest\\*\\-&lt;b&gt;3&lt;/b&gt; \\| \\`code\\`')
    expect(markdown).not.toContain('<b>')
    expect(markdown).not.toMatch(noEmDash)
    expect(markdown).not.toMatch(/NaN|Infinity|undefined/)
  })
})

describe('ThermalBatteryPanel', () => {
  it('renders presets, KPI cards, breakdown, eco delta and actions on the server', () => {
    const html = renderToStaticMarkup(createElement(ThermalBatteryPanel))
    for (const text of [
      ...THERMAL_BATTERY_PRESETS.map((preset) => preset.name),
      '推定駆動時間', '>総消費電力</dt>', '>熱余力</dt>', 'スロットリングリスク',
      '消費電力の内訳', 'Before → After エコプロファイル',
      'Markdown をコピー', 'ベンチマーク保存', '132 分', '8.82 W',
    ]) expect(html).toContain(text)
    expect(html).toContain('aria-label="バッテリー・熱設計の入力"')
    expect(html).not.toMatch(noEmDash)
    expect(html).not.toMatch(/#[\da-f]{3,8}\b/i)
  })
})
