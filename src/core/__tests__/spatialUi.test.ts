import { expect, it } from 'vitest'
import { evaluateSpatialUi, readabilityRank, SPATIAL_UI_PRESETS } from '../spatialUi'

const base = { ...SPATIAL_UI_PRESETS[1], ppd: 20 }

it('evaluates all four placements', () => {
  expect(SPATIAL_UI_PRESETS.map(preset => {
    const result = evaluateSpatialUi({ ...preset, ppd: 20 })
    return [preset.distanceM, result.vacZone, result.readability]
  })).toEqual([
    [0.65, 'danger', 'optimal'], [1.5, 'comfort', 'readable'],
    [3, 'comfort', 'optimal'], [5, 'far', 'optimal'],
  ])
})

it('converts canvas pixels to physical and angular sizes', () => {
  const result = evaluateSpatialUi({ ...base, distanceM: 1, canvasWidthM: 2, canvasWidthPx: 1000, fontSizePx: 10 })
  expect(result).toMatchObject({ mmPerPx: 2, charHeightMm: 20, canvasFovDeg: 90 })
  expect(result.angularDeg).toBeCloseTo(1.145877, 6)
  expect(result.arcmin).toBeCloseTo(68.7526, 4)
  expect(result.renderedPx).toBeCloseTo(22.9175, 4)
})

it.each([
  [20, 14, 'optimal', 'readable'], [14, 10, 'readable', 'marginal'], [10, 7, 'marginal', 'too-small'],
] as const)('requires both %i arcmin and %i pixels', (angle, px, rank, lower) => {
  expect(readabilityRank(angle, px)).toBe(rank)
  expect(readabilityRank(angle - 0.001, px)).toBe(lower)
  expect(readabilityRank(angle, px - 0.001)).toBe(lower)
})

it.each([
  [0.74, 'danger'], [0.75, 'caution'], [1.19, 'caution'], [1.2, 'comfort'], [3, 'comfort'], [3.01, 'far'],
] as const)('classifies %s m as %s', (distanceM, zone) => {
  expect(evaluateSpatialUi({ ...base, distanceM }).vacZone).toBe(zone)
})

it.each([12, 20, 60])('finds the smallest optimal font at %i PPD', ppd => {
  for (const preset of SPATIAL_UI_PRESETS) {
    const input = { ...preset, ppd }
    const size = evaluateSpatialUi(input).recommendedMinFontPx
    expect(Number.isInteger(size)).toBe(true)
    expect(evaluateSpatialUi({ ...input, fontSizePx: size }).readability).toBe('optimal')
    expect(evaluateSpatialUi({ ...input, fontSizePx: size - 1 }).readability).not.toBe('optimal')
  }
})

it('retains requirements above the input range and respects its minimum', () => {
  expect(evaluateSpatialUi({ ...base, distanceM: 10, canvasWidthM: 0.1 }).recommendedMinFontPx).toBeGreaterThan(160)
  expect(evaluateSpatialUi({ ...base, distanceM: 0.3, canvasWidthM: 6 }).recommendedMinFontPx).toBe(8)
})

it.each([0, -1, NaN, Infinity])('normalizes invalid values (%s)', value => {
  expect(evaluateSpatialUi({ distanceM: value, canvasWidthM: value, canvasWidthPx: value, fontSizePx: value, ppd: value }))
    .toEqual(evaluateSpatialUi({ distanceM: 0.3, canvasWidthM: 0.1, canvasWidthPx: 256, fontSizePx: 8, ppd: 1 }))
})
