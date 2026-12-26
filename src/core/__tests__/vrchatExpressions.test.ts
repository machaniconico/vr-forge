import { describe, expect, it } from 'vitest'
import { unityEntry } from '../unityDirectDeploy'
import { buildUnityPackage, unityPackageStem } from '../unityPackage'
import {
  buildFxExpressionState, detectVisemeCoverage, EXPRESSION_PRESETS, matchExpressionPreset, VISEME_NAMES, type FxState,
} from '../vrchatExpressions'

describe('expression presets', () => {
  it.each([
    ['Neutral', 'Joy', 'Angry', 'Sorrow', 'Surprised', 'Fun', 'Blink'],
    ['neutral', 'happy', 'angry', 'sad', 'surprised', 'relaxed', 'blink'],
    ['中立', '笑顔', '怒り', '悲しみ', '驚き', 'ウィンク', 'まばたき'],
  ])('matches complete expressions starting with %s', (...names) => {
    expect(EXPRESSION_PRESETS).toHaveLength(7)
    EXPRESSION_PRESETS.forEach(({ id }, i) => {
      expect(matchExpressionPreset(names, id)).toEqual({ [names[i]]: 1 })
    })
  })

  it('preserves original keys, prefers complete poses and avoids unrelated substrings', () => {
    expect(matchExpressionPreset(['Fcl_ALL_Joy', 'mouthSmileLeft'], 'joy')).toEqual({ Fcl_ALL_Joy: 1 })
    expect(matchExpressionPreset(['JoyStick', 'Unhappy', 'mouthSmileLeftExtra'], 'joy')).toEqual({})
    expect(matchExpressionPreset([], 'neutral')).toEqual({})
  })

  it('pairs ARKit sides, winks on one side and accepts separators', () => {
    const names = ['mouthSmileLeft', 'mouthSmileRight', 'eyeBlinkLeft', 'eyeBlinkRight',
      'browDown_L', 'browDown_R', 'jawOpen', 'mouthFrownLeft', 'mouthFrownRight']
    expect(matchExpressionPreset(names, 'joy')).toEqual({ mouthSmileLeft: 1, mouthSmileRight: 1 })
    expect(matchExpressionPreset(names, 'angry')).toEqual({ browDown_L: 1, browDown_R: 1 })
    expect(matchExpressionPreset(names, 'sorrow')).toEqual({ mouthFrownLeft: 1, mouthFrownRight: 1 })
    expect(matchExpressionPreset(names, 'blink')).toEqual({ eyeBlinkLeft: 1, eyeBlinkRight: 1 })
    expect(matchExpressionPreset(names, 'fun')).toEqual({ eyeBlinkLeft: 1 })
    expect(matchExpressionPreset(['Fcl_EYE_Blink_R'], 'fun')).toEqual({ Fcl_EYE_Blink_R: 1 })
    expect(matchExpressionPreset(names, 'surprised').jawOpen).toBeGreaterThan(0)
  })

  it('uses available VRChat vowels as fallback', () => {
    const names = ['vrc.v_aa', 'vrc.v_ih', 'vrc.v_ou', 'vrc.v_e', 'vrc.v_oh']
    for (const id of ['surprised', 'joy', 'sorrow', 'fun', 'angry'] as const) {
      expect(Object.values(matchExpressionPreset(names, id))).toEqual([0.6])
    }
  })
})

describe('viseme coverage', () => {
  it('also recognizes VRM mouth shapes for the five vowel buttons', () => {
    const result = detectVisemeCoverage(['A', 'I', 'Fcl_MTH_U', 'E', 'O'])
    expect(result.matched).toMatchObject({ aa: 'A', ih: 'I', ou: 'Fcl_MTH_U', E: 'E', oh: 'O' })
    expect(result.coverageCount).toBe(5)
  })
  it('recognizes all five VRM 1.0 vowels', () => {
    const result = detectVisemeCoverage(['aa', 'ih', 'ou', 'ee', 'oh'])
    expect(result.matched.E).toBe('ee')
    expect(result.coverageCount).toBe(5)
  })
  it('detects canonical plain and prefixed names case-insensitively', () => {
    const ids = 'sil PP FF TH DD kk CH SS nn RR aa E ih oh ou'.split(' ')
    expect(VISEME_NAMES).toEqual(ids)
    for (const names of [ids, ids.map(id => 'vrc.v_' + id.toLowerCase())]) {
      expect(detectVisemeCoverage(names)).toEqual({
        coverageCount: 15, total: 15, missing: [],
        matched: Object.fromEntries(ids.map((id, i) => [id, names[i]])),
      })
    }
  })
  it('reports gaps, prioritizes explicit VRChat names, and ignores substrings', () => {
    const result = detectVisemeCoverage(['aa', 'vrc.v_aa', 'A', 'Blink', 'Happy', 'eyeWide', 'う'])
    expect(result.coverageCount).toBe(2)
    expect(result.matched).toMatchObject({ aa: 'vrc.v_aa', ou: 'う', E: null })
    expect(result.missing).toHaveLength(13)
    expect(detectVisemeCoverage([]).missing).toEqual(VISEME_NAMES)
  })
})

describe('FX export', () => {
  const states: FxState[] = [
    { name: '中立', gestureIndex: 0, weights: {} },
    { name: '笑顔', gestureIndex: 1, weights: { Smile: 0.75, low: -1, high: 2, bad: NaN, infinite: Infinity } },
    { name: 'Wink "L"', gestureIndex: 7, weights: { 'Eye"\nL': 1, 'vrc.v_aa': 0.25 } },
  ]
  const [editor, json, guide] = buildFxExpressionState('Test', states)
  it('outputs safe percentages and coverage for the guide and JSON', () => {
    const data = JSON.parse(json.content)
    expect(json.filename).toBe('Test_FxExpressions.json')
    expect(data.states[1]).toEqual({ name: '笑顔', gestureIndex: 1, weights: { Smile: 75, low: 0, high: 100, bad: 0, infinite: 0 } })
    expect(data.visemeCoverage.coverageCount).toBe(1)
    expect(data.writeDefaults).toBe(false)
    expect(guide.filename).toBe('Test_FxExpressionsGuide.md')
    expect(guide.content).toContain('| 1 | 笑顔 |')
    expect(guide.content).toContain('[x] aa')
    expect(guide.content).toContain('[ ] PP')
    expect(guide.content.match(/^- \[/gm)).toHaveLength(15)
  })
  it('includes unused model visemes and supplies idle for sparse slots', () => {
    const files = buildFxExpressionState('', states.slice(1), ['aa', 'ih'])
    expect(files[0].filename).toBe('AvatarFX_FxExpressionSetupEditor.cs')
    expect(JSON.parse(files[1].content).visemeCoverage.coverageCount).toBe(2)
    expect(files[0].content).toContain('AddClip(0,')
    expect(() => buildFxExpressionState('', [{ ...states[1], gestureIndex: 8 }])).toThrow()
  })
  it('creates bound constant curves, clears stale weights and routes both hands', () => {
    for (const snippet of ['MenuItem("VRForge/Expressions/Test/Generate FX Layer")', 'AnimationCurve.Constant',
      'typeof(SkinnedMeshRenderer)', 'AnimationUtility.CalculateTransformPath', '"blendShape."',
      'AnimatorController.CreateAnimatorControllerAtPath', 'writeDefaults = false', 'state.writeDefaultValues = writeDefaults',
      'AddClip(0, "中立", new float[] { 0f, 0f, 0f, 0f, 0f, 0f, 0f }', '75f, 0f, 100f', 'AddClip(7, "Wink \\"L\\""',
      'Eye\\"\\nL', 'AnimatorConditionMode.NotEqual', 'canTransitionToSelf = false']) expect(editor.content).toContain(snippet)
    for (const hand of ['GestureLeft', 'GestureRight']) {
      expect(editor.content).toContain(`AddParameter("${hand}", AnimatorControllerParameterType.Int)`)
      expect(editor.content).toContain(`AnimatorConditionMode.Equals, index, "${hand}"`)
    }
    expect(editor.content).not.toMatch(/NaN|Infinity/)
  })
  it('disambiguates Unicode stems and places only C# in Editor/', () => {
    const stem = unityPackageStem('猫', 'AvatarFX')
    const files = buildFxExpressionState('猫', states)
    expect(files[0].filename).not.toBe(buildFxExpressionState('犬', states)[0].filename)
    const pkg = buildUnityPackage(files.map(({ filename, content }) => unityEntry({ relativePath: filename, content })))
    expect(pkg.manifest.map(item => item.assetPath)).toEqual(expect.arrayContaining([
      'Assets/Editor/' + stem + '_FxExpressionSetupEditor.cs',
      'Assets/' + stem + '_FxExpressions.json', 'Assets/' + stem + '_FxExpressionsGuide.md',
    ]))
  })
})
