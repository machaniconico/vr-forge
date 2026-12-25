import { describe, expect, it } from 'vitest'
import {
  evaluateFoveation, FOVEATION_PRESETS, generateFoveationCode, normalizeFoveationInput,
  type FoveationInput,
} from '../foveatedRendering'

const [fixed, tracked] = FOVEATION_PRESETS

describe('foveation model', () => {
  it('ships three valid presets with distinct ids', () => {
    expect(FOVEATION_PRESETS).toHaveLength(3)
    expect(new Set(FOVEATION_PRESETS.map(p => p.id)).size).toBe(3)
    for (const { id, name, ...input } of FOVEATION_PRESETS) {
      expect(id && name).toBeTruthy()
      expect(normalizeFoveationInput(input)).toEqual(input)
      const result = evaluateFoveation(input)
      expect(result.pixelShaderReductionPct).toBeGreaterThan(0)
      expect(result.estimatedGpuMs).toBeGreaterThan(0)
      expect(result.advice.length).toBeGreaterThan(0)
    }
  })

  it('weights annuli once and accounts for all GPU time', () => {
    const result = evaluateFoveation({ ...fixed, fovDeg: 100, innerRadiusDeg: 20, middleRadiusDeg: 40,
      outerRate: '4x2', baseGpuMs: 10, targetHz: 120 })
    expect(result.effectivePixelRatio).toBeCloseTo(0.16 + 0.48 / 4 + 0.36 / 8)
    expect(result.pixelShaderReductionPct).toBeCloseTo(67.5)
    expect(result.estimatedGpuMs).toBeCloseTo(3.25)
    expect(result.savedGpuMs).toBeCloseTo(6.75)
    expect(result.frameBudgetMs).toBeCloseTo(1000 / 120)
    expect(result.effectiveRefreshHeadroomMs).toBeCloseTo(1000 / 120 - 3.25)
  })

  it('saves more shading at 4×4 than 2×2', () => {
    expect(evaluateFoveation({ ...fixed, outerRate: '4x4' }).pixelShaderReductionPct)
      .toBeGreaterThan(evaluateFoveation({ ...fixed, outerRate: '2x2' }).pixelShaderReductionPct)
  })

  it('uses total latency only for ETFR and keeps gaze offsets preview-only', () => {
    const input = { ...tracked, innerRadiusDeg: 8, eyeToPhotonMs: 50 }
    const result = evaluateFoveation(input)
    expect(result).toMatchObject({ saccadeLagRisk: 'high', lagDeg: 15, status: 'risk' })
    expect(evaluateFoveation({ ...input, gazeOffsetXDeg: -25, gazeOffsetYDeg: 25 })).toEqual(result)
    expect(evaluateFoveation({ ...input, mode: 'ffr' })).toMatchObject({
      saccadeLagRisk: 'low', lagDeg: 0, estimatedGpuMs: result.estimatedGpuMs,
    })
    expect(evaluateFoveation({ ...tracked, eyeToPhotonMs: 20 })).toMatchObject({ saccadeLagRisk: 'medium', status: 'caution' })
    expect(evaluateFoveation(tracked).status).toBe('optimal')
  })

  it('flags a missed frame even in fixed mode', () => {
    const result = evaluateFoveation({ ...fixed, innerRadiusDeg: 45, baseGpuMs: 25, targetHz: 120 })
    expect(result.effectiveRefreshHeadroomMs).toBeLessThan(0)
    expect(result.status).toBe('risk')
  })

  it('preserves the minimum gap at narrow FOVs and bounds invalid values', () => {
    const raw = { ...tracked, fovDeg: NaN, innerRadiusDeg: Infinity, middleRadiusDeg: -1,
      baseGpuMs: -Infinity, targetHz: NaN, eyeTrackerHz: Infinity, eyeToPhotonMs: 100,
      gazeOffsetXDeg: -40, gazeOffsetYDeg: 40 } as FoveationInput
    expect(normalizeFoveationInput(raw)).toMatchObject({
      fovDeg: 70, innerRadiusDeg: 30, middleRadiusDeg: 35, baseGpuMs: 2, eyeToPhotonMs: 50,
      gazeOffsetXDeg: -25, gazeOffsetYDeg: 25, targetHz: 90, eyeTrackerHz: 120,
    })
    for (const value of Object.values(evaluateFoveation(raw))) {
      if (typeof value === 'number') expect(Number.isFinite(value)).toBe(true)
    }
  })
})

it.each([
  ['unity', '.cs', 'OVRManager.fixedFoveatedRenderingLevel', 'eyeTrackedFoveatedRenderingEnabled = true'],
  ['unreal', '.ini', 'xr.OpenXRFoveationLevel', 'r.VRS.Enable=1'],
  ['godot', '.gd', 'OpenXRInterface', 'foveation_level', 'foveation_dynamic'],
  ['openxr', '.cpp', 'XR_FB_foveation', 'XrFoveationLevelProfileCreateInfoFB', 'XR_META_foveation_eye_tracked'],
] as const)('generates %s settings', (engine, extension, ...keywords) => {
  const file = generateFoveationCode(engine, tracked)
  expect(file.filename.endsWith(extension)).toBe(true)
  expect(file.language).toBeTruthy()
  for (const keyword of keywords) expect(file.content).toContain(keyword)
  expect(generateFoveationCode(engine, fixed).content).not.toContain('ETFR')
})
