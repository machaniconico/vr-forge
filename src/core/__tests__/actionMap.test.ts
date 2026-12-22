import { stripTypeScriptTypes } from 'node:module'
import { describe, expect, it } from 'vitest'
import {
  diagnoseActionMap, generateActionMapExport, presets, profileIds, profiles, type Action,
} from '../actionMap'

const move: Action = { name: 'Move', hand: 'left', slot: 'thumbstick', type: 'Vector2' }
const reload: Action = { name: 'Reload', hand: 'right', slot: 'secondary_button', type: 'Boolean' }
const actions = Object.values(presets).flatMap(p => p.actions)

describe('OpenXR compatibility', () => {
  it.each(profileIds)('checks each selected layout (%s)', id => {
    const issues = diagnoseActionMap([move, reload], [id])
    if (id === 'vive-wand') {
      expect(issues).toMatchObject([
        { index: 0, profile: id, kind: 'fallback', message: expect.stringContaining('トラックパッド') },
        { index: 1, profile: id, kind: 'unsupported', message: expect.stringContaining('メニュー') },
      ])
    } else expect(issues).toEqual([])
  })

  it('distinguishes hands and warns about duplicate bindings and mismatched types', () => {
    expect(diagnoseActionMap([move, { ...move, name: 'Turn', hand: 'right' }], [])).toEqual([])
    expect(diagnoseActionMap([move, { ...move, name: 'Bad', type: 'Pose' }], [])).toMatchObject([
      { kind: 'type' }, { kind: 'duplicate' },
    ])
    expect(diagnoseActionMap([{ ...reload, slot: 'menu' }], profileIds).map(i => i.profile))
      .toEqual(['quest-touch', 'index-knuckles', 'pico-4'])
    for (const preset of Object.values(presets)) expect(diagnoseActionMap(preset.actions, ['quest-touch'])).toEqual([])
    expect(diagnoseActionMap([], profileIds)).toEqual([])
  })
})

describe('action map exports', () => {
  it('produces Unity JSON with named references and handed controls', () => {
    const file = generateActionMapExport(actions, 'unity', 'Play')
    expect(file.filename).toBe('Play.inputactions')
    const [map] = JSON.parse(file.content).maps
    expect(map.actions).toHaveLength(actions.length)
    expect(map.bindings.map((b: { action: string }) => b.action)).toEqual(actions.map(a => a.name))
    expect(map.bindings).toContainEqual({ action: 'Move', path: '<XRController>{LeftHand}/primary2DAxis' })
    expect(map.bindings).toContainEqual({ action: 'Fire', path: '<XRController>{RightHand}/triggerPressed' })
  })

  it('references declared Godot resources and supported profile paths only', () => {
    const { content } = generateActionMapExport(actions, 'godot', 'Play')
    for (const type of ['OpenXRActionMap', 'OpenXRActionSet', 'OpenXRAction', 'OpenXRInteractionProfile', 'OpenXRIPBinding'])
      expect(content).toContain('type="' + type + '"')
    const ids = new Set([...content.matchAll(/id="(\w+)"/g)].map(m => m[1]))
    for (const ref of content.matchAll(/SubResource\("(\w+)"\)/g)) expect(ids.has(ref[1])).toBe(true)
    for (const profile of Object.values(profiles)) expect(content).toContain(profile.path)
    expect(content).toContain('/user/hand/right/output/haptic')
    expect(content).toContain('/user/hand/left/input/x/click')
    const vive = generateActionMapExport([move, reload], 'godot', 'Play', ['vive-wand']).content
    expect(vive).toContain('/user/hand/left/input/trackpad')
    expect(vive).not.toContain('/b/click')
    expect(vive).not.toContain('oculus')
  })

  it('includes Enhanced Input settings and typed action definitions', () => {
    const { filename, content } = generateActionMapExport(actions, 'unreal', 'Play')
    expect(filename).toBe('DefaultInput.ActionMap.snippet.ini')
    expect(content).toContain('[/Script/EnhancedInput.EnhancedInputDeveloperSettings]')
    expect(content).toContain('InputMappingContext="/Game/Input/IMC_Play.IMC_Play"')
    expect(content).toContain('IA_Move (ValueType=Axis2D)')
    expect(content).toContain('IA_Fire (ValueType=Boolean)')
    expect(content).toContain('MotionSource=RightAim')
  })

  it('executes the generated TypeScript against xr-standard gamepads', async () => {
    const { content } = generateActionMapExport(actions, 'webxr', 'Play')
    const url = 'data:text/javascript,' + encodeURIComponent(stripTypeScriptTypes(content))
    const { readPlay } = await import(/* @vite-ignore */ url)
    const gamepad = { mapping: 'xr-standard', axes: [0, 1, 0.2, -0.3], buttons: [{ pressed: true }, { value: 0.5 }] }
    expect(readPlay({ handedness: 'left', gamepad })).toMatchObject({ Move: [0.2, -0.3], Fire: undefined })
    expect(readPlay({ handedness: 'left', gamepad }, true).Move).toEqual([0, 1])
    expect(readPlay({ handedness: 'right', gamepad })).toMatchObject({ Fire: true, GrabRight: 0.5 })
    expect(readPlay({ handedness: 'left', gamepad: { mapping: '' } }).Move).toBeUndefined()
  })

  it.each(['unity', 'unreal', 'webxr', 'godot'] as const)('handles empty lists and unsafe names (%s)', engine => {
    const file = generateActionMapExport([], engine, '../"\n[];日本語')
    expect(file.filename).toMatch(/^[\w.]+$/)
    expect(file.content.toLowerCase()).toContain('forgexr')
    if (engine === 'unity') expect(JSON.parse(file.content).maps[0].actions).toEqual([])
    const dirty = generateActionMapExport([{ ...move, name: 'A"\n[Injected]' }, { ...reload, name: 'A_Injected' }], engine, 'NUL')
    expect(dirty.content).toContain('XR_NUL')
    expect(dirty.content).not.toContain('[Injected]')
    expect(dirty.content).toContain('A_Injected_2')
  })
})
