import { describe, expect, it, vi } from 'vitest'
import { perform } from '../../components/ui/CommandPalette'
import { useAppStore } from '../../store/useAppStore'
import { linear } from '../../features/lab/VrColorLabPanel'
import { buildCommands, COMMAND_GROUPS, filterCommands } from '../commands'
import {
  applyToneMapChannel, createDisplayTransform, evaluateVrColor, sampleToneCurve, VR_COLOR_PRESETS,
  type VrColorInput,
} from '../vrColorEval'

const base: VrColorInput = VR_COLOR_PRESETS[0].input

describe('VR color evaluation', () => {
  it('keeps near-black image pixels dark with zero lift', () => {
    const transform = createDisplayTransform({ ...base, displayTech: 'micro-oled', toneMapper: 'none',
      exposureEv: 0, blackLift8bit: 0, gamma: 2.2 })
    expect(255 * transform(linear[1])).toBeLessThan(2)
  })

  it('provides three distinct, in-range presets', () => {
    expect(VR_COLOR_PRESETS).toHaveLength(3)
    expect(new Set(VR_COLOR_PRESETS.map(p => p.id)).size).toBe(3)
    for (const { input } of VR_COLOR_PRESETS) {
      expect(input.exposureEv).toBeGreaterThanOrEqual(-3)
      expect(input.exposureEv).toBeLessThanOrEqual(3)
      expect(input.blackLift8bit).toBeGreaterThanOrEqual(0)
      expect(input.blackLift8bit).toBeLessThanOrEqual(16)
      expect(input.gamma).toBeGreaterThanOrEqual(1.8)
      expect(input.gamma).toBeLessThanOrEqual(2.6)
      expect(input.sceneDynamicRangeEv).toBeGreaterThanOrEqual(6)
      expect(input.sceneDynamicRangeEv).toBeLessThanOrEqual(16)
      expect(evaluateVrColor(input).status).not.toBe('risk')
    }
  })

  it.each([[0, 'high', 'risk'], [1, 'medium', 'caution'], [3, 'medium', 'caution'],
    [4, 'low', 'optimal'], [5, 'low', 'optimal']] as const)('classifies OLED lift %i', (blackLift8bit, blackSmearRisk, status) => {
    const result = evaluateVrColor({ ...base, displayTech: 'micro-oled', blackLift8bit })
    expect(result).toMatchObject({ blackSmearRisk, status, recommendedBlackLift8bit: 4,
      contrastRatio: 360000, blackLevelNits: 0.0005 })
    expect(result.advice.join('')).toContain('Mura')
  })

  it('reports native contrast and flags local dimming separately from smear', () => {
    expect(evaluateVrColor(base)).toMatchObject({ blackSmearRisk: 'low', contrastRatio: 100 / 0.12 })
    const mini = evaluateVrColor({ ...base, displayTech: 'mini-led' })
    expect(mini).toMatchObject({ blackSmearRisk: 'low', contrastRatio: 5000 })
    expect(mini.advice.join('')).toContain('ハロー')
    expect(createDisplayTransform(base)(0)).toBeGreaterThan(createDisplayTransform({ ...base, displayTech: 'micro-oled' })(0))
  })

  it('flags clipping with no compression or high DR and exposure', () => {
    expect(evaluateVrColor({ ...base, toneMapper: 'none', sceneDynamicRangeEv: 16 }).highlightClippingRisk).toBe('high')
    expect(evaluateVrColor({ ...base, exposureEv: 2, sceneDynamicRangeEv: 14 }).highlightClippingRisk).toBe('high')
    expect(applyToneMapChannel(2, 'none')).toBe(1)
    expect(applyToneMapChannel(2, 'reinhard')).toBeCloseTo(2 / 3)
  })

  it('maps AgX middle gray to linear output', () => {
    const gray = applyToneMapChannel(0.18, 'agx')
    expect(gray).toBeGreaterThan(0.1)
    expect(gray).toBeLessThan(0.3)
  })

  it.each(['aces-filmic', 'agx'] as const)('%s rolls off highlights monotonically', mapper => {
    const samples = [NaN, -Infinity, -1, 0, ...Array.from({ length: 501 }, (_, i) => 2 ** (i / 20 - 16)), Number.MAX_VALUE, Infinity]
    const values = samples.map(x => applyToneMapChannel(x, mapper))
    expect(values[0]).toBe(0)
    expect(values.at(-1)).toBe(1)
    expect(values).toEqual([...values].sort((a, b) => a - b))
    expect(applyToneMapChannel(2, mapper)).toBeGreaterThan(applyToneMapChannel(1, mapper))
    expect(applyToneMapChannel(2, mapper)).toBeLessThan(1)
  })

  it('bounds invalid values and sample counts', () => {
    const invalid = { ...base, gamma: NaN, exposureEv: Infinity, blackLift8bit: 999, sceneDynamicRangeEv: -Infinity }
    const bounded = { ...base, gamma: 2.2, exposureEv: 3, blackLift8bit: 16, sceneDynamicRangeEv: 6 }
    expect(sampleToneCurve(invalid, NaN)).toEqual(sampleToneCurve(bounded))
    expect(evaluateVrColor(invalid)).toEqual(evaluateVrColor(bounded))
    expect(sampleToneCurve(base, Infinity)).toHaveLength(1025)
    expect(sampleToneCurve(base, -1)).toHaveLength(3)
  })

  it('samples both ends of the EV range with the preview transform', () => {
    for (const { input } of VR_COLOR_PRESETS) {
      const curve = sampleToneCurve(input, 32)
      const transform = createDisplayTransform(input)
      expect(curve[0]).toEqual({ x: 0, y: transform(0.18 * 2 ** (-input.sceneDynamicRangeEv / 2)) })
      expect(curve[32]).toEqual({ x: 1, y: transform(0.18 * 2 ** (input.sceneDynamicRangeEv / 2)) })
      curve.forEach(({ x, y }, i) => {
        expect(x).toBe(i / 32)
        expect(y).toBeGreaterThanOrEqual(curve[i - 1]?.y ?? 0)
        expect(y).toBeLessThanOrEqual(1)
      })
    }
  })
})

describe('VR color lab navigation', () => {
  it('indexes the panel as an action without adding a scene', () => {
    const commands = buildCommands({ native: false, oscListening: false })
    expect(filterCommands(commands, 'lab:vr-color-lab')[0]).toMatchObject({
      id: 'lab:vr-color-lab', group: COMMAND_GROUPS.action,
      run: { type: 'link', link: { targetTab: 'lab', presetParams: { panel: 'vr-color-lab' } } },
    })
    expect(commands.filter(command => command.group === COMMAND_GROUPS.scene)).toHaveLength(6)
  })

  it('keeps the panel black floor independent of output gamma', () => {
    expect(createDisplayTransform({ ...base, blackLift8bit: 0, gamma: 1.8 })(0))
      .toBeCloseTo(createDisplayTransform({ ...base, blackLift8bit: 0, gamma: 2.6 })(0), 5)
  })

  it('opens a 3D scene for capture from the color panel', () => {
    const previous = useAppStore.getState()
    const openDeepLink = vi.fn()
    const dispatchEvent = vi.fn()
    vi.stubGlobal('window', { dispatchEvent })
    try {
      useAppStore.setState({ activeTab: 'lab', recent: { labScene: 'vr-color-lab' }, openDeepLink })
      perform('capture')
      expect(dispatchEvent).not.toHaveBeenCalled()
      expect(openDeepLink).toHaveBeenCalledWith({ targetTab: 'lab', presetParams: { action: 'capture' } })
    } finally {
      useAppStore.setState(previous, true)
      vi.unstubAllGlobals()
    }
  })
})
