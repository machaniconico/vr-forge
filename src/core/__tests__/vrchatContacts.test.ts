import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { VrchatAssetStudioPanel } from '../../features/studio/VrchatAssetStudioPanel'
import { useAppStore } from '../../store/useAppStore'
import { buildUnityDeployFiles, unityEntry } from '../unityDirectDeploy'
import { buildUnityPackage } from '../unityPackage'
import { AVATAR_GIMMICK_PRESETS } from '../vrchatAvatarGimmick'
import { buildOscGimmickPad } from '../vrchatOscPad'
import {
  buildContactOscPad, CONTACT_DESIGN_PRESETS, evaluateContactDesign as evaluate,
  generateContactDesignBundle as generate, VRCHAT_STANDARD_CONTACT_TAGS, type ContactDesignSpec,
} from '../vrchatContacts'

const quest = CONTACT_DESIGN_PRESETS[2]
const sender = quest.senders[0]
const collider = quest.colliders[0]
const receiver = quest.receivers[0]

function contacts(count: number): ContactDesignSpec {
  return {
    ...quest, receivers: [],
    senders: Array.from({ length: count }, (_, i) => ({ ...sender, id: 's' + i })),
    colliders: [],
  }
}
function colliders(count: number): ContactDesignSpec {
  return {
    ...quest, receivers: [], senders: [],
    colliders: Array.from({ length: count }, (_, i) => ({ ...collider, id: 'c' + i })),
  }
}
function receivers(type: 'Constant' | 'OnEnter' | 'Proximity', synced: boolean): ContactDesignSpec['receivers'] {
  return [{ ...receiver, id: 'r', label: type, paramName: 'P_' + type, receiverType: type, synced }]
}

describe('presets and bundles', () => {
  it('exports three named presets and generates matching script, manifest and guide for each', () => {
    expect(CONTACT_DESIGN_PRESETS.map(p => p.avatarName)).toEqual([
      'なでなで＆ほっぺツン（定番）',
      'ハイタッチ＆握手ギミック',
      'Quest 軽量プリセット（Good 圏内）',
    ])
    expect(VRCHAT_STANDARD_CONTACT_TAGS).toContain('Head')
    expect(VRCHAT_STANDARD_CONTACT_TAGS).toContain('Hand')
    expect(VRCHAT_STANDARD_CONTACT_TAGS).toContain('Cheek')
    expect(new Set(VRCHAT_STANDARD_CONTACT_TAGS).size).toBe(VRCHAT_STANDARD_CONTACT_TAGS.length)
    for (const spec of CONTACT_DESIGN_PRESETS) {
      const report = evaluate(spec)
      expect(report).toMatchObject({ errors: [], warnings: [], status: 'ok', pcRank: 'Excellent', questRank: 'Good' })
      const files = generate(spec)
      expect(files).toHaveLength(3)
      const [script, manifest, readme] = files
      expect(script.filename).toMatch(/^VRForge_.+_ContactSetup\.cs$/)
      const className = script.content.match(/public static class (VRForge_[A-Za-z_]\w*_ContactSetup)\n/)?.[1]
      expect(script.filename).toBe(className + '.cs')
      expect(script.content).toMatch(/^#if UNITY_EDITOR/)
      for (const key of ['VRCContactReceiver', 'VRCContactSender', 'VRCPhysBoneCollider', 'AddReceiver',
        'AddSender', 'AddCollider', 'Tools/VR Forge/', 'Undo.AddComponent']) {
        expect(script.content).toContain(key)
      }
      expect(manifest.filename).toMatch(/_Contacts\.json$/)
      expect(JSON.parse(manifest.content)).toMatchObject({
        ...spec, syncedBits: report.syncedBits, limitBits: 256, pcRank: report.pcRank, questRank: report.questRank,
      })
      expect(readme.filename).toMatch(/^README_.+_Contacts\.md$/)
      for (const text of ['VRChat Contact', 'Receiver', 'Sender', 'PhysBoneCollider', 'Collision Tags',
        'Build & Test']) {
        expect(readme.content).toContain(text)
      }
      if (spec.useModularAvatar) {
        expect(script.content).toContain('nadena.dev.modular_avatar.core.ModularAvatarParameters')
        expect(script.content).toContain('AppDomain.CurrentDomain.GetAssemblies()')
        expect(script.content).toContain('MA Parameters')
        expect(script.content).toMatch(/"localOnly"/)
        expect(readme.content).toContain('MA Parameters')
      } else {
        expect(script.content).not.toContain('nadena.dev')
        expect(readme.content).toContain('SDK3')
      }
    }
  })

  it('routes the ContactSetup script under Editor for ZIP, package and direct deploy', () => {
    const files = generate(quest)
    const entries = files.map(f => ({ relativePath: f.filename, content: f.content }))
    const routed = entries.map(unityEntry)
    expect(routed[0].relativePath).toBe('Editor/' + files[0].filename)
    expect(routed.slice(1)).toEqual(entries.slice(1))
    const rootFolder = 'Assets/VRForge/Contacts/Test'
    const path = rootFolder + '/' + routed[0].relativePath
    expect(buildUnityPackage(routed, { rootFolder }).manifest.map(e => e.assetPath)).toContain(path)
    expect(buildUnityDeployFiles(entries, rootFolder).map(e => e.relativePath)).toContain(path)
  })
})

describe('performance rank and sync budget', () => {
  it('grades PC and Quest contact boundaries and uses the harsher of contact and collider ranks', () => {
    const pcBoundaries = [[0, 'Excellent'], [8, 'Excellent'], [9, 'Good'], [16, 'Good'],
      [17, 'Medium'], [24, 'Medium'], [25, 'Poor'], [32, 'Poor'], [33, 'Very Poor']] as const
    for (const [count, rank] of pcBoundaries) {
      const report = evaluate(contacts(count))
      expect(report.contactCount).toBe(count)
      expect(report.pcContactRank).toBe(rank)
      expect(report.pcRank).toBe(rank)
    }
    const questColliderBoundaries = [[0, 'Excellent'], [1, 'Good'], [4, 'Good'], [5, 'Medium'],
      [8, 'Medium'], [9, 'Poor'], [16, 'Poor'], [17, 'Very Poor']] as const
    const questContactBoundaries = [[0, 'Excellent'], [1, 'Excellent'], [2, 'Excellent'], [3, 'Good'], [4, 'Good'], [5, 'Medium'],
      [8, 'Medium'], [9, 'Poor'], [16, 'Poor'], [17, 'Very Poor']] as const
    for (const [count, rank] of questContactBoundaries) {
      const report = evaluate(contacts(count))
      expect(report.questContactRank).toBe(rank)
      expect(report.questRank).toBe(rank)
    }
    const pcColliderBoundaries = [[0, 'Excellent'], [4, 'Excellent'], [5, 'Good'], [8, 'Good'],
      [9, 'Medium'], [16, 'Medium'], [17, 'Poor'], [32, 'Poor'], [33, 'Very Poor']] as const
    for (const [count, rank] of pcColliderBoundaries) {
      const report = evaluate(colliders(count))
      expect(report.colliderCount).toBe(count)
      expect(report.pcColliderRank).toBe(rank)
      expect(report.pcRank).toBe(rank)
    }
    for (const [count, rank] of questColliderBoundaries) {
      const report = evaluate(colliders(count))
      expect(report.questColliderRank).toBe(rank)
      expect(report.questRank).toBe(rank)
    }
    const mixed = evaluate({ ...contacts(8), colliders: colliders(5).colliders })
    expect(mixed).toMatchObject({
      pcContactRank: 'Excellent', pcColliderRank: 'Good', pcRank: 'Good',
      questContactRank: 'Medium', questColliderRank: 'Medium', questRank: 'Medium',
    })
    const questCol = evaluate({ ...contacts(4), colliders: colliders(5).colliders })
    expect(questCol).toMatchObject({ questContactRank: 'Good', questColliderRank: 'Medium', questRank: 'Medium' })
  })

  it('counts Local Only senders towards the total but excludes them from both ranks', () => {
    const spec = contacts(2)
    const local = Array.from({ length: 7 }, (_, i) => ({ ...sender, id: 'local' + i, localOnly: true }))
    expect(evaluate({ ...spec, senders: [...spec.senders, ...local] })).toMatchObject({
      contactCount: 9, senderCount: 9, rankedContactCount: 2, pcContactRank: 'Excellent', questContactRank: 'Excellent',
    })
  })

  it('excludes Local Only receivers from rank and exports the total and ranked counts', () => {
    const spec = { ...contacts(4), receivers: [{ ...receiver, localOnly: true }] }
    expect(evaluate(spec)).toMatchObject({ contactCount: 5, rankedContactCount: 4, questContactRank: 'Good' })
    expect(evaluate({ ...spec, senders: [] })).toMatchObject({
      contactCount: 1, rankedContactCount: 0, pcContactRank: 'Excellent', questContactRank: 'Excellent',
    })
    const [, manifest, readme] = generate(spec)
    expect(JSON.parse(manifest.content)).toMatchObject({ contactCount: 5, rankedContactCount: 4 })
    expect(readme.content).toContain('Contact 総数は 5 件（ランク対象 4 件）')
  })

  it('keeps Local Only receivers out of the sync budget and registers them as local in MA', () => {
    const spec: ContactDesignSpec = {
      ...quest, useModularAvatar: true,
      receivers: [
        { ...receiver, paramName: 'LocalProx', receiverType: 'Proximity', localOnly: true, synced: true },
        { ...receiver, id: 'network', paramName: 'Network', localOnly: false, synced: true },
      ],
    }
    const report = evaluate(spec)
    expect(report).toMatchObject({ syncedBits: 1, remainingBits: 255, status: 'warn', errors: [] })
    expect(report.warnings).toEqual([expect.stringContaining('localOnly と synced')])
    const [script] = generate(spec)
    expect(script.content).toContain('AddParameter(list, itemType, "LocalProx", "Float", 0f, false, true);')
    expect(script.content).toContain('AddParameter(list, itemType, "Network", "Bool", 0f, false, false);')
    expect(buildContactOscPad(spec).controls.map(control => control.synced)).toEqual([false, true])
  })

  it('counts synced receivers only with Bool 1 bit and Proximity 8 bits', () => {
    expect(evaluate({ ...quest, senders: [], colliders: [], receivers: receivers('Constant', true) }).syncedBits).toBe(1)
    expect(evaluate({ ...quest, senders: [], colliders: [], receivers: receivers('OnEnter', true) }).syncedBits).toBe(1)
    expect(evaluate({ ...quest, senders: [], colliders: [], receivers: receivers('Proximity', true) }).syncedBits).toBe(8)
    expect(evaluate({ ...quest, senders: [], colliders: [], receivers: receivers('Constant', false) }).syncedBits).toBe(0)
    expect(evaluate({ ...quest, senders: [], colliders: [], receivers: receivers('Proximity', false) }).syncedBits).toBe(0)
    const mixed = evaluate({
      ...quest,
      receivers: [
        { ...receiver, id: 'a', paramName: 'A', receiverType: 'Proximity', synced: true },
        { ...receiver, id: 'b', paramName: 'B', receiverType: 'OnEnter', synced: true },
        { ...receiver, id: 'c', paramName: 'C', receiverType: 'Constant', synced: false },
      ],
    })
    expect(mixed.syncedBits).toBe(9)
    expect(mixed.remainingBits).toBe(247)
  })

  it('allows exactly 256 bits and rejects anything above', () => {
    const proxy = (count: number) => Array.from({ length: count }, (_, i) => ({
      ...receiver, id: 'p' + i, paramName: 'P' + i, receiverType: 'Proximity' as const, synced: true,
    }))
    expect(evaluate({ ...quest, receivers: proxy(32) })).toMatchObject({ syncedBits: 256, status: 'ok', errors: [] })
    expect(() => generate({ ...quest, receivers: proxy(32) })).not.toThrow()
    const excess = evaluate({ ...quest, receivers: [...proxy(32), { ...receiver, id: 'extra', paramName: 'Extra', receiverType: 'OnEnter', synced: true }] })
    expect(excess).toMatchObject({ syncedBits: 257, status: 'over', limitBits: 256, remainingBits: -1 })
    expect(excess.errors.join(' ')).toContain('256')
    expect(() => generate({ ...quest, receivers: [...proxy(32), { ...receiver, paramName: 'Extra' }] })).toThrow(RangeError)
  })
})

describe('validation', () => {
  it('limits only Contact capsules to 6 m in height', () => {
    const capsules = (height: number): ContactDesignSpec => ({
      ...quest,
      receivers: [{ ...receiver, shape: 'Capsule', height }],
      senders: [{ ...sender, shape: 'Capsule', height }],
      colliders: [{ ...collider, shape: 'Capsule', height: 7 }],
    })
    expect(evaluate(capsules(6)).errors).toEqual([])
    expect(evaluate(capsules(6.001)).errors).toEqual([
      expect.stringMatching(/Receiver 1.*height.*6 m/), expect.stringMatching(/Sender 1.*height.*6 m/),
    ])
    expect(evaluate({
      ...quest, receivers: [{ ...receiver, shape: 'Sphere', height: 7 }],
      senders: [{ ...sender, shape: 'Sphere', height: 7 }],
    }).errors).toEqual([])
  })

  it('rejects radii that round to zero as C# floats', () => {
    const withRadius = (radius: number) => ({
      ...quest, receivers: [{ ...receiver, radius }], senders: [{ ...sender, radius }], colliders: [{ ...collider, radius }],
    })
    expect(evaluate(withRadius(1e-45)).errors).toEqual([])
    const errors = evaluate(withRadius(1e-50)).errors
    for (const field of ['Receiver', 'Sender', 'Collider'])
      expect(errors).toContainEqual(expect.stringMatching(new RegExp(field + ' 1.*radius')))
  })

  it('enforces the 16-tag and 3m radius limits for receivers and senders', () => {
    const collisionTags = Array.from({ length: 16 }, (_, i) => 'Tag' + i)
    const valid = {
      ...quest,
      receivers: [{ ...receiver, radius: 3, collisionTags }],
      senders: [{ ...sender, radius: 3, collisionTags }],
      colliders: [{ ...collider, radius: 4 }],
    }
    expect(evaluate(valid).errors).toEqual([])
    expect(() => generate(valid)).not.toThrow()
    const excess = {
      ...valid,
      receivers: [{ ...valid.receivers[0], radius: 3.001, collisionTags: [...collisionTags, 'Extra'] }],
      senders: [{ ...valid.senders[0], radius: 3.001, collisionTags: [...collisionTags, 'Extra'] }],
    }
    expect(evaluate(excess).errors).toEqual([
      expect.stringMatching(/Receiver 1.*collisionTags.*16/), expect.stringMatching(/Receiver 1.*radius.*3 m/),
      expect.stringMatching(/Sender 1.*collisionTags.*16/), expect.stringMatching(/Sender 1.*radius.*3 m/),
    ])
    expect(() => generate(excess)).toThrow(RangeError)
  })

  it('enforces the 256-contact limit using the total including Local Only receivers', () => {
    const spec = { ...contacts(255), receivers: [{ ...receiver, localOnly: true, synced: false }] }
    expect(evaluate(spec)).toMatchObject({ contactCount: 256, rankedContactCount: 255, errors: [] })
    expect(() => generate(spec)).not.toThrow()
    const excess = { ...spec, senders: contacts(256).senders }
    expect(evaluate(excess)).toMatchObject({ contactCount: 257, rankedContactCount: 256 })
    expect(() => generate(excess)).toThrow(/Contact 総数.*256/)
  })

  it.each([1e39, -1e39, NaN, Infinity, -Infinity])('rejects %s in every generated float field', value => {
    const geometry = { radius: value, height: value, position: { x: value, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: value } }
    const spec = {
      ...quest,
      receivers: [{ ...receiver, ...geometry, minVelocity: value }],
      senders: [{ ...sender, ...geometry }],
      colliders: [{ ...collider, ...geometry }],
    }
    const errors = evaluate(spec).errors
    for (const kind of ['Receiver', 'Sender', 'Collider']) {
      for (const field of ['radius', 'height', 'position', 'rotation'])
        expect(errors).toContainEqual(expect.stringContaining(`${kind} 1 の ${field}`))
    }
    expect(errors).toContainEqual(expect.stringContaining('Receiver 1 の minVelocity'))
    expect(() => generate(spec)).toThrow(RangeError)
  })

  it('accepts finite C# float values at the limit and valid collider shapes', () => {
    const spec: ContactDesignSpec = {
      ...quest,
      colliders: [{ ...collider, shape: 'Plane', position: { x: -3.4e38, y: 3.4e38, z: 0 } }],
    }
    expect(evaluate(spec).errors).toEqual([])
    expect(generate(spec)[0].content).toContain('new Vector3(-3.4e+38f, 3.4e+38f, 0f)')
  })

  it('rejects invalid enum tokens before generating C#', () => {
    const spec: ContactDesignSpec = {
      ...quest,
      receivers: [{ ...receiver, shape: 'Plane' as typeof receiver.shape, receiverType: 'Unknown' as typeof receiver.receiverType }],
      senders: [{ ...sender, shape: 'Unknown' as typeof sender.shape }],
      colliders: [{ ...collider, shape: 'Unknown' as typeof collider.shape }],
    }
    expect(evaluate(spec).errors).toEqual([
      expect.stringContaining('Receiver 1 の shape'), expect.stringContaining('Receiver 1 の receiverType'),
      expect.stringContaining('Sender 1 の shape'), expect.stringContaining('Collider 1 の shape'),
    ])
    expect(() => generate(spec)).toThrow(RangeError)
  })

  it('reports empty avatar name, collision tags, invalid and duplicate parameter names', () => {
    expect(evaluate({ ...quest, avatarName: '   ' }).errors.join()).toContain('アバター名')
    expect(evaluate({ ...quest, receivers: [{ ...receiver, collisionTags: [] }] }).errors.join()).toContain('collisionTags')
    expect(evaluate({ ...quest, receivers: [{ ...receiver, collisionTags: ['  '] }] }).errors.join()).toContain('collisionTags')
    expect(evaluate({ ...quest, senders: [{ ...sender, collisionTags: [] }] }).errors.join()).toContain('collisionTags')
    for (const paramName of ['', 'a b', 'a\u3000b', 'a\nb', 'a\u0001', 'a\u200b']) {
      expect(evaluate({ ...quest, receivers: [{ ...receiver, paramName }] }).errors.length).toBeGreaterThan(0)
      expect(() => generate({ ...quest, receivers: [{ ...receiver, paramName }] })).toThrow(RangeError)
    }
    const duplicate = evaluate({
      ...quest,
      receivers: [
        { ...receiver, id: 'a', paramName: 'Same' },
        { ...receiver, id: 'b', paramName: 'Same' },
      ],
    })
    expect(duplicate.errors.join()).toContain('重複')
  })

  it('reports radius, capsule height and minVelocity bounds for finite numbers', () => {
    for (const radius of [0, -0.1, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      expect(evaluate({ ...quest, receivers: [{ ...receiver, radius }] }).errors.join()).toContain('radius')
      expect(evaluate({ ...quest, senders: [{ ...sender, radius }] }).errors.join()).toContain('radius')
      expect(evaluate({ ...quest, colliders: [{ ...collider, radius }] }).errors.join()).toContain('radius')
    }
    for (const height of [-0.01, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(evaluate({ ...quest, receivers: [{ ...receiver, shape: 'Capsule', height }] }).errors.join()).toContain('height')
      expect(evaluate({ ...quest, senders: [{ ...sender, shape: 'Capsule', height }] }).errors.join()).toContain('height')
      expect(evaluate({ ...quest, colliders: [{ ...collider, shape: 'Capsule', height }] }).errors.join()).toContain('height')
    }
    expect(evaluate({ ...quest, receivers: [{ ...receiver, shape: 'Sphere', height: -1 }] }).errors).toEqual([])
    expect(evaluate({ ...quest, senders: [{ ...sender, shape: 'Sphere', height: -1 }] }).errors).toEqual([])
    expect(evaluate({ ...quest, colliders: [{ ...collider, shape: 'Plane', height: -1 }] }).errors).toEqual([])
    expect(evaluate({ ...quest, receivers: [{ ...receiver, shape: 'Capsule', height: 0 }] }).errors).toEqual([])
    for (const minVelocity of [-0.1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(evaluate({ ...quest, receivers: [{ ...receiver, minVelocity }] }).errors.join()).toContain('minVelocity')
    }
  })

  it('warns when localOnly and synced are both enabled without blocking generation', () => {
    const spec = { ...quest, receivers: [{ ...receiver, localOnly: true, synced: true }] }
    const report = evaluate(spec)
    expect(report.errors).toEqual([])
    expect(report.status).toBe('warn')
    expect(report.warnings.join()).toContain('localOnly')
    expect(() => generate(spec)).not.toThrow()
  })
})

describe('generated code and OSC pad', () => {
  it('sets allowSelf and allowOthers only on the Receiver', () => {
    const [script] = generate(quest)
    expect(script.content).toContain('receiver.allowSelf = true;')
    expect(script.content).toContain('receiver.allowOthers = true;')
    const senderBody = script.content.match(/static int AddSender\([^]*?\n    }/)?.[0]
    expect(senderBody).toContain('Undo.AddComponent<VRCContactSender>')
    expect(senderBody).not.toMatch(/allowSelf|allowOthers/)
  })
  it('escapes quotes, newlines, backslashes and Unicode line separators with quoteCSharp', () => {
    const files = generate({
      ...quest,
      receivers: [{
        ...receiver, label: '帽子"\n夏', paramName: 'なで_夏', targetPath: '頭\\帽子\u2028夏',
        collisionTags: ['タグ"\n夏', '改行\u2029夏'],
      }],
      senders: [{ ...sender, label: '手"\u0085夏', targetPath: '右\\手\u2028夏', collisionTags: ['Hand"\n夏'] }],
    })
    const script = files[0].content
    expect(script).toMatch(/public static class VRForge_[A-Za-z0-9_]+_ContactSetup\n/)
    expect(script).toContain('帽子\\"\\n夏')
    expect(script).toContain('頭\\\\帽子\\u2028夏')
    expect(script).toContain('タグ\\"\\n夏')
    expect(script).toContain('改行\\u2029夏')
    expect(script).toContain('なで_夏')
    expect(script).toContain('手\\"\\u0085夏')
    expect(script).toContain('右\\\\手\\u2028夏')
    expect(script).not.toContain('\u2028')
    expect(script).not.toContain('\u2029')
    const manifest = JSON.parse(files[1].content)
    expect(manifest.receivers[0].label).toBe('帽子"\n夏')
    expect(manifest.receivers[0].targetPath).toBe('頭\\帽子\u2028夏')
  })

  it('converts receivers to Bool and Float OSC controls and excludes forbidden names', () => {
    const valid = [
      { ...receiver, id: 'c', label: '定数', paramName: 'ConstOn', receiverType: 'Constant' as const, synced: true },
      { ...receiver, id: 'e', label: '入る', paramName: 'EnterOn', receiverType: 'OnEnter' as const, synced: true },
      { ...receiver, id: 'p', label: '', paramName: 'Prox', receiverType: 'Proximity' as const, synced: false },
      { ...receiver, id: 'u', label: 'なでなで', paramName: 'なでなで', receiverType: 'Constant' as const, synced: false },
    ]
    const forbidden = ['A/B', 'A#B', 'A*B', 'A?B', 'A[B', 'A]B', 'A{B', 'A}B', 'A,B', 'A B', 'A\nB', '']
    const pad = buildContactOscPad({
      ...quest,
      receivers: [
        ...valid,
        ...forbidden.map((paramName, i) => ({ ...receiver, id: 'bad' + i, paramName, synced: false })),
      ],
    })
    expect(pad.avatarName).toBe(quest.avatarName)
    expect(pad.controls).toHaveLength(valid.length)
    expect(pad.controls).toMatchObject([
      { id: 'c', menuLabel: '定数', paramName: 'ConstOn', paramType: 'Bool', kind: 'toggle', optionCount: 2,
        defaultValue: 0, value: 0, synced: true, address: '/avatar/parameters/ConstOn' },
      { id: 'e', menuLabel: '入る', paramName: 'EnterOn', paramType: 'Bool', kind: 'toggle', optionCount: 2,
        defaultValue: 0, value: 0, synced: true, address: '/avatar/parameters/EnterOn' },
      { id: 'p', menuLabel: 'Prox', paramName: 'Prox', paramType: 'Float', kind: 'radial', optionCount: 2,
        defaultValue: 0, value: 0, synced: false, address: '/avatar/parameters/Prox' },
      { id: 'u', menuLabel: 'なでなで', paramName: 'なでなで', paramType: 'Bool', kind: 'toggle', optionCount: 2,
        defaultValue: 0, value: 0, synced: false, address: '/avatar/parameters/なでなで' },
    ])
  })
})

it('keeps both drafts when testing in OSC and restores the originating editor', () => {
  const initial = useAppStore.getInitialState()
  const initialStudio = initial.studio
  const app = useAppStore.getState()
  const previousStudio = app.studio
  const avatarDraft = { ...AVATAR_GIMMICK_PRESETS[0], avatarName: 'EditedGimmick' }
  const contactDraft = { ...quest, avatarName: 'EditedContacts' }
  try {
    app.setStudio({ avatarGimmickDraft: avatarDraft, contactDesignDraft: contactDraft, tab: 9 })
    const avatarPad = buildOscGimmickPad(avatarDraft)
    app.openVrchatAssetOsc(avatarPad, { mode: 1, draft: avatarDraft })
    expect(useAppStore.getState().studio).toMatchObject({ tab: 0, oscGimmickPad: avatarPad })
    app.setStudio({ tab: 9 })
    initial.studio = useAppStore.getState().studio
    expect(initial.studio.avatarGimmickDraft).toBe(avatarDraft)
    expect(initial.studio.contactDesignDraft).toBe(contactDraft)
    const avatarHtml = renderToStaticMarkup(createElement(VrchatAssetStudioPanel))
    expect(avatarHtml).toMatch(/<button[^>]+aria-pressed="true"[^>]*>アバターギミック<\/button>/)
    expect(avatarHtml).toContain('EditedGimmick')

    const contactPad = buildContactOscPad(contactDraft)
    app.openVrchatAssetOsc(contactPad, { mode: 9, draft: contactDraft })
    expect(useAppStore.getState().studio).toMatchObject({ tab: 0, oscGimmickPad: contactPad })
    app.setStudio({ tab: 9 })
    initial.studio = useAppStore.getState().studio
    expect(initial.studio.avatarGimmickDraft).toBe(avatarDraft)
    expect(initial.studio.contactDesignDraft).toBe(contactDraft)
    const contactHtml = renderToStaticMarkup(createElement(VrchatAssetStudioPanel))
    expect(contactHtml).toMatch(/<button[^>]+aria-pressed="true"[^>]*>Contact 設計<\/button>/)
    expect(contactHtml).toContain('EditedContacts')
    expect(contactHtml).toContain('Contact 総数 2（ランク対象 2）')
  } finally {
    initial.studio = initialStudio
    useAppStore.setState({ studio: previousStudio })
  }
})
