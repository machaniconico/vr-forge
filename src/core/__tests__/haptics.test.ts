import { expect, it } from 'vitest'
import { generateHapticExport, HAPTIC_PRESETS, normalizeHapticClip, sampleHapticEnvelope } from '../haptics'

const frames = [
  { timeMs: 110, amplitude: 1, frequencyHz: 320 },
  { timeMs: 10, amplitude: 0, frequencyHz: 40 },
]

it('sorts without mutating and clamps unsafe values', () => {
  expect(normalizeHapticClip([
    { timeMs: 80, amplitude: 2, frequencyHz: 500 },
    { timeMs: -1, amplitude: -1, frequencyHz: NaN },
  ])).toEqual({ durationMs: 80, keyframes: [
    { timeMs: 0, amplitude: 0, frequencyHz: 40 },
    { timeMs: 80, amplitude: 1, frequencyHz: 320 },
  ] })
  expect(normalizeHapticClip([]).durationMs).toBe(0)
  expect(normalizeHapticClip(frames).keyframes).toEqual([frames[1], frames[0]])
  expect(frames[0].timeMs).toBe(110)
})

it('interpolates both channels and holds endpoints, using the last coincident point', () => {
  for (const t of [-10, 10, NaN]) expect(sampleHapticEnvelope(frames, t)).toEqual(frames[1])
  expect(sampleHapticEnvelope(frames, 60)).toEqual({ timeMs: 60, amplitude: 0.5, frequencyHz: 180 })
  for (const t of [110, 200]) expect(sampleHapticEnvelope(frames, t)).toEqual(frames[0])
  expect(sampleHapticEnvelope([...frames, { ...frames[1], amplitude: 1 }], 10).amplitude).toBe(1)
  expect(sampleHapticEnvelope([], 10).amplitude).toBe(0)
})

it('ships six normalized clips with valid Meta envelopes', () => {
  expect(Object.keys(HAPTIC_PRESETS)).toEqual(['ui-click', 'grab', 'recoil', 'blade-hit', 'bow-draw', 'alert-pulse'])
  for (const { keyframes } of Object.values(HAPTIC_PRESETS)) {
    const clip = normalizeHapticClip(keyframes)
    expect(clip.durationMs).toBeGreaterThan(0)
    expect(clip.keyframes).toEqual(keyframes)
    const file = generateHapticExport(keyframes, 'meta-haptic', '../CON\n')
    expect(file.filename).toBe('XR_CON.haptic')
    const data = JSON.parse(file.content)
    expect(data.version).toEqual({ major: 1, minor: 0, patch: 0 })
    expect(data.metadata.description).toBe('XR_CON')
    expect(data.signals.continuous.envelopes).toEqual({
      amplitude: keyframes.map(k => ({ time: k.timeMs / 1000, amplitude: k.amplitude })),
      frequency: keyframes.map(k => ({ time: k.timeMs / 1000, frequency: (k.frequencyHz - 40) / 280 })),
    })
  }
})

it.each([
  ['openxr', '.cpp', 'xrApplyHapticFeedback', 'XrHapticVibration'],
  ['unity', '.cs', 'SendHapticImpulse', 'IEnumerator'],
  ['webxr', '.ts', 'gamepad.hapticActuators[0].pulse(', 'await'],
] as const)('generates safe %s impulses including a rising ramp', (format, ext, api, marker) => {
  const file = generateHapticExport(frames, format, '../0;evil()\n')
  expect(file.filename).toMatch(/^XR_0_evil/)
  expect(file.filename.endsWith(ext)).toBe(true)
  expect(file.content).toContain(api)
  expect(file.content).toContain(marker)
  expect(file.content).toContain('0.5')
  expect(file.content).not.toMatch(/\.\.\/|evil\(\);|NaN|Infinity/)
})
