import { describe, expect, it } from 'vitest'
import type { UnityQuestAnimator, UnityQuestAuditScan, UnityQuestPrefab } from '@/lib/tauriBridge'
import { buildUnityDeployFiles, unityEntry } from '../unityDirectDeploy'
import { buildUnityPackage } from '../unityPackage'
import {
  evaluateUnityQuestAudit as evaluate, generateQuestAuditFixBundle, isQuestShaderCompatible,
  SAMPLE_UNITY_QUEST_AUDIT as sample,
} from '../unityQuestAudit'

const empty: UnityQuestAuditScan = {
  entriesScanned: 0, truncated: false, textures: [], materials: [], audio: [], meshes: [],
}
const bundle = (scan: UnityQuestAuditScan) => generateQuestAuditFixBundle(scan, evaluate(scan))
const animator = (patch: Partial<UnityQuestAnimator> = {}): UnityQuestAnimator => ({
  relativePath: 'Assets/Test.controller', name: 'Test', layerCount: 2, stateCount: 10,
  anyStateTransitionCount: 0, writeDefaultsOn: 0, writeDefaultsOff: 10, parameterCount: 4, partial: false, ...patch,
})
const prefab = (patch: Partial<UnityQuestPrefab> = {}): UnityQuestPrefab => ({
  relativePath: 'Assets/Test.prefab', name: 'Test', hasAvatarDescriptor: false,
  physBoneCount: 0, skinnedMeshCount: 0, meshRendererCount: 1, lightCount: 0, particleSystemCount: 0, partial: false, ...patch,
})

describe('Quest asset audit', () => {
  it('scores clean and empty scans at 100 and warns about incomplete scans', () => {
    expect(evaluate(empty)).toMatchObject({ score: 100, status: 'ok', hasPartial: false, findings: [], estimatedTextureSavingsBytes: 0,
      counts: { materials: 0, textures: 0, audio: 0, meshes: 0, animators: 0, prefabs: 0 } })
    expect(evaluate({ ...empty, textures: [sample.textures[2]], materials: [sample.materials[2]] }).score).toBe(100)
    expect(evaluate({ ...empty, truncated: true })).toMatchObject({ status: 'warn', hasPartial: false })
    expect(bundle(empty)[0].content).not.toContain('Assets/')
  })

  it('prioritizes incompatible materials and uses effective Android limits for savings', () => {
    const report = evaluate(sample)
    expect(report).toMatchObject({ status: 'critical', score: 23, estimatedTextureSavingsBytes: 15 * 2 ** 20,
      counts: { materials: 2, textures: 2, meshes: 1, audio: 1, animators: 1, prefabs: 1 } })
    expect(report.findings.map(f => f.category)).toEqual(
      ['materials', 'materials', 'textures', 'textures', 'meshes', 'audio', 'animators', 'prefabs'])
    expect(evaluate({ ...empty, textures: sample.textures }).status).toBe('warn')
    expect(evaluate({ ...empty, materials: Array(100).fill(sample.materials[0]) }).score).toBe(0)
  })

  it('classifies full shader prefixes and treats unknown shaders conservatively', () => {
    for (const shader of ['VRChat/Mobile/Toon Lit', 'Mobile/Diffuse', 'Unlit/Color']) expect(isQuestShaderCompatible(shader)).toBe(true)
    for (const shader of ['Standard', 'Poiyomi (推定)', 'lilToon', 'PC/Mobile/X', 'UnlitPlus/X', '']) expect(isQuestShaderCompatible(shader)).toBe(false)
  })

  it('warns about unresolved shaders without recommending replacement or penalizing the score', () => {
    const material = { ...sample.materials[2], shaderName: '', unverified: true }
    const scan = { ...empty, materials: [material] }
    const report = evaluate(scan)
    expect(report).toMatchObject({ status: 'warn', score: 100, counts: { materials: 1 } })
    expect(report.findings[0].detail).toContain('未確認')
    expect(evaluate({ ...empty, materials: Array(10).fill(material) }).status).toBe('warn')
    expect(bundle(scan)[0].content).not.toContain(material.relativePath)
  })

  it('preserves smaller Android and inherited limits when enabling mipmaps', () => {
    const texture = { ...sample.textures[2], androidOverridden: true, androidMaxTextureSize: 512, mipmapEnabled: false }
    const inherited = { ...texture, relativePath: 'Assets/Small.png', androidOverridden: false, maxTextureSize: 256 }
    const script = bundle({ ...empty, textures: [texture, inherited] })[0].content
    expect(script).toContain(`{ "${texture.relativePath}", 512 }`)
    expect(script).toContain('{ "Assets/Small.png", 256 }')
    expect(script).toContain('settings.maxTextureSize = Mathf.Min(currentMax, targetMaxSize);')
  })

  it('ignores the stale Android limit when enabling a disabled Android override', () => {
    const texture = { ...sample.textures[2], maxTextureSize: 1024, androidOverridden: false,
      androidMaxTextureSize: 256, mipmapEnabled: false }
    const script = bundle({ ...empty, textures: [texture] })[0].content
    expect(script).toContain(`{ "${texture.relativePath}", 1024 }`)

    const overrideIndex = script.indexOf('settings.overridden = true;')
    expect(overrideIndex).toBeGreaterThan(-1)
    expect(script.slice(0, overrideIndex)).toContain(
      'var currentMax = settings.overridden && settings.maxTextureSize > 0 ? settings.maxTextureSize : (importer.maxTextureSize > 0 ? importer.maxTextureSize : targetMaxSize);\n'
      + '                    settings.maxTextureSize = Mathf.Min(currentMax, targetMaxSize);',
    )
  })

  it('checks inclusive audio and mesh thresholds', () => {
    const file = (ext: string, mib: number) => ({ relativePath: 'Assets/test.' + ext, bytes: mib * 2 ** 20 })
    expect(evaluate({ ...empty, audio: [file('AIFF', 1), file('wav', 0.9), file('mp3', 1), file('ogg', 2)],
      meshes: [file('obj', 14), file('blend', 15)] }).counts).toMatchObject({ audio: 2, meshes: 1 })
  })

  it('escapes paths in C# targets and warnings and rejects traversal', () => {
    const relativePath = 'Assets/衣装"\\a\n\r\u2028.png'
    const scan = { ...empty, textures: [relativePath, 'Assets/../outside.png'].map(path => ({ ...sample.textures[0], relativePath: path })),
      materials: [{ ...sample.materials[0], relativePath: 'Assets/髪"\\\n.mat' }] }
    const script = bundle(scan)[0].content
    expect(script).toContain('"Assets/衣装\\"\\\\a\\n\\r\\u2028.png"')
    expect(script).toContain('Assets/髪\\"\\\\\\n.mat')
    expect(script).not.toContain('outside.png')
  })

  it('limits changes to flagged texture importers and emits both reports', () => {
    const [cs, md, json] = bundle(sample)
    expect(cs.content).toContain('#if UNITY_EDITOR')
    expect(cs.content).toContain('[MenuItem("VRForge/Quest Audit/Apply Android Texture Overrides")]')
    expect(cs.content).toMatch(/StartAssetEditing\(\);\s*try[\s\S]*finally\s*{\s*AssetDatabase.StopAssetEditing\(\)/)
    for (const token of ['GetAtPath(path)', 'GetPlatformTextureSettings("Android")', `{ "${sample.textures[0].relativePath}", 1024 }`,
      'settings.textureCompression = TextureImporterCompression.Compressed;',
      'if (importer.textureCompression == TextureImporterCompression.Uncompressed)',
      'importer.textureCompression = TextureImporterCompression.Compressed;',
      'TextureImporterFormat.ASTC_6x6', 'overridden = true', 'mipmapEnabled = true', 'SaveAndReimport()', 'updated', 'skipped',
      sample.materials[0].relativePath, sample.textures[0].relativePath]) expect(cs.content).toContain(token)
    expect(cs.content).not.toMatch(/Delete|Eyes\.(png|mat)/)
    expect(md.content).toContain('Quest 互換性監査')
    expect(JSON.parse(json.content)).toEqual({ scan: sample, report: evaluate(sample) })
  })

  it('keeps omitted animator and prefab arrays backward compatible', () => {
    const legacy: UnityQuestAuditScan = { entriesScanned: 1, truncated: false, textures: [], materials: [], audio: [], meshes: [] }
    expect('animators' in legacy).toBe(false)
    expect('prefabs' in legacy).toBe(false)
    expect(evaluate(legacy)).toMatchObject({ score: 100, status: 'ok', counts: { animators: 0, prefabs: 0 } })
  })

  it('flags animator WD mix, AnyState and state thresholds with stacking penalties', () => {
    const clean = evaluate({ ...empty, animators: [animator()] })
    expect(clean).toMatchObject({ score: 100, status: 'ok', counts: { animators: 0 } })

    const wd = evaluate({ ...empty, animators: [animator({ writeDefaultsOn: 14, writeDefaultsOff: 9 })] })
    expect(wd).toMatchObject({ score: 90, status: 'warn', counts: { animators: 1 } })
    expect(wd.findings[0].detail).toBe('WD 混在 (ON 14 / OFF 9)')

    expect(evaluate({ ...empty, animators: [animator({ anyStateTransitionCount: 10 })] }).counts.animators).toBe(0)
    const anyState = evaluate({ ...empty, animators: [animator({ anyStateTransitionCount: 11 })] })
    expect(anyState).toMatchObject({ score: 95, counts: { animators: 1 } })
    expect(anyState.findings[0].detail).toBe('AnyState 遷移 11 件')

    expect(evaluate({ ...empty, animators: [animator({ stateCount: 100 })] }).counts.animators).toBe(0)
    const states = evaluate({ ...empty, animators: [animator({ stateCount: 101 })] })
    expect(states).toMatchObject({ score: 95, counts: { animators: 1 } })
    expect(states.findings[0].detail).toBe('ステート 101 件')

    const combined = evaluate({ ...empty,
      animators: [animator({ writeDefaultsOn: 14, writeDefaultsOff: 9, anyStateTransitionCount: 12, stateCount: 120 })] })
    expect(combined).toMatchObject({ score: 80, counts: { animators: 1 } })
    expect(combined.findings[0].detail).toBe('WD 混在 (ON 14 / OFF 9) / AnyState 遷移 12 件 / ステート 120 件')
  })

  it('applies avatar and prop prefab thresholds once per flagged prefab', () => {
    const avatar = (patch: Partial<UnityQuestPrefab>) => prefab({ hasAvatarDescriptor: true, ...patch })
    expect(evaluate({ ...empty, prefabs: [
      avatar({ skinnedMeshCount: 2, physBoneCount: 8, lightCount: 0, particleSystemCount: 0 }),
    ] }).counts.prefabs).toBe(0)

    for (const patch of [{ skinnedMeshCount: 3 }, { physBoneCount: 9 }, { lightCount: 1 }, { particleSystemCount: 1 }]) {
      const report = evaluate({ ...empty, prefabs: [avatar(patch)] })
      expect(report).toMatchObject({ score: 92, status: 'warn', counts: { prefabs: 1 } })
    }

    const flagged = evaluate({ ...empty, prefabs: [avatar({
      skinnedMeshCount: 4, physBoneCount: 10, lightCount: 1, particleSystemCount: 1,
    })] })
    expect(flagged).toMatchObject({ score: 92, status: 'warn', counts: { prefabs: 1 } })
    expect(flagged.findings[0].detail).toBe('Avatar · SkinnedMesh 4 / PhysBone 10 / Light 1 / Particle 1')

    expect(evaluate({ ...empty, prefabs: [
      prefab({ skinnedMeshCount: 4, lightCount: 2 }),
    ] }).counts.prefabs).toBe(0)
    for (const patch of [{ skinnedMeshCount: 5 }, { lightCount: 3 }]) {
      const report = evaluate({ ...empty, prefabs: [prefab(patch)] })
      expect(report).toMatchObject({ score: 95, status: 'warn', counts: { prefabs: 1 } })
    }
  })

  it.each([
    { asset: 'Animator', scan: { ...empty, animators: [animator({ partial: true })] } },
    { asset: 'Prefab', scan: { ...empty, prefabs: [prefab({ partial: true })] } },
  ])('warns in Markdown for a partial $asset in an untruncated scan with no findings', ({ scan }) => {
    const report = evaluate(scan)
    expect(report).toMatchObject({ score: 100, status: 'warn', hasPartial: true, findings: [] })
    const [, markdown] = generateQuestAuditFixBundle(scan, report)
    expect(markdown.content).toContain('先頭 512 KiB のみ解析しています。')
  })

  it('notes partial parsing in an Animator finding', () => {
    const flagged = evaluate({ ...empty, animators: [animator({ writeDefaultsOn: 2, partial: true })] })
    expect(flagged.findings[0].detail).toBe('WD 混在 (ON 2 / OFF 10) / 先頭 512 KiB のみ解析')
  })

  it('includes animator and prefab findings in markdown and JSON reports', () => {
    const [, md, json] = bundle(sample)
    expect(md.content).toContain('Animator ' + JSON.stringify(sample.animators![0].relativePath))
    expect(md.content).toContain('Prefab / Avatar ' + JSON.stringify(sample.prefabs![0].relativePath))
    expect(md.content).toContain('WD 混在 (ON 14 / OFF 9)')
    expect(md.content).toContain('AnyState 遷移 12 件')
    expect(md.content).toContain('Avatar · SkinnedMesh 4 / PhysBone 10 / Light 1 / Particle 1')
    const parsed = JSON.parse(json.content)
    expect(parsed.scan.animators).toEqual(sample.animators)
    expect(parsed.scan.prefabs).toEqual(sample.prefabs)
    expect(parsed.report.findings.map((f: { category: string }) => f.category))
      .toEqual(expect.arrayContaining(['animators', 'prefabs']))
  })

  it('routes only C# under Editor for package and direct deploy', () => {
    const rootFolder = 'Assets/VRForge/QuestAudit'
    const entries = bundle(sample).map(({ filename, content }) => ({ relativePath: filename, content }))
    const paths = ['Editor/VRForge_QuestAuditFixEditor.cs', 'QuestAuditReport.md', 'QuestAuditReport.json'].map(p => rootFolder + '/' + p)
    expect(buildUnityPackage(entries.map(unityEntry), { rootFolder }).manifest.map(m => m.assetPath).sort()).toEqual(paths.sort())
    expect(buildUnityDeployFiles(entries, rootFolder).map(f => f.relativePath).sort()).toEqual(paths.flatMap(p => [p, p + '.meta']).sort())
  })
})
