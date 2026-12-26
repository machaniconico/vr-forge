import { expect, it } from 'vitest'
import { buildUnityDeployFiles, unityEntry } from '../unityDirectDeploy'
import { buildUnityPackage } from '../unityPackage'
import {
  evaluateOutfitSwap as evaluate, generateOutfitSwapBundle as generate, OUTFIT_SWAP_PRESETS, type OutfitSwapSpec,
} from '../vrchatOutfitSwap'

const [ma, quest, sdk] = OUTFIT_SWAP_PRESETS
const group = ma.materialSwaps[0]
const accessory = sdk.accessories[0]
function toggles(count: number): OutfitSwapSpec {
  return { ...sdk, outfits: [], accessories: Array.from({ length: count }, (_, i) => ({
    ...accessory, id: 'a' + i, paramName: 'Hat' + i, objectPath: 'Hats/' + i,
  })) }
}

it('exports three practical presets with a matching manifest, setup and guide', () => {
  expect(OUTFIT_SWAP_PRESETS).toHaveLength(3)
  for (const [i, spec] of OUTFIT_SWAP_PRESETS.entries()) {
    expect([spec.useModularAvatar, spec.outfits.length, spec.materialSwaps.length, spec.accessories.length])
      .toEqual([[true, 3, 1, 2], [true, 2, 2, 1], [false, 2, 0, 1]][i])
    const syncedBits = [18, 25, 9][i]
    expect(evaluate(spec)).toMatchObject({ syncedBits, status: 'ok', errors: [], questCompatible: true })
    const files = generate(spec)
    expect(files).toHaveLength(3)
    const [script, json, readme] = files
    expect(script.filename).toMatch(/_OutfitSwapEditor\.cs$/)
    expect(script.content).toMatch(/^#if UNITY_EDITOR/)
    expect(json.filename).toMatch(/_outfit_swap_manifest\.json$/)
    expect(JSON.parse(json.content)).toMatchObject({ ...spec, syncedBits })
    expect(readme.filename).toBe('README_VRChat_OutfitSwap.md')
    for (const text of ['Modular Avatar', 'SDK3', 'Write Defaults OFF', '.mat', 'Build & Test'])
      expect(readme.content).toContain(text)
  }
})

it('generates distinct script and manifest filenames for non-ASCII avatar names', () => {
  const [cat, dog] = ['猫', '犬'].map(avatarName => generate({ ...sdk, avatarName }))
  expect(cat[0].filename).not.toBe(dog[0].filename)
  expect(cat[1].filename).not.toBe(dog[1].filename)
  const classNames = [cat[0], dog[0]].map(script => {
    const className = script.content.match(/public static class ([A-Za-z_]\w*)\n/)?.[1]
    expect(script.filename).toBe(`${className}.cs`)
    return className
  })
  expect(classNames[0]).not.toBe(classNames[1])
})

it('normalizes hierarchy paths in generated curves and the manifest', () => {
  const spec = {
    ...ma,
    outfits: ma.outfits.map((o, i) => ({ ...o, objectPaths: o.objectPaths.map(path =>
      i === 0 ? ` ${path}/ ` : ` /${path}// `) })),
    materialSwaps: [{ ...group, rendererPath: ` /${group.rendererPath}/ ` }],
    accessories: [{ ...ma.accessories[0], objectPath: ' Accessories/Hat/ ' }, ma.accessories[1]],
  }
  expect(evaluate(spec).errors).toEqual([])
  expect(generate(spec)).toEqual(generate(ma))
})

it('keeps saved and local flags independent for Int and Bool', () => {
  const spec = { ...ma, synced: false, saved: false, defaultOutfitIndex: 2,
    accessories: [ma.accessories[0], { ...ma.accessories[1], synced: false }] }
  expect(evaluate(spec).syncedBits).toBe(1)
  expect(JSON.parse(generate(spec)[1].content).parameters).toEqual([
    { name: 'OutfitIndex', valueType: 'Int', defaultValue: 2, networkSynced: false, saved: false },
    { name: group.paramName, valueType: 'Int', defaultValue: 0, networkSynced: false, saved: false },
    { name: 'Hat', valueType: 'Bool', defaultValue: 0, networkSynced: true, saved: true },
    { name: 'Glasses', valueType: 'Bool', defaultValue: 1, networkSynced: false, saved: true },
  ])
  expect(evaluate({ ...quest, outfits: [], accessories: [] }).syncedBits).toBe(16)
  expect(evaluate({ ...sdk, outfits: sdk.outfits.slice(0, 1) }).syncedBits).toBe(1)
  expect(evaluate({ ...sdk, materialSwaps: [{ ...group, variants: [] }] }).syncedBits).toBe(9)
})

it('warns at 224 bits and rejects only above the 256 bit budget', () => {
  expect(evaluate(toggles(223)).warnings.join()).not.toContain('同期容量')
  expect(evaluate(toggles(224)).warnings.join()).toContain('同期容量')
  expect(evaluate(toggles(256))).toMatchObject({ status: 'warn', remainingBits: 0, errors: [] })
  expect(() => generate(toggles(256))).not.toThrow()
  expect(evaluate(toggles(257))).toMatchObject({ status: 'over', syncedBits: 257, limitBits: 256 })
  expect(() => generate(toggles(257))).toThrow(RangeError)
})

it('uses seven entries plus a link except on the final page', () => {
  for (const [count, pages] of [[1, 1], [8, 1], [9, 2], [15, 2], [16, 3]]) {
    expect(evaluate(toggles(count))).toMatchObject({ menuPageCount: pages, menuControlCount: count, status: pages > 1 ? 'warn' : 'ok' })
  }
  expect(evaluate(ma).menuControlCount).toBe(8)
  const script = generate(toggles(16))[0].content
  expect(script).toContain('menu.controls.Count == 7 && i + 1 < controls.Count')
  expect(script).toContain('name = "次へ", type = Control.ControlType.SubMenu')
})

it('counts outfits and material choices together for Quest', () => {
  const report = (n: number) => evaluate({ ...ma, materialSwaps: [{ ...group, variants: Array(n).fill(group.variants[0]) }] })
  expect(report(13).questCompatible).toBe(true)
  expect(report(14).questCompatible).toBe(false)
  expect(report(14).warnings.join()).toContain('Quest')
})

it('rejects duplicate names across all kinds and whitespace or control characters', () => {
  const spec = { ...ma, outfitParamName: 'Hat', materialSwaps: [{ ...group, paramName: 'Hat' }] }
  expect(evaluate(spec).errors.filter(e => e.includes('重複'))).toHaveLength(2)
  for (const paramName of ['', 'a b', 'a　b', 'a\nb', 'a\u0001', 'a\u007f', 'a\u200b']) {
    expect(() => generate({ ...sdk, accessories: [{ ...accessory, paramName, synced: false }] })).toThrow(RangeError)
  }
})

it('blocks incomplete choices, missing paths, invalid indices and conflicting bindings', () => {
  const invalid: Partial<OutfitSwapSpec>[] = [
    { outfits: [], accessories: [] }, { outfits: [ma.outfits[0]] },
    ...[-1, 2, 0.5].map(defaultOutfitIndex => ({ defaultOutfitIndex })),
    ...[[], ['   '], ['A', ''], ['///']].map(objectPaths => ({ outfits: [{ ...sdk.outfits[0], objectPaths }, sdk.outfits[1]] })),
    { accessories: [{ ...accessory, objectPath: '' }] },
    { accessories: [{ ...accessory, objectPath: '///' }] },
    { accessories: [{ ...accessory, objectPath: ` /${sdk.outfits[0].objectPaths[0]}/ ` }] },
    { materialSwaps: [{ ...group, rendererPath: ' ' }] },
    { materialSwaps: [{ ...group, rendererPath: '///' }] },
    { materialSwaps: [{ ...group, variants: group.variants.slice(0, 1) }] },
    { materialSwaps: [{ ...group, variants: [{ ...group.variants[0], materialAssetPath: '' }, group.variants[1]] }] },
    ...[-1, 1.5, NaN].map(materialSlot => ({ materialSwaps: [{ ...group, materialSlot }] })),
    { materialSwaps: [group, { ...group, paramName: 'Other', rendererPath: ` /${group.rendererPath}/ ` }] },
  ]
  for (const patch of invalid) {
    expect(evaluate({ ...sdk, ...patch }).errors.length).toBeGreaterThan(0)
    expect(() => generate({ ...sdk, ...patch })).toThrow(RangeError)
  }
  expect(evaluate({ ...sdk, materialSwaps: [group, { ...group, paramName: 'Other', materialSlot: 1 }] }).errors).toEqual([])
})

it('keys every managed path once in every clip, including shared boots, with immediate WD-off transitions', () => {
  const script = generate(ma)[0].content
  const clips = script.split('clip = State(').slice(1, 4)
  expect(clips).toHaveLength(3)
  const paths = [...new Set(ma.outfits.flatMap(o => o.objectPaths))]
  clips.forEach((clip, i) => {
    expect(clip.match(/m_IsActive/g)).toHaveLength(paths.length)
    for (const path of paths) {
      const value = Number(ma.outfits[i].objectPaths.includes(path))
      expect(clip).toContain(`clip.SetCurve("${path}", typeof(GameObject), "m_IsActive", AnimationCurve.Constant(0, 1, ${value}))`)
    }
  })
  for (const text of ['state.writeDefaultValues = false', 'AddAnyStateTransition', 'hasExitTime = false', 'duration = 0',
    'canTransitionToSelf = false', 'AnimatorConditionMode.IfNot', 'AnimatorConditionMode.Equals'])
    expect(script).toContain(text)
  expect(script).not.toContain('writeDefaultValues = true')
})

it('preserves nonzero PPtr slots and skips missing materials', () => {
  const script = generate({ ...ma, materialSwaps: [{ ...group, materialSlot: 3 }] })[0].content
  for (const v of group.variants) expect(script).toContain(`Swap(clip, "${group.rendererPath}", 3, "${v.materialAssetPath}")`)
  expect(script).toContain('EditorCurveBinding.PPtrCurve(rendererPath, typeof(SkinnedMeshRenderer), "m_Materials.Array.data[" + slot + "]")')
  expect(script).toContain('AssetDatabase.LoadAssetAtPath<Material>(assetPath)')
  expect(script).toMatch(/if \(!material\).*Debug.LogWarning.*return;/)
  expect(script).toContain('AnimationUtility.SetObjectReferenceCurve')
  expect(script).toContain('new ObjectReferenceKeyframe')
})

it('isolates MA wiring and does not depend on its assembly at compile time', () => {
  const script = generate(ma)[0].content
  expect(script).not.toContain('using nadena')
  for (const key of ['AppDomain.CurrentDomain.GetAssemblies()', 'ModularAvatarMergeAnimator', 'ModularAvatarMenuInstaller',
    'ModularAvatarParameters', '_MA_OutfitSwap', 'SetParent(root, false)', '"pathMode", "Absolute"', '"menuToAppend", menu',
    '"animator", fx', '"localOnly", !p.networkSynced', 'MA Merge Animator', 'Menu1.asset', 'Parameters.asset'])
    expect(script).toContain(key)
  expect(generate(sdk)[0].content).not.toContain('nadena.dev')
})

it('escapes C# literals and routes Editor files in ZIP, package and direct deployment', () => {
  const files = generate({ ...sdk, avatarName: '123 日本語', accessories: [{ ...accessory, label: '帽子"\n夏', objectPath: '頭\\帽子\u2028夏' }] })
  const script = files[0].content
  expect(script).toMatch(/public static class [A-Za-z_]\w*_OutfitSwapEditor\n/)
  expect(script).toContain('帽子\\"\\n夏')
  expect(script).toContain('頭\\\\帽子\\u2028夏')
  const entries = files.map(f => ({ relativePath: f.filename, content: f.content }))
  const routed = entries.map(unityEntry)
  expect(routed[0].relativePath).toBe('Editor/' + files[0].filename)
  expect(routed.slice(1)).toEqual(entries.slice(1))
  const rootFolder = 'Assets/VRForge/OutfitSwap/Test'
  const path = rootFolder + '/' + routed[0].relativePath
  expect(buildUnityPackage(routed, { rootFolder }).manifest.map(e => e.assetPath)).toContain(path)
  expect(buildUnityDeployFiles(entries, rootFolder).map(e => e.relativePath)).toContain(path)
})
