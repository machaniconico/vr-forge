import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { HmdPortingPanel } from '../../features/calculators/HmdPortingPanel'
import { buildCommands } from '../commands'
import { HEADSETS, getHeadset } from '../headsets'
import { buildPortingPlan, compareHeadsets, COMPARISON_PRESETS, formatPortingMarkdown } from '../hmdPorting'
import { headsetPpd } from '../optics'

describe('HMD comparison', () => {
  it('keeps input order and computes binocular throughput at a common rate', () => {
    const rows = compareHeadsets(['valve-index', 'custom', 'quest-3', 'valve-index'])
    expect(rows.map(h => h.id)).toEqual(['valve-index', 'quest-3'])
    expect(rows[0]).toMatchObject({
      hz: 90, frameBudgetMs: 1000 / 90, mpixPerSecond: 1440 * 1600 * 2 * 90 / 1e6,
      ppd: headsetPpd(getHeadset('valve-index')), gpuArchitecture: 'Immediate-Mode',
      memoryBudgetGb: 6, recommendedDrawCalls: 1000, runtime: 'SteamVR OpenXR',
    })
  })

  it('defaults to four flagships if no comparable device remains', () => {
    expect(COMPARISON_PRESETS).toHaveLength(3)
    expect(compareHeadsets([])).toHaveLength(4)
    expect(compareHeadsets(['custom'])).toEqual(compareHeadsets([]))
    for (const preset of COMPARISON_PRESETS)
      expect(compareHeadsets(preset.ids).map(h => h.id)).toEqual(preset.ids)
  })
})

describe('porting plan', () => {
  it('prioritizes tighter mobile budgets when moving from PCVR', () => {
    const { deltas, difficulty, checklist } = buildPortingPlan('valve-index', 'quest-3')
    expect(difficulty).toBe('high')
    expect(deltas).toMatchObject({
      pixelRatio: 2064 * 2208 / (1440 * 1600), drawCallRatio: 0.18, memoryDeltaGb: -2.5,
      ppdDelta: headsetPpd(getHeadset('quest-3')) - headsetPpd(getHeadset('valve-index')),
      gpuArchChange: true, runtimeChange: true, eyeTrackingChange: false, panelChange: false,
      missingExtensions: getHeadset('valve-index').openXrExtensions,
      gainedExtensions: getHeadset('quest-3').openXrExtensions,
    })
    expect(checklist).toContainEqual(expect.objectContaining({
      priority: 1, deepLink: { targetTab: 'lab', presetParams: { panel: 'texture-budget' } },
    }))
  })

  it('identifies runtime, tracking and panel changes on visionOS', () => {
    const plan = buildPortingPlan('quest-3', 'vision-pro')
    expect(plan.difficulty).toBe('high')
    expect(plan.deltas).toMatchObject({
      gpuArchChange: false, runtimeChange: true, eyeTrackingChange: true, panelChange: true,
      missingExtensions: getHeadset('quest-3').openXrExtensions, gainedExtensions: [],
    })
    expect(plan.checklist.map(item => item.deepLink.presetParams?.panel))
      .toEqual(expect.arrayContaining(['foveated-rendering', 'vr-color-lab', 'hand-tracking', 'mr-playspace']))
  })

  it('has no work for identical devices', () => {
    expect(buildPortingPlan('quest-3', 'quest-3')).toMatchObject({
      difficulty: 'low', checklist: [], deltas: {
        pixelRatio: 1, ppdDelta: 0, drawCallRatio: 1, memoryDeltaGb: 0, missingExtensions: [], gainedExtensions: [],
      },
    })
  })

  it('keeps unknown host budgets out of arithmetic in both directions', () => {
    for (const plan of [buildPortingPlan('xreal-air-2-ultra', 'quest-3'), buildPortingPlan('quest-3', 'xreal-air-2-ultra')]) {
      expect(plan.deltas).toMatchObject({ memoryDeltaGb: null, drawCallRatio: null })
      const markdown = formatPortingMarkdown(plan, [plan.source, plan.target])
      expect(markdown).toContain('未設定')
      expect(markdown).not.toMatch(/NaN|Infinity|null|undefined/)
    }
  })

  it('orders actions and routes every device pair to registered commands', () => {
    const commands = buildCommands({ native: false, oscListening: false })
    const links = commands.flatMap(c => c.run.type === 'link' ? [c.run.link] : [])
    expect(commands.find(c => c.id === 'calculator:hmd-porting')?.run).toEqual({
      type: 'link', link: { targetTab: 'calculators', presetParams: { panel: 'hmd-porting' } },
    })
    const devices = compareHeadsets(HEADSETS.map(h => h.id))
    const used = new Set<string>()
    for (const a of devices) for (const b of devices) {
      const { checklist } = buildPortingPlan(a.id, b.id)
      const priorities = checklist.map(item => item.priority)
      expect(priorities).toEqual([...priorities].sort())
      for (const item of checklist) used.add(JSON.stringify(item.deepLink))
    }
    for (const link of used) expect(links).toContainEqual(JSON.parse(link))
  })

  it('exports a Japanese table and ordered Markdown tasks', () => {
    const plan = buildPortingPlan('valve-index', 'quest-3')
    const report = formatPortingMarkdown(plan, [plan.source, plan.target])
    expect(report).toContain('| 項目 | Valve Index | Quest 3 |')
    expect(report).toContain('## 移植チェックリスト')
    expect(report.match(/^- \[ \] P/gm)).toHaveLength(plan.checklist.length)
  })

  it('renders the matrix, planner and export controls on the server', () => {
    const html = renderToStaticMarkup(createElement(HmdPortingPanel))
    for (const text of ['<table', 'overflow-x-auto', '移植元', '移植先', '入れ替え', 'ツールを開く', 'コピー', '保存'])
      expect(html).toContain(text)
  })
})
