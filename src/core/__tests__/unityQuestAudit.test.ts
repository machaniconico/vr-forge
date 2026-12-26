import { describe, expect, it } from 'vitest'
import type { UnityQuestAuditScan } from '@/lib/tauriBridge'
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

describe('Quest asset audit', () => {
  it('scores clean and empty scans at 100 and warns about incomplete scans', () => {
    expect(evaluate(empty)).toMatchObject({ score: 100, status: 'ok', findings: [], estimatedTextureSavingsBytes: 0 })
    expect(evaluate({ ...empty, textures: [sample.textures[2]], materials: [sample.materials[2]] }).score).toBe(100)
    expect(evaluate({ ...empty, truncated: true }).status).toBe('warn')
    expect(bundle(empty)[0].content).not.toContain('Assets/')
  })

  it('prioritizes incompatible materials and uses effective Android limits for savings', () => {
    const report = evaluate(sample)
    expect(report).toMatchObject({ status: 'critical', score: 46, estimatedTextureSavingsBytes: 15 * 2 ** 20,
      counts: { materials: 2, textures: 2, meshes: 1, audio: 1 } })
    expect(report.findings.map(f => f.category)).toEqual(['materials', 'materials', 'textures', 'textures', 'meshes', 'audio'])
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

  it('routes only C# under Editor for package and direct deploy', () => {
    const rootFolder = 'Assets/VRForge/QuestAudit'
    const entries = bundle(sample).map(({ filename, content }) => ({ relativePath: filename, content }))
    const paths = ['Editor/VRForge_QuestAuditFixEditor.cs', 'QuestAuditReport.md', 'QuestAuditReport.json'].map(p => rootFolder + '/' + p)
    expect(buildUnityPackage(entries.map(unityEntry), { rootFolder }).manifest.map(m => m.assetPath).sort()).toEqual(paths.sort())
    expect(buildUnityDeployFiles(entries, rootFolder).map(f => f.relativePath).sort()).toEqual(paths.flatMap(p => [p, p + '.meta']).sort())
  })
})
