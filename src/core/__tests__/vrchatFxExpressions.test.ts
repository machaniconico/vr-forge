import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { VrchatAssetStudioPanel } from '../../features/studio/VrchatAssetStudioPanel'
import { useAppStore } from '../../store/useAppStore'
import { buildUnityDeployFiles, unityEntry } from '../unityDirectDeploy'
import { buildUnityPackage } from '../unityPackage'
import { AVATAR_GIMMICK_PRESETS } from '../vrchatAvatarGimmick'
import { CONTACT_DESIGN_PRESETS, buildContactOscPad } from '../vrchatContacts'
import { buildOscControlPayload, buildOscGimmickPad } from '../vrchatOscPad'
import {
  buildFxExpressionOscPad, evaluateFxExpressionDesign as evaluate, FX_EXPRESSION_PRESETS,
  generateFxExpressionBundle as generate, VRCHAT_HAND_GESTURES, type FxExpressionDesignSpec,
} from '../vrchatFxExpressions'

const [basic, both, quest] = FX_EXPRESSION_PRESETS

describe('hand gestures and presets', () => {
  it('exports the eight official VRChat hand gestures in order', () => {
    expect(VRCHAT_HAND_GESTURES).toEqual([
      'Neutral', 'Fist', 'HandOpen', 'Fingerpoint', 'Victory', 'RockNRoll', 'HandGun', 'ThumbsUp',
    ])
  })

  it('exports three valid presets with the expected slot layout and sync bits', () => {
    expect(FX_EXPRESSION_PRESETS).toHaveLength(3)
    expect(FX_EXPRESSION_PRESETS.map(spec => spec.avatarName)).toEqual([
      '基本 7 表情（右手ジェスチャー）',
      '左右 14 表情（両手フル）',
      '軽量 4 表情（Quest 向け最小）',
    ])
    expect(basic.slots).toHaveLength(7)
    expect(both.slots).toHaveLength(14)
    expect(quest.slots).toHaveLength(4)
    expect(basic.slots.every(slot => slot.hand === 'Right' && slot.gesture >= 1)).toBe(true)
    expect(both.slots.filter(slot => slot.hand === 'Left').map(slot => slot.gesture)).toEqual([1, 2, 3, 4, 5, 6, 7])
    expect(both.slots.filter(slot => slot.hand === 'Right').map(slot => slot.gesture)).toEqual([1, 2, 3, 4, 5, 6, 7])
    expect(new Set(both.slots.map(slot => `${slot.hand}:${slot.gesture}`)).size).toBe(14)
    expect(quest.slots.every(slot => slot.hand === 'Right')).toBe(true)
    for (const [i, spec] of FX_EXPRESSION_PRESETS.entries()) {
      const report = evaluate(spec)
      expect(report).toMatchObject({
        errors: [], warnings: [], status: 'ok', limitBits: 256,
        syncedBits: [1, 1, 0][i], writeDefaults: false,
        slotCount: [7, 14, 4][i],
      })
      expect(spec.writeDefaults).toBe(false)
      expect(spec.addExpressionLockToggle).toBe(i < 2)
    }
    expect(quest.slots.every(slot => slot.lockBlink)).toBe(true)
  })
})

describe('bundle generation', () => {
  it('generates script, manifest and guide with neutral reset, tracking control and layers', () => {
    for (const spec of FX_EXPRESSION_PRESETS) {
      const report = evaluate(spec)
      const files = generate(spec)
      expect(files).toHaveLength(3)
      const [script, manifest, readme] = files
      expect(script.filename).toMatch(/^VRForge_[A-Za-z0-9_]+_FxExpressionsSetup\.cs$/)
      const className = script.content.match(/public static class (VRForge_[A-Za-z0-9_]+_FxExpressionsSetup)\n/)?.[1]
      expect(script.filename).toBe(className + '.cs')
      expect(script.content).toMatch(/^#if UNITY_EDITOR/)
      expect(script.content).toContain('MenuItem("VRForge/Expressions/')
      expect(script.content).toContain('SkinnedMeshRenderer')
      expect(script.content).toContain('GetBlendShapeIndex')
      expect(script.content).toContain('const bool writeDefaults = false;')
      expect(script.content).toContain('state.writeDefaultValues = writeDefaults;')
      expect(script.content).toContain('GestureLeft')
      expect(script.content).toContain('GestureRight')
      expect(script.content).toContain('AnimatorConditionMode.Equals')
      expect(script.content).toContain('AnimatorConditionMode.NotEqual')
      expect(script.content).toContain('VRCAnimatorTrackingControl')
      expect(script.content).toContain('tracking.trackingEyes')
      expect(script.content).toContain('tracking.trackingMouth')
      expect(script.content).toContain('TrackingType.Animation')
      expect(script.content).toContain('TrackingType.Tracking')
      expect(script.content).toMatch(/"Left"|Left/)
      expect(script.content).toMatch(/"Right"|Right/)
      expect(script.content).toContain('Write Defaults')
      expect(script.content).toContain('CreateClip(controller, "Neutral"')
      const zeros = 'new float[] { ' + report.resetBlendShapes.map(() => '0f').join(', ') + ' }'
      expect(script.content).toContain(zeros)
      for (const shape of report.resetBlendShapes) expect(script.content).toContain(JSON.stringify(shape))
      for (const slot of spec.slots) expect(script.content).toContain(slot.label)
      const stem = script.filename.replace(/^VRForge_/, '').replace(/_FxExpressionsSetup\.cs$/, '')
      expect(manifest.filename).toBe(stem + '_FxExpressions.json')
      const data = JSON.parse(manifest.content)
      expect(data).toMatchObject({
        avatarName: spec.avatarName, faceMeshPath: 'Body', writeDefaults: false,
        syncedBits: report.syncedBits, limitBits: 256, slotCount: report.slotCount,
        blendShapeCount: report.blendShapeCount, resetBlendShapes: report.resetBlendShapes,
      })
      expect(data.slots).toHaveLength(spec.slots.length)
      expect(readme.filename).toMatch(/^README_.+_FxExpressions\.md$/)
      for (const text of ['Write Defaults OFF', 'GestureLeft', 'GestureRight', 'VRCAnimatorTrackingControl',
        'Neutral', 'Build & Test']) expect(readme.content).toContain(text)
      if (spec.useModularAvatar) {
        expect(script.content).toContain('nadena.dev.modular_avatar.core.ModularAvatarMergeAnimator')
        expect(script.content).toContain('AppDomain.CurrentDomain.GetAssemblies()')
        expect(script.content).toContain('InstallModularAvatar')
        expect(readme.content).toContain('ModularAvatarMergeAnimator')
      } else {
        expect(script.content).not.toContain('nadena.dev')
        expect(script.content).toContain('SDK3')
      }
      if (spec.addExpressionLockToggle) {
        expect(script.content).toContain('AddParameter("ExpressionLock", AnimatorControllerParameterType.Bool)')
      } else {
        expect(script.content).not.toContain('ExpressionLock')
      }
    }
  })

  it('routes the FxExpressionsSetup script under Editor for ZIP, package and direct deploy', () => {
    const files = generate(quest)
    const entries = files.map(file => ({ relativePath: file.filename, content: file.content }))
    const routed = entries.map(unityEntry)
    expect(routed[0].relativePath).toBe('Editor/' + files[0].filename)
    expect(routed.slice(1)).toEqual(entries.slice(1))
    const rootFolder = 'Assets/VRForge/Expressions/Test'
    const path = rootFolder + '/' + routed[0].relativePath
    expect(buildUnityPackage(routed, { rootFolder }).manifest.map(entry => entry.assetPath)).toContain(path)
    expect(buildUnityDeployFiles(entries, rootFolder).map(entry => entry.relativePath)).toContain(path)
  })

  it('escapes strings with quoteCSharp and writes only finite C# floats', () => {
    const spec: FxExpressionDesignSpec = {
      ...basic,
      avatarName: '猫',
      faceMeshPath: 'Face\\Mesh"\n\u2028夏',
      lockParamName: 'Lock_夏',
      slots: [{
        ...basic.slots[0], id: 'slot"\n1', label: '笑顔"\u2029夏',
        blendShapes: [{ name: 'Fcl_EYE"\\\n夏', weight: 33.3333 }],
      }],
    }
    const [script] = generate(spec)
    expect(script.content).toContain('Face\\\\Mesh\\"\\n\\u2028夏')
    expect(script.content).toContain('笑顔\\"\\u2029夏')
    expect(script.content).toContain('Fcl_EYE\\"\\\\\\n夏')
    expect(script.content).toContain('33.3333')
    expect(script.content).not.toMatch(/\u2028|\u2029|\n夏/)
    expect(script.content).not.toMatch(/NaN|Infinity/)
    expect(script.content).toContain('AddParameter("Lock_夏", AnimatorControllerParameterType.Bool)')
  })
})

describe('validation and warnings', () => {
  it('normalizes paths and reports duplicate hand and gesture pairs', () => {
    const spec: FxExpressionDesignSpec = {
      ...quest, avatarName: '  Test  ', faceMeshPath: '  Body/Face  ',
      slots: [quest.slots[0], { ...quest.slots[1], hand: 'Right', gesture: 1 }],
    }
    expect(evaluate(spec).errors).toEqual([
      expect.stringMatching(/重複.*Right.*1/),
    ])
    expect(() => generate(spec)).toThrow(RangeError)
    expect(generate({ ...quest, avatarName: 'Test', faceMeshPath: 'Body/Face' })[0].content)
      .toContain('const string facePath = "Body/Face";')
  })

  it('rejects empty avatar name, face mesh path and slots', () => {
    expect(evaluate({ ...quest, avatarName: '   ' }).errors.join()).toContain('avatarName')
    expect(evaluate({ ...quest, faceMeshPath: '' }).errors.join()).toContain('faceMeshPath')
    expect(evaluate({ ...quest, slots: [] }).errors.join()).toContain('スロット')
    expect(() => generate({ ...quest, slots: [] })).toThrow(RangeError)
  })

  it('rejects invalid hand, gesture, empty or duplicate shapes and out-of-range weights', () => {
    const base = quest.slots[0]
    expect(evaluate({ ...quest, slots: [{ ...base, hand: 'Center' as typeof base.hand }] }).errors.join())
      .toContain('hand')
    for (const gesture of [-1, 8, 1.5, Number.NaN, Number.POSITIVE_INFINITY, '1' as unknown as number]) {
      expect(evaluate({ ...quest, slots: [{ ...base, gesture: gesture as typeof base.gesture }] }).errors.join()).toContain('gesture')
    }
    expect(evaluate({ ...quest, slots: [{ ...base, blendShapes: [{ name: '  ', weight: 50 }] }] }).errors.join())
      .toContain('BlendShape')
    expect(evaluate({ ...quest, slots: [{ ...base, blendShapes: [
      { name: 'EyeBlink', weight: 50 }, { name: 'EyeBlink', weight: 70 },
    ] }] }).errors.join()).toContain('重複')
    for (const weight of [-0.1, 100.1, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, '50' as unknown as number]) {
      expect(evaluate({ ...quest, slots: [{ ...base, blendShapes: [{ name: 'EyeBlink', weight: weight as number }] }] }).errors.join())
        .toContain('weight')
    }
    expect(() => generate({ ...quest, slots: [{ ...base, blendShapes: [{ name: 'A', weight: 101 }] }] }))
      .toThrow(RangeError)
  })

  it('defends against sparse arrays and null or undefined elements', () => {
    const sparseSlots = new Array(3) as unknown as FxExpressionDesignSpec['slots']
    sparseSlots[1] = quest.slots[0]
    expect(() => evaluate({ ...quest, slots: sparseSlots })).not.toThrow()
    expect(evaluate({ ...quest, slots: sparseSlots }).errors.length).toBeGreaterThanOrEqual(2)
    expect(() => generate({ ...quest, slots: sparseSlots })).toThrow(RangeError)
    const withNull = { ...quest, slots: [quest.slots[0], null, undefined] } as unknown as FxExpressionDesignSpec
    expect(() => evaluate(withNull)).not.toThrow()
    expect(evaluate(withNull).errors.length).toBeGreaterThanOrEqual(2)
    const sparseShapes = new Array(2) as unknown as FxExpressionDesignSpec['slots'][number]['blendShapes']
    sparseShapes[0] = { name: 'EyeBlink', weight: 100 }
    const shapeSpec = { ...quest, slots: [{ ...quest.slots[0], blendShapes: sparseShapes }] }
    expect(() => evaluate(shapeSpec)).not.toThrow()
    expect(evaluate(shapeSpec).errors.length).toBeGreaterThan(0)
    expect(() => evaluate({ ...quest, slots: null } as unknown as FxExpressionDesignSpec)).not.toThrow()
    expect(() => evaluate(null as unknown as FxExpressionDesignSpec)).not.toThrow()
  })

  it('validates lock parameter names only when the lock toggle is enabled', () => {
    for (const lockParamName of ['', 'a b', 'a　b', 'a/b', 'a#b', 'a,b', 'a?b', 'a[0]', 'a\nb', 'a\u0001', 'a\u200b']) {
      const spec = { ...basic, lockParamName }
      expect(evaluate(spec).errors.join()).toContain('lockParamName')
      expect(() => generate(spec)).toThrow(RangeError)
    }
    expect(evaluate({ ...quest, lockParamName: 'bad name' }).errors).toEqual([])
  })

  it('warns for Write Defaults ON, unguarded blink shapes and unguarded mouth shapes', () => {
    const writeDefaults = evaluate({ ...quest, writeDefaults: true })
    expect(writeDefaults.errors).toEqual([])
    expect(writeDefaults.status).toBe('warn')
    expect(writeDefaults.warnings.join()).toContain('Write Defaults')
    const eyeSpec: FxExpressionDesignSpec = {
      ...quest,
      slots: [{
        ...quest.slots[0], lockBlink: false, lockMouth: false,
        blendShapes: [{ name: 'EyeBlinkLeft', weight: 100 }, { name: 'Fcl_EYE_Smile', weight: 80 }],
      }],
    }
    expect(evaluate(eyeSpec).warnings.join()).toContain('まばたき')
    expect(evaluate({ ...eyeSpec, slots: [{ ...eyeSpec.slots[0], lockBlink: true }] }).warnings.join())
      .not.toContain('まばたき')
    const mouthSpec: FxExpressionDesignSpec = {
      ...quest,
      slots: [{
        ...quest.slots[0], lockBlink: true, lockMouth: false,
        blendShapes: [{ name: 'mouthSmileLeft', weight: 70 }, { name: 'jawOpen', weight: 60 }, { name: 'vrc.v_aa', weight: 50 }],
      }],
    }
    expect(evaluate(mouthSpec).warnings.join()).toContain('リップシンク')
    expect(evaluate({ ...mouthSpec, slots: [{ ...mouthSpec.slots[0], lockMouth: true }] }).warnings.join())
      .not.toContain('リップシンク')
    expect(() => generate(eyeSpec)).not.toThrow()
  })
})

describe('Phase 51 FX playback regressions', () => {
  it('generates one weighted layer with public tracking behaviours and avatar-root bindings', () => {
    const [script] = generate(both)
    expect(script.content).toContain('layers[0].defaultWeight = 1f;\n        controller.layers = layers;')
    expect(script.content).not.toMatch(/controller\.AddLayer\(|layers\[[1-9]\d*\]/)
    expect(script.content).toContain('state.AddStateMachineBehaviour<VRCAnimatorTrackingControl>()')
    expect(script.content).not.toMatch(/\.AddBehaviour\(|CreateInstance<VRCAnimatorTrackingControl>|AddObjectToAsset\(tracking/)
    expect(script.content).toContain('AddState(machine, neutralClip, 0, writeDefaults, false, false)')
    expect(script.content).toContain('AddState(machine, slot1Clip, 2, writeDefaults, true, true)')
    for (const [part, flag] of [['Eyes', 'lockBlink'], ['Mouth', 'lockMouth']]) {
      expect(script.content).toContain(`tracking.tracking${part} = ${flag} ? VRCAnimatorTrackingControl.TrackingType.Animation : VRCAnimatorTrackingControl.TrackingType.Tracking;`)
    }
    expect(script.content).toMatch(/CalculateTransformPath\(face\.transform, root\)/)
    expect(script.content).toMatch(/CreateClip\(controller, "Left_1_[^"]+", facePathInAvatar, shapes,/)
    expect(script.content).toMatch(/CreateClip\(controller, "Right_1_[^"]+", facePathInAvatar, shapes,/)
    expect(script.content).toContain('SetMember(component, "pathMode", "Absolute");')
    expect(script.content).toContain('type.GetField(name)')
    expect(script.content).toContain('type.GetProperty(name)')
    expect(script.content).toContain('System.Enum.Parse(property.PropertyType, value.ToString())')
  })

  it.each(FX_EXPRESSION_PRESETS)('routes all gesture pairs and OSC values exclusively in $avatarName', spec => {
    const [script] = generate(spec)
    const transitions = [...script.content.matchAll(/AddTransition\(machine, (\w+), ("ExpressionLock"|null)\);\n([\s\S]+?)\n        }/g)]
      .map(([, target, lock, code]) => ({
        target, lock,
        conditions: [...code.matchAll(/AnimatorConditionMode\.(Equals|NotEqual), (\d+), "(\w+)"/g)]
          .map(([, mode, threshold, parameter]) => ({ mode, threshold: Number(threshold), parameter })),
      }))
    expect(script.content).toContain('transition.AddCondition(AnimatorConditionMode.IfNot, 0, lockParam)')
    expect(script.content).toContain('transition.canTransitionToSelf = false;')
    for (const transition of transitions) {
      expect(transition.lock).toBe(spec.addExpressionLockToggle ? '"ExpressionLock"' : 'null')
    }

    function targets(left: number, right: number, test: number, locked = false) {
      const inputs: Record<string, number> = { GestureLeft: left, GestureRight: right, VRForge_FxTest: test }
      return transitions.filter(({ lock, conditions }) => (lock === 'null' || !locked)
        && conditions.every(({ mode, threshold, parameter }) => mode === 'Equals'
          ? inputs[parameter] === threshold : inputs[parameter] !== threshold)).map(({ target }) => target)
    }

    for (let right = 0; right <= 7; right++) {
      for (let left = 0; left <= 7; left++) {
        const hand = right > 0 ? 'Right' : 'Left'
        const index = spec.slots.findIndex(slot => slot.hand === hand && slot.gesture === (right || left))
        expect(targets(left, right, 0)).toEqual([right || left ? index < 0 ? 'unassigned' : `slot${index + 1}` : 'neutral'])
        for (let value = 1; value <= spec.slots.length; value++) {
          expect(targets(left, right, value)).toEqual([`slot${value}`])
        }
      }
    }
    if (spec.addExpressionLockToggle) {
      expect(targets(1, 0, 0, true)).toEqual([])
      expect(targets(0, 0, 0, true)).toEqual([])
      expect(targets(1, 1, 1, true)).toEqual([])
    }
  })

  it('keeps gesture-zero slots reachable by OSC without competing with Neutral', () => {
    const [script, , guide] = generate({ ...quest, slots: [{ ...quest.slots[0], gesture: 0 }] })
    const slotTransitions = [...script.content.matchAll(/AddTransition\(machine, slot1, null\);\n([^\n]+)/g)]
    expect(slotTransitions.map(([, condition]) => condition.trim())).toEqual([
      'transition.AddCondition(AnimatorConditionMode.Equals, 1, "VRForge_FxTest");',
    ])
    expect(guide.content).toContain('0 Neutral（OSC 専用）')
  })

  it.each([
    'GestureLeft', 'GestureRight', 'GestureLeftWeight', 'GestureRightWeight', 'Viseme', 'Voice',
    'VRMode', 'TrackingType', 'AFK', 'Seated', 'InStation', 'IsLocal', 'MuteSelf', 'Earmuffs',
    'VelocityX', 'VelocityY', 'VelocityZ', 'VelocityMagnitude', 'AngularY', 'Upright', 'Grounded',
    'IsOnFriendsList', 'ScaleModified', 'ScaleFactor', 'ScaleFactorInverse', 'EyeHeightAsMeters',
    'EyeHeightAsPercent', 'AvatarVersion', 'PreviewMode', 'IsAnimatorEnabled', 'UserEyeTracking',
    'UserFaceTracking', 'VRForge_FxTest',
  ])('rejects reserved lock parameter %s in both bundle and pad', name => {
    const spec = { ...basic, lockParamName: ` ${name} ` }
    expect(evaluate(spec).errors.join()).toContain('予約パラメータ名')
    expect(() => generate(spec)).toThrow(RangeError)
    expect(buildFxExpressionOscPad(spec).controls.map(control => control.paramName)).toEqual(['VRForge_FxTest'])
  })

  it('matches reserved names case-sensitively and only when the lock toggle is enabled', () => {
    expect(evaluate({ ...basic, lockParamName: 'gestureleft' }).errors).toEqual([])
    expect(evaluate({ ...quest, lockParamName: 'VRForge_FxTest' }).errors).toEqual([])
  })

  it.each(FX_EXPRESSION_PRESETS)('registers OSC as an unsynced Int in $avatarName', spec => {
    const [script, , guide] = generate(spec)
    expect(script.content).toContain('controller.AddParameter("VRForge_FxTest", AnimatorControllerParameterType.Int);')
    expect(script.content).toContain('name = "VRForge_FxTest", valueType = VRCExpressionParameters.ValueType.Int, defaultValue = 0f, saved = false, networkSynced = false')
    expect(script.content).toContain('AssetDatabase.CreateAsset(parameters,')
    if (spec.useModularAvatar) {
      expect(script.content).toContain('InstallModularAvatar(root, controller, parameters);')
      expect(script.content).toContain('SetMember(item, "localOnly", !parameter.networkSynced);')
    } else {
      expect(guide.content).toContain('生成した Expression Parameters を割り当てます')
    }
    expect(guide.content).toContain('GestureLeft / GestureRight は VRChat 仕様で読み取り専用')
    expect(guide.content).toContain('VRForge_FxTest（0 bit）')
    const [control] = buildFxExpressionOscPad(spec).controls
    const { payload } = buildOscControlPayload(control, spec.slots.length)
    expect(payload.address).toBe('/avatar/parameters/VRForge_FxTest')
    expect(payload.args).toEqual([{ type: 'int', value: spec.slots.length }])
  })

  it('identifies the writable OSC parameter in the FX editor', () => {
    const initial = useAppStore.getInitialState()
    const initialStudio = initial.studio
    try {
      initial.studio = { ...initialStudio, tab: 9, vrchatAssetMode: 10 }
      const html = renderToStaticMarkup(createElement(VrchatAssetStudioPanel))
      expect(html).toContain('GestureLeft / GestureRight は VRChat 仕様で読み取り専用')
      expect(html).toContain('<code>VRForge_FxTest</code>')
    } finally {
      initial.studio = initialStudio
    }
  })
})

describe('OSC pad and Studio integration', () => {
  it('offers one writable Int for all slots and an optional Bool lock', () => {
    const pad = buildFxExpressionOscPad(both)
    expect(pad.avatarName).toBe(both.avatarName)
    expect(pad.controls).toMatchObject([
      {
        paramName: 'VRForge_FxTest', paramType: 'Int', optionCount: 15, defaultValue: 0, value: 0,
        synced: false, address: '/avatar/parameters/VRForge_FxTest',
      },
      {
        paramName: 'ExpressionLock', paramType: 'Bool', optionCount: 2, defaultValue: 0, value: 0,
        synced: true, address: '/avatar/parameters/ExpressionLock',
      },
    ])
    expect(buildFxExpressionOscPad(quest).controls.map(control => control.paramName)).toEqual(['VRForge_FxTest'])
    const mixedHands: FxExpressionDesignSpec = {
      ...basic, slots: [basic.slots[0], { ...basic.slots[1], hand: 'Left' }],
    }
    expect(buildFxExpressionOscPad(mixedHands).controls).toMatchObject([
      { paramName: 'VRForge_FxTest', optionCount: 3 }, { paramName: 'ExpressionLock' },
    ])
    expect(buildFxExpressionOscPad({ ...basic, lockParamName: 'bad name' }).controls.map(control => control.paramName))
      .toEqual(['VRForge_FxTest'])
  })

  it('keeps every editor draft when opening OSC from the expression mode', () => {
    const initial = useAppStore.getInitialState()
    const initialStudio = initial.studio
    const app = useAppStore.getState()
    const previousStudio = app.studio
    const avatarDraft = { ...AVATAR_GIMMICK_PRESETS[0], avatarName: 'EditedGimmick' }
    const contactDraft = { ...CONTACT_DESIGN_PRESETS[0], avatarName: 'EditedContacts' }
    const fxDraft = { ...basic, avatarName: 'EditedFx' }
    try {
      app.setStudio({
        avatarGimmickDraft: avatarDraft, contactDesignDraft: contactDraft,
        fxExpressionDraft: fxDraft, tab: 9,
      })
      app.openVrchatAssetOsc(buildFxExpressionOscPad(fxDraft), { mode: 10, draft: fxDraft })
      expect(useAppStore.getState().studio).toMatchObject({ tab: 0, vrchatAssetMode: 10 })
      expect(useAppStore.getState().studio.avatarGimmickDraft).toBe(avatarDraft)
      expect(useAppStore.getState().studio.contactDesignDraft).toBe(contactDraft)
      expect(useAppStore.getState().studio.fxExpressionDraft).toBe(fxDraft)
      app.setStudio({ tab: 9 })
      initial.studio = useAppStore.getState().studio
      const html = renderToStaticMarkup(createElement(VrchatAssetStudioPanel))
      expect(html).toMatch(/<button[^>]+aria-pressed="true"[^>]*>表情・ハンドサイン<\/button>/)
      expect(html).toContain('EditedFx')
      expect(html).toContain('Write Defaults OFF')
      expect(html).toContain('管理 BlendShape')

      app.openVrchatAssetOsc(buildOscGimmickPad(avatarDraft), { mode: 1, draft: avatarDraft })
      expect(useAppStore.getState().studio.contactDesignDraft).toBe(contactDraft)
      expect(useAppStore.getState().studio.fxExpressionDraft).toBe(fxDraft)
      app.openVrchatAssetOsc(buildContactOscPad(contactDraft), { mode: 9, draft: contactDraft })
      expect(useAppStore.getState().studio.avatarGimmickDraft).toBe(avatarDraft)
      expect(useAppStore.getState().studio.fxExpressionDraft).toBe(fxDraft)
    } finally {
      initial.studio = initialStudio
      useAppStore.setState({ studio: previousStudio })
    }
  })

  it('renders the expression editor controls in the eleventh Studio mode', () => {
    const initial = useAppStore.getInitialState()
    const initialStudio = initial.studio
    try {
      initial.studio = { ...initialStudio, tab: 9, vrchatAssetMode: 10, fxExpressionDraft: undefined }
      const html = renderToStaticMarkup(createElement(VrchatAssetStudioPanel))
      expect(html).toMatch(/<button[^>]+aria-pressed="true"[^>]*>表情・ハンドサイン<\/button>/)
      for (const text of ['FX 表情・ハンドサイン', 'Write Defaults OFF', '管理 BlendShape', '同期ビット 1 / 256 bit',
        'OSC でテスト', '.unitypackage 保存', 'ZIP 保存', '_FxExpressionsSetup.cs', 'ExpressionLock']) {
        expect(html).toContain(text)
      }
    } finally {
      initial.studio = initialStudio
    }
  })
})
