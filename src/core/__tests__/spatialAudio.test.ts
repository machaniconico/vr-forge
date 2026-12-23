import { describe, expect, it } from 'vitest'
import { computeSpatialGain, generateSpatialAudioExport, sampleAttenuationCurve, type SpatialAudioParams } from '../spatialAudio'

const base: SpatialAudioParams = {
  x: 2, y: 1, z: -3, refDistance: 2, maxDistance: 6, rolloffFactor: 0.5, occlusionDb: 0, distanceModel: 'inverse',
}

describe('Web Audio distance models', () => {
  it.each([
    ['inverse', 2 / 3, 0.5, 0.4],
    ['linear', 0.75, 0.5, 0.5],
    ['exponential', 1 / Math.sqrt(2), 1 / Math.sqrt(3), 0.5],
  ] as const)('handles %s boundaries and obstruction', (distanceModel, mid, far, beyond) => {
    const p = { ...base, distanceModel }
    for (const d of [NaN, -2, 0, 1, 2]) expect(computeSpatialGain(d, p)).toBe(1)
    expect(computeSpatialGain(4, p)).toBeCloseTo(mid)
    expect(computeSpatialGain(6, p)).toBeCloseTo(far)
    expect(computeSpatialGain(8, p)).toBeCloseTo(beyond)
    expect(computeSpatialGain(6, { ...p, occlusionDb: -20 })).toBeCloseTo(far / 10)
    expect(computeSpatialGain(Infinity, { ...p, rolloffFactor: 0 })).toBe(1)
    expect(computeSpatialGain(0, { ...p, refDistance: 0, occlusionDb: NaN, rolloffFactor: NaN })).toBe(1)
  })

  it('clamps linear rolloff and handles reversed and coincident bounds', () => {
    const p = { ...base, distanceModel: 'linear' } as const
    expect(computeSpatialGain(4, { ...p, rolloffFactor: 5 })).toBe(0.5)
    expect(computeSpatialGain(4, { ...p, refDistance: 6, maxDistance: 2 })).toBe(0.75)
    expect(computeSpatialGain(2, { ...p, maxDistance: 2 })).toBe(0.5)
  })

  it('includes both endpoints even with invalid steps', () => {
    expect(sampleAttenuationCurve(base, 3).map(k => k.distance)).toEqual([0, 2, 4, 6])
    for (const n of [0, -2, NaN]) expect(sampleAttenuationCurve(base, n)).toEqual([
      { distance: 0, gain: 1 }, { distance: 6, gain: 0.5 },
    ])
  })
})

it.each([
  ['unity', '.cs', 'AudioSource', 'Vector3(2f, 1f, 3f)'],
  ['unreal', '.txt', 'Sound Attenuation', '(X=300, Y=200, Z=100)'],
  ['godot', '.gd', 'AudioStreamPlayer3D', 'Vector3(2, 1, -3)'],
  ['webxr', '.ts', 'PannerNode', "panningModel: 'HRTF'"],
] as const)('exports sanitized %s settings', (engine, ext, marker, detail) => {
  const file = generateSpatialAudioExport({ ...base, occlusionDb: -12 }, engine, '../9 a\n!')
  expect(file.filename).toBe('XR_9_aSpatial' + ext)
  expect(file.content).toContain(marker)
  expect(file.content).toContain(detail)
  expect(file.content).toContain('-12')
  expect(file.content).not.toMatch(/\.\.\/|NaN|Infinity/)
})

const steepInverse = { ...base, refDistance: 0.1, maxDistance: 50, rolloffFactor: 5 }

it('preserves steep near-field attenuation in the Unreal curve', () => {
  const { content } = generateSpatialAudioExport(steepInverse, 'unreal', 'Beacon')
  const points = [...content.matchAll(/\(Time=([^,]+),Value=([^)]+)\)/g)]
    .map(([, time, value]) => ({ time: Number(time), value: Number(value) }))
  const times = points.map(point => point.time)
  expect(times).toEqual([...new Set(times)].sort((a, b) => a - b))
  expect(times[0]).toBe(0)
  expect(times[1]).toBeCloseTo(0.1 / 50, 8)
  expect(times.at(-1)).toBe(1)

  const t = 0.5 / 50
  const right = points.findIndex(point => point.time >= t)
  expect(right).toBeGreaterThan(0)
  const [left, next] = [points[right - 1], points[right]]
  const interpolated = left.value + (next.value - left.value) * (t - left.time) / (next.time - left.time)
  expect(interpolated).toBeCloseTo(computeSpatialGain(0.5, steepInverse), 1)
})

it('sets Unity keyframe tangents to the slope of each segment', () => {
  const { content } = generateSpatialAudioExport(steepInverse, 'unity', 'Beacon')
  const keys = [...content.matchAll(/new Keyframe\(([^)]+)\)/g)]
    .map(([, args]) => args.split(', ').map(arg => Math.fround(Number(arg.slice(0, -1)))))
  expect(keys.length).toBeGreaterThan(2)
  for (const key of keys) expect(key).toHaveLength(4)
  for (let i = 1; i < keys.length; i++) {
    const [startTime, startValue, , outTangent] = keys[i - 1]
    const [endTime, endValue, inTangent] = keys[i]
    const slope = Math.fround((endValue - startValue) / (endTime - startTime))
    expect(outTangent).toBe(slope)
    expect(inTangent).toBe(slope)
  }
})

it('keeps the knee and endpoint distinct when linear distances nearly coincide', () => {
  const p = { ...base, distanceModel: 'linear', refDistance: 6 - 1e-8 } as const
  const { content } = generateSpatialAudioExport(p, 'unreal', 'Beacon')
  const points = [...content.matchAll(/\(Time=([^,]+),Value=([^)]+)\)/g)]
    .map(([, time, value]) => [Math.fround(Number(time)), Number(value)])
  expect(points).toEqual([[0, 1], [1 - 2 ** -24, 1], [1, 0.5]])
})
