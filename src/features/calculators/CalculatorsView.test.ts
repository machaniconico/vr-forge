import { describe, expect, it } from 'vitest'
import { CUSTOM_HEADSET, type HeadsetProfile } from '@/core/headsets'
import { CALCULATOR_PANELS } from '@/data/catalog'
import { useAppStore } from '@/store/useAppStore'
import { calculatorFields, customHeadsetUpdate, resolveInputs } from './CalculatorsView'

it.each(CALCULATOR_PANELS.map(({ id }, index) => ({ id, index })))(
  'uses unique input keys in the $id tab',
  ({ index }) => {
    for (const mode of ['Euler', 'Quaternion']) {
      const keys = calculatorFields(index, { mode }).map(([key]) => key)
      expect(keys).toEqual([...new Set(keys)])
    }
  },
)

describe('custom headset from the optics panel', () => {
  const custom: HeadsetProfile = {
    ...CUSTOM_HEADSET,
    width: 2064,
    height: 2208,
    fovHorizontal: 104,
    fovVertical: 96,
    refreshRates: [72, 90],
  }
  const defaults = () => {
    const values: Record<string, number> = {}
    for (const [k, , d] of calculatorFields(0, {})) if (typeof d === 'number') values[k] = d
    return values as { width: number; height: number; fovHorizontal: number; fovVertical: number; hz: number }
  }

  it('does not overwrite refreshRates [72, 90] when the panel is only opened', () => {
    useAppStore.setState({ selectedHeadsetId: 'custom', customHeadset: custom })
    try {
      const values = defaults()
      expect(values).toMatchObject({ width: 2064, height: 2208, fovHorizontal: 104, fovVertical: 96, hz: 90 })
      expect(customHeadsetUpdate(custom, values)).toBeNull()
    } finally {
      useAppStore.setState(useAppStore.getInitialState(), true)
    }
  })

  it('does not turn a boolean preset width into 1px', () => {
    useAppStore.setState({ selectedHeadsetId: 'custom', customHeadset: custom })
    try {
      const preset = { panel: 'optics', width: true }
      // 別の欄を編集すると機材へ反映される。そのとき width は保存値のままであること
      const raw = { ...preset, height: '2300' }
      const { values, errors } = resolveInputs(calculatorFields(0, raw), raw)
      expect(errors).toEqual({})
      expect(values.width).toBe(2064)
      expect(customHeadsetUpdate(custom, values as ReturnType<typeof defaults>)?.profile).toMatchObject({ width: 2064, height: 2300 })
    } finally {
      useAppStore.setState(useAppStore.getInitialState(), true)
    }
  })

  it.each([true, false])('ignores a boolean %s in a number field', (value) => {
    const { values, errors } = resolveInputs(calculatorFields(0, {}), { width: value, queuedFrames: value })
    expect(errors).toEqual({})
    expect(values).toMatchObject({ width: defaults().width, queuedFrames: 0 })
  })

  it('falls back when boolean and choice fields receive another type', () => {
    const { values } = resolveInputs(calculatorFields(1, {}), { msaa: 'false', asw: 1, ffr: true, target: 2 })
    expect(values).toMatchObject({ msaa: false, asw: false, ffr: 'off', target: resolveInputs(calculatorFields(1, {}), {}).values.target })
  })

  it('keeps preset values of the expected type', () => {
    const optics = resolveInputs(calculatorFields(0, {}), { width: '1832', height: 1920 })
    expect(optics.values).toMatchObject({ width: 1832, height: 1920 })
    const budget = resolveInputs(calculatorFields(1, {}), { msaa: true, ffr: 'high' })
    expect(budget.values).toMatchObject({ msaa: true, ffr: 'high' })
  })

  it('keeps every saved refresh rate when other fields change', () => {
    expect(customHeadsetUpdate(custom, { ...custom, width: 2400, hz: 90 })?.profile.refreshRates).toEqual([72, 90])
    expect(customHeadsetUpdate(custom, { ...custom, hz: 72 })).toBeNull()
  })

  it('adds a new Hz once and replaces it instead of piling up typed values', () => {
    const first = customHeadsetUpdate(custom, { ...custom, hz: 12 })!
    expect(first).toMatchObject({ added: 12, profile: { refreshRates: [12, 72, 90] } })
    const next = customHeadsetUpdate(first.profile, { ...custom, hz: 120 }, first.added)!
    expect(next).toMatchObject({ added: 120, profile: { refreshRates: [72, 90, 120] } })
    const back = customHeadsetUpdate(next.profile, { ...custom, hz: 90 }, next.added)!
    expect(back).toMatchObject({ added: undefined, profile: { refreshRates: [72, 90] } })
  })
})

it('uses the work panel settings for the fifth calculator', () => {
  expect(CALCULATOR_PANELS).toHaveLength(5)
  const index = CALCULATOR_PANELS.findIndex(panel => panel.id === 'spatial-ui')
  expect(resolveInputs(calculatorFields(index, {}), {})).toEqual({
    values: { distanceM: 1.5, canvasWidthM: 1, canvasWidthPx: 1920, fontSizePx: 32 },
    errors: {},
  })
})
