import { describe, expect, it } from 'vitest'
import {
  DEFAULT_GESTURE_RULE, HAND_POSE_PRESETS, OPENXR_HAND_JOINTS,
  evaluateGesture, generateHandGestureCode, normalizeGestureRule,
} from '../handTracking'

const rule = DEFAULT_GESTURE_RULE
const pose = HAND_POSE_PRESETS[0].pose

describe('OpenXR gesture evaluation', () => {
  it('keeps all 26 unique joints in OpenXR order', () => {
    expect(OPENXR_HAND_JOINTS).toHaveLength(26)
    expect(new Set(OPENXR_HAND_JOINTS).size).toBe(26)
    expect(OPENXR_HAND_JOINTS.slice(0, 2)).toEqual(['Palm', 'Wrist'])
    expect([5, 10, 15, 20, 25].map(i => OPENXR_HAND_JOINTS[i]))
      .toEqual(['ThumbTip', 'IndexTip', 'MiddleTip', 'RingTip', 'LittleTip'])
  })

  it.each([
    ['Pinch Select', true], ['Grab Fist', true], ['Index Point', true],
    ['Palm Menu', true], ['Open Relaxed', false], ['Peace', false],
  ] as const)('evaluates the %s preset', (name, active) => {
    const preset = HAND_POSE_PRESETS.find(preset => preset.name === name)!
    expect(evaluateGesture(preset.pose, {
      ...rule, mode: preset.mode, requirePalmUser: preset.mode === 'palm-menu',
    }, false)).toMatchObject({ active, jointCount: 26 })
  })

  it('preserves the state inside the pinch hysteresis band and handles both boundaries', () => {
    const inside = { ...pose, pinchDistanceMm: 30 }
    expect(evaluateGesture(inside, rule, false)).toMatchObject({ active: false, marginMm: -6, hysteresisBandMm: 12 })
    expect(evaluateGesture(inside, rule, true)).toMatchObject({ active: true, marginMm: 6, hysteresisBandMm: 12 })
    expect(evaluateGesture({ ...pose, pinchDistanceMm: 24 }, rule, false).active).toBe(true)
    expect(evaluateGesture({ ...pose, pinchDistanceMm: 36 }, rule, true).active).toBe(false)
    expect(evaluateGesture(inside, { ...rule, requirePalmUser: true }, true).active).toBe(false)
  })

  it('rates the pinch jitter against its hysteresis band', () => {
    expect(evaluateGesture(pose, rule, false).chatterRisk).toBe('low')
    expect(evaluateGesture({ ...pose, jitterMm: 7 }, rule, false).chatterRisk).toBe('medium')
    expect(evaluateGesture({ ...pose, jitterMm: 15 }, rule, false))
      .toMatchObject({ chatterRisk: 'high', advice: [expect.any(String)] })
  })

  it('clamps non-finite, inverted and out-of-range distances and thresholds', () => {
    const unsafe = { ...rule, pinchEnterMm: Infinity, pinchExitMm: -Infinity, curlThresholdPct: -5 }
    expect(normalizeGestureRule(unsafe))
      .toMatchObject({ pinchEnterMm: 50, pinchExitMm: 51, curlThresholdPct: 20 })
    expect(normalizeGestureRule({ ...rule, pinchEnterMm: -4, pinchExitMm: 500 }))
      .toMatchObject({ pinchEnterMm: 10, pinchExitMm: 120 })
    expect(evaluateGesture({ ...pose, pinchDistanceMm: NaN, jitterMm: Infinity }, unsafe, true))
      .toMatchObject({ active: false, marginMm: -69, hysteresisBandMm: 1, chatterRisk: 'high' })
    expect(evaluateGesture({ ...pose, pinchDistanceMm: -100, jitterMm: NaN }, {
      ...rule, pinchEnterMm: NaN, pinchExitMm: NaN,
    }, false)).toMatchObject({ active: true, marginMm: 19, hysteresisBandMm: 12, chatterRisk: 'low' })
  })

  it('reports a finite limiting curl margin across all fingers in the rule', () => {
    expect(evaluateGesture({
      ...pose, thumbCurl: Infinity, indexCurl: 130, middleCurl: 100, ringCurl: 100, littleCurl: NaN,
    }, { ...rule, mode: 'grab', curlThresholdPct: NaN }, false)).toMatchObject({ active: false, marginPct: -5 })
    expect(evaluateGesture({ ...HAND_POSE_PRESETS[2].pose, indexCurl: -20 }, {
      ...rule, mode: 'point', curlThresholdPct: 50,
    }, false)).toMatchObject({ active: true, marginPct: 38 })
  })
})

describe('hand gesture exports', () => {
  it('uses optional calls for WebXR joint poses', () => {
    const content = generateHandGestureCode('webxr', rule).content
    expect(content).toContain('frame.getJointPose?.(thumbJoint, space)')
    expect(content).toContain('frame.getJointPose?.(indexJoint, space)')
  })

  it.each([
    ['unity', 'cs', 'csharp', ['XRHandSubsystem', 'XRHandJointID.ThumbTip', 'XRHandJointID.IndexTip']],
    ['unreal', 'h', 'cpp', ['FXRMotionControllerData', 'EHandKeypoint::ThumbTip', 'EHandKeypoint::IndexTip']],
    ['godot', 'gd', 'gdscript', ['OpenXRHand', 'XRHandTracker', 'HAND_JOINT_INDEX_FINGER_TIP']],
    ['webxr', 'ts', 'typescript', ['XRHand', 'getJointPose', 'thumb-tip', 'index-finger-tip']],
  ] as const)('exports a safe %s file with hand APIs and normalized hysteresis', (engine, extension, language, words) => {
    const file = generateHandGestureCode(engine, { ...rule, pinchEnterMm: 23, pinchExitMm: 10 }, '../９: 手 /Pinch?')
    expect(file.filename).toBe('XR_9_Pinch.' + extension)
    expect(file.language).toBe(language)
    for (const word of words) expect(file.content).toContain(word)
    expect(file.content).toContain('pinchMm <= 23')
    expect(file.content).toContain('pinchMm < 24')
  })

  it('exports the selected curl comparisons and optional palm condition', () => {
    const pointRule = { ...rule, mode: 'point', requirePalmUser: true } as const
    expect(generateHandGestureCode('webxr', pointRule).content)
      .toContain('return palmFacesUser && middleCurl >= 55 && ringCurl >= 55 && littleCurl >= 55 && indexCurl <= 55')
    expect(generateHandGestureCode('godot', pointRule).content)
      .toContain('return palmFacesUser and middleCurl >= 55')
    expect(generateHandGestureCode('unity', { ...rule, mode: 'grab' }).content)
      .toContain('return thumbCurl >= 55 && indexCurl >= 55')
    expect(generateHandGestureCode('unreal', { ...rule, mode: 'palm-menu' }).content)
      .toContain('return thumbCurl <= 55 && indexCurl <= 55')
  })
})
