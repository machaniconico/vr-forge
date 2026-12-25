import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { BottleneckWizardPanel } from '../../features/calculators/BottleneckWizardPanel'
import {
  BOTTLENECK_PRESETS, diagnoseBottleneck, formatBottleneckMarkdown, frameBudgetStatus,
  normalizeBottleneckInput, type BottleneckInput,
} from '../bottleneckAdvisor'
import { buildCommands } from '../commands'
import { REFRESH_RATES } from '../optics'

const [gpu, cpu, memory, wireless] = BOTTLENECK_PRESETS
const healthy: BottleneckInput = {
  ...gpu, cpuFrameMs: 4, gpuFrameMs: 5, drawCalls: 50, thermalState: 'nominal',
  motionToPhotonMs: 15, reprojectionPct: 0, memoryBandwidthPct: 30,
}
const hot = { ...healthy, thermalState: 'critical' } as const
const lag = { ...healthy, reprojectionPct: 25 }

describe('bottleneck diagnosis', () => {
  it.each([
    [gpu, 'gpu-fill'], [cpu, 'cpu-draw'], [memory, 'vram-bandwidth'],
    [wireless, 'latency-reprojection'], [hot, 'thermal'],
  ] as const)('ranks the leading constraint for %s as %s', (input, primaryBound) => {
    const report = diagnoseBottleneck(Object.freeze({ ...input }))
    expect(report).toEqual(diagnoseBottleneck(input))
    expect(report.primaryBound).toBe(primaryBound)
    expect(report.status).toBe('critical')
    expect(report.causes[0]).toMatchObject({ category: primaryBound, severity: report.status })
    expect(report.causes).toHaveLength(3)
    expect(new Set(report.causes.map(c => c.category)).size).toBe(3)
    let previous = 100
    for (const cause of report.causes) {
      expect(cause.score).toBeGreaterThanOrEqual(0)
      expect(cause.score).toBeLessThanOrEqual(previous)
      expect(cause.evidence).toBeTruthy()
      expect(cause.impact).toBeTruthy()
      previous = cause.score
    }
    expect(report.actions[0].estimatedSavings).toMatch(/ms|MiB|フレーム/)
  })

  it.each(REFRESH_RATES)('uses overlapping frame times at %i Hz', targetHz => {
    const report = diagnoseBottleneck({ ...healthy, targetHz })
    expect(report.budgetMs).toBeCloseTo(1000 / targetHz)
    expect(report.headroomMs).toBeCloseTo(1000 / targetHz - 5)
    expect(report.status).toBe('healthy')
    expect(report.primaryBound).toBeNull()
    expect(diagnoseBottleneck({ ...healthy, targetHz, cpuFrameMs: report.budgetMs })).toMatchObject({
      status: 'critical', headroomMs: 0, primaryBound: 'cpu-draw',
    })
  })

  it.each([
    [90, 9.0, 11.11, 'warning'],
    [80, 12.5, 12.5, 'critical'],
  ] as const)('matches the frame budget status and diagnosis at %i Hz with GPU at %f ms', (targetHz, gpuFrameMs, budgetMs, status) => {
    const report = diagnoseBottleneck({ ...healthy, targetHz, gpuFrameMs })
    expect(report.budgetMs).toBeCloseTo(budgetMs)
    expect(frameBudgetStatus(gpuFrameMs, report.budgetMs)).toBe(status)
    expect(report).toMatchObject({ status, primaryBound: 'gpu-fill' })
  })

  it('keeps the slower stage first when both frame scores saturate', () => {
    const report = diagnoseBottleneck({ ...healthy, cpuFrameMs: 25, gpuFrameMs: 18 })
    expect(report.primaryBound).toBe('cpu-draw')
    expect(report.causes.slice(0, 2).map(c => c.score)).toEqual([100, 100])
  })

  it('uses the warning threshold and keeps network RTT specific to wireless PCVR', () => {
    expect(diagnoseBottleneck({ ...healthy, memoryBandwidthPct: 80 })).toMatchObject({
      status: 'warning', primaryBound: 'vram-bandwidth',
    })
    const input = { ...healthy, networkRttMs: 50 }
    expect(diagnoseBottleneck(input)).toEqual(diagnoseBottleneck(healthy))
    expect(diagnoseBottleneck({ ...input, platform: 'pcvr-wireless' }).primaryBound).toBe('latency-reprojection')
    expect(diagnoseBottleneck(wireless).headroomMs).toBeGreaterThan(0)
  })

  it.each([Infinity, -Infinity, NaN, -1])('flags invalid GPU time %s without inventing headroom', gpuFrameMs => {
    const input = { ...healthy, gpuFrameMs }
    const report = diagnoseBottleneck(input)
    expect(report).toMatchObject({ status: 'warning', primaryBound: null, headroomMs: null })
    expect(report.warnings).toContainEqual(expect.stringMatching(/GPU.*未計測/))
    expect(formatBottleneckMarkdown(input, report)).toContain('GPU 未計測')
  })

  it('skips a zero VRAM budget while retaining independent bandwidth pressure', () => {
    const input = { ...gpu, vramBudgetMiB: 0 }
    const report = diagnoseBottleneck(input)
    expect(report.primaryBound).toBe('gpu-fill')
    expect(report.warnings).toContainEqual(expect.stringMatching(/VRAM 予算/))
    expect(report.causes.find(c => c.category === 'vram-bandwidth')?.score).toBe(42)
    expect(formatBottleneckMarkdown(input, report)).not.toContain('240000')
    expect(diagnoseBottleneck({ ...input, memoryBandwidthPct: 98 }).causes)
      .toContainEqual(expect.objectContaining({ category: 'vram-bandwidth', severity: 'critical' }))
  })

  it('recommends RTT changes only when network pressure leads', () => {
    const report = diagnoseBottleneck({ ...wireless, networkRttMs: 10, reprojectionPct: 45 })
    expect(report.actions[0].title).toContain('再投影')
    expect(report.actions[0].deepLink?.presetParams.panel).toBe('comfort')
    expect(diagnoseBottleneck(wireless).actions[0].deepLink?.presetParams.panel).toBe('comfort')
    expect(diagnoseBottleneck({ ...wireless, reprojectionPct: 0 }).actions[0].deepLink?.presetParams.panel).toBe('netcode-budget')
  })

  it('estimates display latency savings when display pressure leads', () => {
    const report = diagnoseBottleneck({ ...gpu, motionToPhotonMs: 100, reprojectionPct: 2 })
    const comfortAction = report.actions.find(action => action.deepLink?.presetParams.panel === 'comfort')
    expect(comfortAction?.estimatedSavings).toContain('10.00 ms')
  })

  it('orders interventions by pressure and avoids recommending active foveation', () => {
    const report = diagnoseBottleneck({ ...gpu, foveationActive: true, memoryBandwidthPct: 90, thermalState: 'serious' })
    expect(report.actions.map(a => a.title)).toEqual([
      expect.stringContaining('MSAA'), expect.stringContaining('クロック'),
      expect.stringContaining('テクスチャ'), expect.stringContaining('XR CI'),
    ])
  })

  it('resolves the wizard and all advice destinations to registered command payloads', () => {
    const links = buildCommands({ native: false, oscListening: false })
      .flatMap(c => c.run.type === 'link' ? [c.run.link] : [])
    expect(links).toContainEqual({ targetTab: 'calculators', presetParams: { panel: 'bottleneck-wizard' } })
    const panels = new Set()
    for (const input of [...BOTTLENECK_PRESETS, { ...wireless, reprojectionPct: 0 }, hot, lag, healthy, { ...gpu, foveationActive: true }]) {
      for (const action of diagnoseBottleneck(input).actions) {
        expect(links).toContainEqual(action.deepLink)
        panels.add(action.deepLink?.presetParams.panel)
      }
    }
    expect(panels).toEqual(new Set(['frame-budget', 'foveated-rendering', 'comfort', 'netcode-budget', 'texture-budget', 'xr-ci']))
  })

  it.each([NaN, Infinity, -Infinity, -1, 0, Number.MAX_VALUE])('bounds malformed measurements (%s)', value => {
    const raw = {
      targetHz: value, cpuFrameMs: value, gpuFrameMs: value, drawCalls: value, vramBudgetMiB: value,
      vramUsedMiB: value, memoryBandwidthPct: value, motionToPhotonMs: value, reprojectionPct: value,
      networkRttMs: value, platform: 'constructor', thermalState: 'unknown', msaa: 3, foveationActive: 'false', multiPass: 1,
    } as unknown as BottleneckInput
    const input = normalizeBottleneckInput(raw)
    expect(input).toMatchObject({ targetHz: 90, platform: 'standalone-mobile', thermalState: 'nominal',
      msaa: 1, multiPass: false, foveationActive: false })
    if (Number.isFinite(value) && value > 0) expect(input.vramBudgetMiB).toBeGreaterThan(0)
    else expect(input.vramBudgetMiB).toBeNull()
    expect(input.reprojectionPct).toBe(Number.isFinite(value) && value >= 0 ? Math.min(value, 100) : null)
    expect(input.memoryBandwidthPct).toBe(input.reprojectionPct)
    expect(normalizeBottleneckInput(input)).toEqual(input)
    const report = diagnoseBottleneck(raw)
    expect(report).toEqual(diagnoseBottleneck(input))
    for (const n of [...Object.values(input), report.budgetMs, report.headroomMs, ...report.causes.map(c => c.score)]) {
      if (typeof n === 'number') expect(Number.isFinite(n)).toBe(true)
    }
    expect(formatBottleneckMarkdown(raw, report)).not.toMatch(/NaN|Infinity|undefined|constructor/)
  })

  it('exports Japanese measurements, ranked evidence and interventions', () => {
    const report = diagnoseBottleneck(wireless)
    const md = formatBottleneckMarkdown(wireless, report)
    for (const fragment of ['# VR 性能ボトルネック診断', '## 計測条件', '無線 PCVR', 'RTT 32 ms', '11.11 ms',
      '## 原因候補', '## 優先対策', ...report.causes.map(c => c.evidence), ...report.actions.map(a => a.estimatedSavings)]) {
      expect(md).toContain(fragment)
    }
  })

  it('renders the preset, accessible chart, actions and report without a DOM', () => {
    const html = renderToStaticMarkup(createElement(BottleneckWizardPanel))
    for (const text of [gpu.name, 'role="status"', 'role="img"', 'GPU 15.60 ms', '予算 11.11 ms',
      '原因候補', 'ツールを開く', 'Markdown レポート', 'コピー', '保存']) expect(html).toContain(text)
    expect(html.match(/<article/g)).toHaveLength(3)
  })
})
