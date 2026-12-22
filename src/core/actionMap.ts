import type { GeneratedFile } from './generators'
import { safeName } from './safeName'

export const actionTypes = ['Boolean', 'Float', 'Vector2', 'Pose', 'Haptics'] as const
export type ActionType = typeof actionTypes[number]
export type Hand = 'left' | 'right'
export const slots = {
  trigger: { label: 'トリガー', type: 'Float', unity: 'trigger' },
  grip: { label: 'グリップ', type: 'Float', unity: 'grip' },
  thumbstick: { label: 'スティック', type: 'Vector2', unity: 'primary2DAxis' },
  thumbstick_click: { label: 'スティック押下', type: 'Boolean', unity: 'primary2DAxisClick' },
  primary_button: { label: 'A / X', type: 'Boolean', unity: 'primaryButton' },
  secondary_button: { label: 'B / Y', type: 'Boolean', unity: 'secondaryButton' },
  menu: { label: 'メニュー', type: 'Boolean', unity: 'menuButton' },
  aim_pose: { label: '照準姿勢', type: 'Pose', unity: 'pointer' },
  grip_pose: { label: 'グリップ姿勢', type: 'Pose', unity: 'devicePose' },
  haptic: { label: '振動出力', type: 'Haptics', unity: 'haptic' },
} as const
export type Slot = keyof typeof slots
export interface Action { name: string; type: ActionType; hand: Hand; slot: Slot }

interface ComponentPath {
  path: string
  fallback?: string
  leftOnly?: boolean
}
type Layout = Record<Slot, ComponentPath>
const touch: Layout = {
  trigger: { path: 'input/trigger/value' },
  grip: { path: 'input/squeeze/value' },
  thumbstick: { path: 'input/thumbstick' },
  thumbstick_click: { path: 'input/thumbstick/click' },
  primary_button: { path: 'input/{primary}/click' },
  secondary_button: { path: 'input/{secondary}/click' },
  menu: { path: 'input/menu/click', leftOnly: true },
  aim_pose: { path: 'input/aim/pose' },
  grip_pose: { path: 'input/grip/pose' },
  haptic: { path: 'output/haptic' },
}
const index: Layout = {
  ...touch,
  primary_button: { path: 'input/a/click' },
  secondary_button: { path: 'input/b/click' },
  menu: { path: '', fallback: 'B ボタンに変更してください' },
}
const wand: Layout = {
  ...touch,
  grip: { path: 'input/squeeze/click' },
  thumbstick: { path: 'input/trackpad', fallback: 'トラックパッドの座標を使います' },
  thumbstick_click: { path: 'input/trackpad/click', fallback: 'トラックパッドの押下を使います' },
  primary_button: { path: '', fallback: 'トリガー押下に変更してください' },
  secondary_button: { path: '', fallback: 'メニューまたはグリップ押下に変更してください' },
  menu: { path: 'input/menu/click' },
}
export const profiles = {
  'quest-touch': { name: 'Meta Quest Touch Plus', path: '/interaction_profiles/oculus/touch_controller', layout: touch },
  'index-knuckles': { name: 'Valve Index Controller', path: '/interaction_profiles/valve/index_controller', layout: index },
  'pico-4': { name: 'Pico 4 Controller', path: '/interaction_profiles/bytedance/pico4_controller', layout: touch },
  'vive-wand': { name: 'HTC Vive Controller', path: '/interaction_profiles/htc/vive_controller', layout: wand },
}
export type ProfileId = keyof typeof profiles
export const profileIds = Object.keys(profiles) as ProfileId[]

function component({ slot, hand, type }: Action, profile: ProfileId): ComponentPath {
  const input = profiles[profile].layout[slot]
  if (input.leftOnly && hand === 'right') return { path: '', fallback: '左手のメニューに変更してください' }
  if (profile === 'vive-wand' && slot === 'grip' && type === 'Float')
    return { ...input, fallback: '押下の 0 / 1 のみです。Boolean を推奨します' }
  if (slot === 'grip' && type === 'Boolean' && profile === 'pico-4') return { path: 'input/squeeze/click' }
  if (slot === 'trigger' && type === 'Boolean' && profile !== 'quest-touch')
    return { path: 'input/trigger/click' }
  return { ...input, path: input.path.replace('{primary}', hand === 'left' ? 'x' : 'a')
    .replace('{secondary}', hand === 'left' ? 'y' : 'b') }
}

const bind = (name: string, hand: Hand, slot: Slot, type: ActionType = slots[slot].type): Action =>
  ({ name, hand, slot, type })

export const presets = {
  'locomotion-grab': { label: '標準移動＆掴み', actions: [
    bind('Move', 'left', 'thumbstick'), bind('Turn', 'right', 'thumbstick'),
    bind('GrabLeft', 'left', 'grip'), bind('GrabRight', 'right', 'grip'),
  ] },
  shooter: { label: 'シューター', actions: [
    bind('Fire', 'right', 'trigger', 'Boolean'), bind('Aim', 'right', 'aim_pose'),
    bind('Reload', 'right', 'secondary_button'), bind('Recoil', 'right', 'haptic'),
  ] },
  social: { label: 'ソーシャル＆アバター', actions: [
    bind('Wave', 'left', 'primary_button'), bind('Mute', 'right', 'secondary_button'),
    bind('LeftHand', 'left', 'grip_pose'), bind('RightHand', 'right', 'grip_pose'),
  ] },
  'ui-pointer': { label: 'UI ポインター', actions: [
    bind('Point', 'right', 'aim_pose'), bind('Select', 'right', 'trigger', 'Boolean'),
    bind('Back', 'left', 'menu'), bind('Feedback', 'right', 'haptic'),
  ] },
}
export type PresetId = keyof typeof presets

interface Diagnostic {
  kind: 'duplicate' | 'type' | 'fallback' | 'unsupported' | 'name'
  index: number
  profile?: ProfileId
  message: string
}

export function diagnoseActionMap(actions: readonly Action[], targetProfiles: readonly ProfileId[]) {
  const issues: Diagnostic[] = []
  const used = new Map<string, string>()
  const names = new Set<string>()
  actions.forEach((action, index) => {
    const { name, hand, slot, type } = action
    const key = hand + '/' + slot
    const expected = slots[slot].type
    if (expected !== type && !(expected === 'Float' && type === 'Boolean'))
      issues.push({ index, kind: 'type', message: slots[slot].label + ' の型は ' + expected + ' に変更してください' })
    if (used.has(key)) issues.push({ index, kind: 'duplicate', message: used.get(key) + ' と割り当てが重複しています' })
    used.set(key, name)
    const id = safeName(name).toLowerCase()
    if (names.has(id) || !name.trim())
      issues.push({ index, kind: 'name', message: '出力名が空または重複しています。別の名前を入力してください' })
    names.add(id)
    for (const profile of targetProfiles) {
      const { path, fallback } = component(action, profile)
      if (fallback) issues.push({ index, profile, kind: path ? 'fallback' : 'unsupported',
        message: profiles[profile].name + ' の' + slots[slot].label + (path ? 'は代替入力です。' : 'は非対応です。') + fallback })
    }
  })
  return issues
}

function unity(actions: Action[], name: string) {
  const entries = actions.map(({ name, type }) => ({
    name, type: type === 'Boolean' ? 'Button' : type === 'Haptics' ? 'PassThrough' : 'Value',
    expectedControlType: { Boolean: 'Button', Float: 'Axis', Vector2: 'Vector2', Pose: 'Pose', Haptics: 'Haptic' }[type],
  }))
  const bindings = actions.map(({ name, hand, slot, type }) => {
    const control = slots[slot].unity + (type === 'Boolean' && slots[slot].type === 'Float' ? 'Pressed' : '')
    return { action: name, path: '<XRController>{' + (hand === 'left' ? 'LeftHand' : 'RightHand') + '}/' + control }
  })
  return JSON.stringify({ name, maps: [{ name, actions: entries, bindings }], controlSchemes: [] }, null, 2)
}

const godotTypes: Record<ActionType, number> = { Boolean: 0, Float: 1, Vector2: 2, Pose: 3, Haptics: 4 }

function godot(actions: Action[], name: string, targets: readonly ProfileId[]) {
  const resources: string[] = []
  function add(type: string, fields: string[]) {
    const id = type + '_' + resources.length
    resources.push(['[sub_resource type="' + type + '" id="' + id + '"]', ...fields].join('\n'))
    return 'SubResource("' + id + '")'
  }
  const refs = actions.map(action => add('OpenXRAction', [
    'resource_name = "' + action.name.toLowerCase() + '"',
    'localized_name = "' + action.name + '"',
    'action_type = ' + godotTypes[action.type],
    'toplevel_paths = PackedStringArray("/user/hand/' + action.hand + '")',
  ]))
  const set = add('OpenXRActionSet', [
    'resource_name = "' + name.toLowerCase() + '"', 'localized_name = "' + name + '"',
    'actions = [' + refs.join(', ') + ']',
  ])
  const interactions = targets.map(profile => {
    const bindings = actions.flatMap((action, i) => {
      const { path } = component(action, profile)
      return path ? [add('OpenXRIPBinding', [
        'action = ' + refs[i], 'binding_path = "/user/hand/' + action.hand + '/' + path + '"',
      ])] : []
    })
    return add('OpenXRInteractionProfile', [
      'interaction_profile_path = "' + profiles[profile].path + '"', 'bindings = [' + bindings.join(', ') + ']',
    ])
  })
  return ['[gd_resource type="OpenXRActionMap" format=3]', ...resources,
    '[resource]\naction_sets = [' + set + ']\ninteraction_profiles = [' + interactions.join(', ') + ']'].join('\n\n')
}

function unreal(actions: Action[], name: string, targets: readonly ProfileId[]) {
  const context = 'IMC_' + name
  const lines = [
    '[/Script/Engine.InputSettings]',
    'DefaultPlayerInputClass=/Script/EnhancedInput.EnhancedPlayerInput',
    'DefaultInputComponentClass=/Script/EnhancedInput.EnhancedInputComponent',
    '',
    '[/Script/EnhancedInput.EnhancedInputDeveloperSettings]',
    'bEnableDefaultMappingContexts=True',
    '+DefaultMappingContexts=(InputMappingContext="/Game/Input/' + context + '.' + context + '",Priority=0,bAddImmediately=True)',
    '',
    '; Create these Input Action assets and bind the listed OpenXR controls in ' + context + '.',
  ]
  for (const action of actions) {
    const { type, name, hand, slot } = action
    if (type === 'Pose') {
      lines.push('; ' + name + ' = MotionControllerComponent MotionSource=' +
        (hand === 'left' ? 'Left' : 'Right') + (slot === 'aim_pose' ? 'Aim' : 'Grip'))
    } else if (type === 'Haptics') {
      lines.push('; ' + name + ' = PlayHapticEffect Hand=' + hand)
    } else {
      const valueType = { Boolean: 'Boolean', Float: 'Axis1D', Vector2: 'Axis2D' }[type]
      lines.push('; IA_' + name + ' (ValueType=' + valueType + ')')
    }
    for (const profile of targets) {
      const { path } = component(action, profile)
      if (path) lines.push(';   ' + profiles[profile].name + ' /user/hand/' + hand + '/' + path)
    }
  }
  return lines.join('\n')
}

function webxr(actions: Action[], name: string) {
  const buttons = { trigger: 0, grip: 1, thumbstick_click: 3, primary_button: 4, secondary_button: 5 }
  const fields = actions.map(({ name, slot, hand, type }) => {
    let read: string
    switch (slot) {
      case 'thumbstick': read = 'pad ? [pad.axes[offset] ?? 0, pad.axes[offset + 1] ?? 0] : undefined'; break
      case 'aim_pose': read = 'source.targetRaySpace'; break
      case 'grip_pose': read = 'source.gripSpace'; break
      case 'haptic': read = 'pad?.hapticActuators?.[0] ?? pad?.vibrationActuator'; break
      case 'menu': read = 'undefined'; break
      default: {
        const index = slot === 'thumbstick_click' ? 'trackpad ? 2 : 3' : buttons[slot]
        read = 'pad?.buttons[' + index + ']?.' + (type === 'Float' ? 'value' : 'pressed')
      }
    }
    return '    ' + name + ': source.handedness === "' + hand + '" ? ' + read + ' : undefined,'
  })
  const usesAxes = actions.some(a => a.slot === 'thumbstick')
  const usesTrackpad = usesAxes || actions.some(a => a.slot === 'thumbstick_click')
  const usesPad = actions.some(a => !['aim_pose', 'grip_pose', 'menu'].includes(a.slot))
  const trackpad = usesTrackpad ? ', trackpad = source.profiles?.includes("htc-vive") ?? false' : ''
  const setup = [
    usesPad && '  const pad = source.gamepad?.mapping === "xr-standard" ? source.gamepad : undefined',
    usesAxes && '  const offset = trackpad ? 0 : 2',
  ].filter(Boolean).join('\n')
  return `// xr-standard: buttons 4/5 are profile-specific. Menu may be reserved by the runtime.
// Resolve pose spaces with XRFrame.getPose. Haptics expose the actuator for output.
type Source<Space> = {
  handedness: string
  profiles?: readonly string[]
  gamepad?: (Gamepad & { readonly hapticActuators?: readonly GamepadHapticActuator[] }) | null
  targetRaySpace?: Space
  gripSpace?: Space
}

export function read${name}<Space>(${actions.length ? 'source' : '_source'}: Source<Space>${trackpad}) {
${setup}
  return {
${fields.join('\n')}
  } as const
}`
}

export const engines = { unity: 'Unity', godot: 'Godot 4', unreal: 'Unreal Engine 5', webxr: 'WebXR' }
export type Engine = keyof typeof engines

export function generateActionMapExport(actions: readonly Action[], engine: Engine, mapName: string,
  targets: readonly ProfileId[] = profileIds): GeneratedFile {
  const name = safeName(mapName)
  const used = new Set<string>()
  const normalized = actions.map(action => {
    const base = safeName(action.name)
    let id = base
    for (let i = 2; used.has(id.toLowerCase()); i++) id = base + '_' + i
    used.add(id.toLowerCase())
    return { ...action, name: id }
  })
  switch (engine) {
    case 'unity': return { filename: name + '.inputactions', language: 'json', content: unity(normalized, name) + '\n' }
    case 'godot': return { filename: 'openxr_action_map.tres', language: 'ini', content: godot(normalized, name, targets) + '\n' }
    case 'unreal': return { filename: 'DefaultInput.ActionMap.snippet.ini', language: 'ini', content: unreal(normalized, name, targets) + '\n' }
    case 'webxr': return { filename: name + '.ts', language: 'typescript', content: webxr(normalized, name) + '\n' }
  }
}
