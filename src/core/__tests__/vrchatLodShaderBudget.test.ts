import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { VrchatLodShaderBudgetPanel } from '../../features/calculators/VrchatLodShaderBudgetPanel'
import { quoteCSharp } from '../csharp'
import { safeName } from '../safeName'
import { unityEntry } from '../unityDirectDeploy'
import { buildUnityPackage } from '../unityPackage'
import {
  VRCHAT_LOD_PROFILE_DISTANCES, VRCHAT_LOD_SHADER_PRESETS, evaluateVrchatLodShaderBudget,
  generateVrchatLodShaderBundle, normalizeVrchatLodShaderInput, type VrchatLodShaderBudgetInput,
} from '../vrchatLodShaderBudget'

const preset = VRCHAT_LOD_SHADER_PRESETS[0]
const noOptimizations = {
  enableLodGroup: false, enforceQuestMobileShader: false, mergeMaterialSlots: false, tightenCullDistance: false,
}
const input = (patch: Partial<VrchatLodShaderBudgetInput> = {}): VrchatLodShaderBudgetInput => ({
  ...preset, id: undefined, label: undefined, assetName: 'TestAsset', kind: 'avatar', platform: 'quest',
  shaderFamily: 'liltoon', fallbackTag: 'none', baseTriangles: 60000, instanceCount: 2,
  materialSlots: 8, transparentMaterials: 2, lod1Ratio: 0.5, lod2Ratio: 0.2,
  lod1DistanceM: 5, lod2DistanceM: 15, cullDistanceM: 40, viewDistanceM: 10,
  optimize: { ...noOptimizations }, ...patch,
})

describe('VRChat LOD and shader budget', () => {
  it('warns at exactly 20,000 triangles for a Quest avatar with LOD enabled', () => {
    const report = evaluateVrchatLodShaderBudget(input({
      shaderFamily: 'vrchat-mobile-toon-lit', baseTriangles: 20000, instanceCount: 1,
      materialSlots: 1, transparentMaterials: 0, viewDistanceM: 2,
      optimize: { ...noOptimizations, enableLodGroup: true },
    }))
    expect(report.status).toBe('warn')
    expect(report.warnings.length).toBeGreaterThan(0)
    expect(report.warnings).toContainEqual(expect.stringContaining('After の実効三角形数 20,000'))
  })

  it('keeps the Quest triangle warning at 要注意 when lilToon makes the avatar incompatible', () => {
    const report = evaluateVrchatLodShaderBudget(input({
      shaderFamily: 'liltoon', baseTriangles: 20000, instanceCount: 1,
      materialSlots: 1, transparentMaterials: 0, viewDistanceM: 2,
    }))
    expect(report.status).toBe('over')
    for (const stage of ['Before', 'After']) {
      expect(report.warnings).toContain(`Quest ${stage} の実効三角形数 20,000 / 上限 50,000（要注意）`)
    }
  })

  it('evaluates every preset with finite comparisons and all five distance bands', () => {
    expect(VRCHAT_LOD_SHADER_PRESETS.map(item => item.label)).toEqual([
      'イベント会場アバター群', '高精細衣装アバター', '大規模ワールド建築', 'Quest クロスプラットフォーム展示会',
    ])
    for (const preset of VRCHAT_LOD_SHADER_PRESETS) {
      const report = evaluateVrchatLodShaderBudget(preset)
      expect(report.comparisons.map(item => item.platform)).toEqual(['pc', 'quest'])
      for (const { before, after, reductions } of report.comparisons) {
        expect(before.distanceProfile.map(item => item.distanceM)).toEqual(VRCHAT_LOD_PROFILE_DISTANCES)
        expect(after.distanceProfile.map(item => item.distanceM)).toEqual(VRCHAT_LOD_PROFILE_DISTANCES)
        expect(after.effectiveTriangles).toBeLessThan(before.effectiveTriangles)
        expect(after.setPassCalls).toBeLessThan(before.setPassCalls)
        expect(after.estimatedGpuMs).toBeLessThan(before.estimatedGpuMs)
        expect(reductions.effectiveTriangles.amount).toBeGreaterThan(0)
        for (const result of [before, after]) {
          for (const row of result.distanceProfile) {
            expect(Number.isFinite(row.effectiveTriangles)).toBe(true)
            expect(Number.isFinite(row.setPassCalls)).toBe(true)
            expect(Number.isFinite(row.estimatedGpuMs)).toBe(true)
          }
        }
      }
    }
  })

  it('applies LOD ratios only to After and culls beyond each configured distance', () => {
    const report = evaluateVrchatLodShaderBudget(input({
      optimize: { ...noOptimizations, enableLodGroup: true },
    }))
    expect(report.before.pc.distanceProfile.map(item => item.lodLevel)).toEqual(['LOD0', 'LOD0', 'LOD0', 'LOD0', 'Cull'])
    expect(report.after.pc.distanceProfile.map(item => item.lodLevel)).toEqual(['LOD0', 'LOD1', 'LOD1', 'LOD2', 'Cull'])
    expect(report.after.pc.effectiveTriangles).toBe(report.before.pc.effectiveTriangles / 2)
    expect(report.after.pc.distanceProfile[4]).toMatchObject({ effectiveTriangles: 0, setPassCalls: 0, estimatedGpuMs: 0 })
    const disabled = evaluateVrchatLodShaderBudget(input())
    expect(disabled.after.pc.distanceProfile.map(item => item.lodLevel)).toEqual(disabled.before.pc.distanceProfile.map(item => item.lodLevel))
  })

  it('reduces SetPass, culls distant instances and enforces a Quest mobile shader independently', () => {
    const merged = evaluateVrchatLodShaderBudget(input({
      optimize: { ...noOptimizations, mergeMaterialSlots: true },
    }))
    expect(merged.optimized).toMatchObject({ materialSlots: 4, transparentMaterials: 1 })
    expect(merged.after.quest.effectiveTriangles).toBe(merged.before.quest.effectiveTriangles)
    expect(merged.after.quest.setPassCalls).toBeLessThan(merged.before.quest.setPassCalls)

    const tightened = evaluateVrchatLodShaderBudget(input({ viewDistanceM: 30,
      optimize: { ...noOptimizations, tightenCullDistance: true } }))
    expect(tightened.optimized.cullDistanceM).toBe(26)
    expect(tightened.before.quest.lodLevel).toBe('LOD0')
    expect(tightened.after.quest.lodLevel).toBe('Cull')
    expect(tightened.after.quest.effectiveTriangles).toBe(0)

    const enforced = evaluateVrchatLodShaderBudget(input({
      optimize: { ...noOptimizations, enforceQuestMobileShader: true },
    }))
    expect(enforced.before.quest.questCompatibility).toMatchObject({ compatible: false, mode: 'incompatible' })
    expect(enforced.after.quest.questCompatibility).toMatchObject({
      compatible: true, mode: 'enforced', shaderFamily: 'vrchat-mobile-toon-lit',
    })
    expect(enforced.after.quest.estimatedGpuMs).toBeLessThan(enforced.before.quest.estimatedGpuMs)
    expect(enforced.after.pc.estimatedGpuMs).toBe(enforced.before.pc.estimatedGpuMs)
  })

  it('normalizes NaN, negative values, excessive materials and reversed distances', () => {
    const normalized = normalizeVrchatLodShaderInput({
      assetName: '  Broken  ', kind: 'other', platform: 'mobile', shaderFamily: 'unknown', fallbackTag: false,
      baseTriangles: -100, instanceCount: NaN, materialSlots: 3.9, transparentMaterials: 99,
      lod1Ratio: NaN, lod2Ratio: 2, lod1DistanceM: 40, lod2DistanceM: 5, cullDistanceM: 10,
      viewDistanceM: -1, optimize: { enableLodGroup: 'true', mergeMaterialSlots: true },
    })
    expect(normalized).toMatchObject({
      assetName: 'Broken', kind: 'avatar', platform: 'pc', shaderFamily: 'liltoon', fallbackTag: 'none',
      baseTriangles: 0, instanceCount: 0, materialSlots: 3, transparentMaterials: 3,
      lod1Ratio: 0.5, lod2Ratio: 0.5, lod1DistanceM: 5, lod2DistanceM: 10, cullDistanceM: 40,
      viewDistanceM: 0, optimize: { ...noOptimizations, mergeMaterialSlots: true },
    })
    const extreme = normalizeVrchatLodShaderInput({
      lod1DistanceM: 1000, lod2DistanceM: 1000, cullDistanceM: 1000,
    })
    expect(extreme.lod1DistanceM).toBe(999)
    expect(extreme.lod2DistanceM).toBe(999.5)
    expect(extreme.cullDistanceM).toBe(1000)
    const nearZero = normalizeVrchatLodShaderInput({ lod1DistanceM: -5, lod2DistanceM: -2, cullDistanceM: 0 })
    expect([nearZero.lod1DistanceM, nearZero.lod2DistanceM, nearZero.cullDistanceM]).toEqual([0.1, 0.6, 1.1])
    for (const value of [null, undefined, false, Symbol('bad'), [], { toString() { throw new Error('coerced') } }]) {
      expect(() => evaluateVrchatLodShaderBudget(value)).not.toThrow()
    }
  })

  it.each([
    ['lod1DistanceM', 20, [20, 20.5, 40]],
    ['lod2DistanceM', 2, [1.5, 2, 40]],
    ['cullDistanceM', 2.3, [1.3, 1.8, 2.3]],
    ['cullDistanceM', 1.1, [0.1, 0.6, 1.1]],
    ['lod1DistanceM', 999, [999, 999.5, 1000]],
  ] as const)('preserves an edited %s of %sm and keeps the distances ordered', (field, value, distances) => {
    const { input: normalized } = evaluateVrchatLodShaderBudget(input({ [field]: value }), field)
    expect(normalized[field]).toBe(value)
    expect([normalized.lod1DistanceM, normalized.lod2DistanceM, normalized.cullDistanceM]).toEqual(distances)
    expect(normalizeVrchatLodShaderInput(normalized)).toEqual(normalized)
  })

  it.each([
    ['liltoon', false], ['poiyomi', false], ['standard', false], ['unlit-custom', false],
    ['vrchat-mobile-toon-lit', true], ['vrchat-mobile-standard-lite', true],
  ] as const)('checks Quest avatar compatibility for %s even with a VRCFallback tag', (shaderFamily, compatible) => {
    const report = evaluateVrchatLodShaderBudget(input({ shaderFamily, fallbackTag: 'Unlit' }))
    expect(report.before.quest.questCompatible).toBe(compatible)
    expect(report.after.quest.questCompatible).toBe(compatible)
    if (!compatible) {
      expect(report.before.quest.status).toBe('over')
      expect(report.warnings).toContainEqual(expect.stringContaining('Quest アバター'))
    }
  })

  it('replaces custom Unlit with a supported mobile shader when Quest optimization is enabled', () => {
    const report = evaluateVrchatLodShaderBudget(input({
      shaderFamily: 'unlit-custom', optimize: { ...noOptimizations, enforceQuestMobileShader: true },
    }))
    expect(report.before.quest.questCompatible).toBe(false)
    expect(report.after.quest.questCompatibility).toMatchObject({
      compatible: true, mode: 'enforced', shaderFamily: 'vrchat-mobile-toon-lit',
    })
    expect(report.reductions.quest.estimatedGpuMs.percent).toBeLessThan(0)
  })

  it.each([
    ['standard', true], ['liltoon', true], ['poiyomi', true], ['unlit-custom', false],
  ] as const)('allows %s in Quest worlds and warns about expensive shaders', (shaderFamily, expensive) => {
    const report = evaluateVrchatLodShaderBudget(input({
      kind: 'world', shaderFamily, fallbackTag: 'MobileDiffuse', baseTriangles: 1000,
    }))
    for (const stage of [report.before, report.after]) {
      expect(stage.quest.questCompatible).toBe(true)
      expect(stage.quest.questCompatibility).toMatchObject({ mode: 'native', shaderFamily })
      expect(stage.quest.status).toBe('ok')
    }
    expect(report.warnings.some(warning => warning.includes('Quest ワールド') && warning.includes('負荷'))).toBe(expensive)
  })

  it('calculates GPU reductions at millisecond precision and handles zero loads', () => {
    const tiny = input({
      baseTriangles: 10000, instanceCount: 1, materialSlots: 0, transparentMaterials: 0,
      optimize: { ...noOptimizations, enableLodGroup: true, tightenCullDistance: true },
    })
    const culled = evaluateVrchatLodShaderBudget({ ...tiny, viewDistanceM: 30 })
    expect(culled.reductions.pc.estimatedGpuMs).toEqual({ before: 0.007, after: 0, amount: 0.007, percent: 100 })

    const lod1 = evaluateVrchatLodShaderBudget(tiny)
    expect(lod1.reductions.pc.estimatedGpuMs).toEqual({ before: 0.007, after: 0.003, amount: 0.004, percent: 57.14 })

    const empty = evaluateVrchatLodShaderBudget({ ...tiny, instanceCount: 0 })
    expect(empty.reductions.pc.estimatedGpuMs).toEqual({ before: 0, after: 0, amount: 0, percent: 0 })
  })
})

describe('VRChat LOD and shader exports', () => {
  it('checks Quest avatar shaders against exact names in the generated C# audit', () => {
    const report = evaluateVrchatLodShaderBudget(input())
    const [script] = generateVrchatLodShaderBundle(report.input, report)
    expect(script.content).not.toContain('StartsWith("VRChat/Mobile/")')
    expect(script.content).toContain('HashSet<string> AllowedQuestAvatarShaders')
    expect(script.content).toContain('if (IsAvatar && !AllowedQuestAvatarShaders.Contains(shaderName))')
    expect(script.content).not.toContain('"VRChat/Mobile/Custom"')
    for (const name of [
      'Standard Lite', 'Diffuse', 'Bumped Diffuse', 'Bumped Mapped Specular', 'MatCap Lit',
      'Toon Lit', 'Toon Standard', 'Toon Standard (Outline)', 'Particles/Additive', 'Particles/Multiply',
    ]) expect(script.content).toContain(`"VRChat/Mobile/${name}"`)
  })

  it('escapes the Editor C# script and emits parseable Markdown and JSON reports', () => {
    const assetName = '12 / <雪> "lod"\\\r\n\t\u0085mid\u2028next\u2029end'
    const report = evaluateVrchatLodShaderBudget(input({ assetName }))
    const [script, markdown, json] = generateVrchatLodShaderBundle(report.input, report)
    const stem = safeName(assetName)
    expect([script.filename, markdown.filename, json.filename]).toEqual([
      `Editor/VRForge_${stem}_LodShaderAudit.cs`, `VRForge_${stem}_LodShaderBudget.md`, `VRForge_${stem}_LodShaderBudget.json`,
    ])
    expect(script.content).toMatch(/^#if UNITY_EDITOR[\s\S]*#endif\n$/)
    expect(script.content).toContain('private const string AssetName = ' + quoteCSharp(assetName) + ';')
    expect(script.content).toContain('GetComponentsInChildren<LODGroup>(true)')
    expect(script.content).toContain('mat.GetTag("VRCFallback", false, "")')
    expect(script.content).not.toContain('shader.GetTag(')
    expect(script.content).toContain('File.WriteAllText')
    expect(script.content).toContain('string.Join("\\n", lines)')
    expect(script.content).not.toContain('NaN')
    expect(markdown.content).toContain('## Before / After 比較')
    expect(markdown.content).toContain('## 距離別描画負荷（After）')
    expect(markdown.content).toContain('&lt;')
    expect(JSON.parse(json.content)).toMatchObject({
      input: report.input, before: report.before, after: report.after, profileDistances: VRCHAT_LOD_PROFILE_DISTANCES,
    })
  })

  it('packages the audit script and both reports under Assets/VRForge', () => {
    const report = evaluateVrchatLodShaderBudget(preset)
    const files = generateVrchatLodShaderBundle(report.input, report)
    const pkg = buildUnityPackage(files.map(({ filename, content }) => unityEntry({ relativePath: filename, content })), {
      rootFolder: 'Assets/VRForge/LodShader/EventAvatarCrowd',
    })
    expect(pkg.manifest.map(item => item.assetPath)).toEqual(files.map(file => 'Assets/VRForge/LodShader/EventAvatarCrowd/' + file.filename))
    expect(pkg.manifest[0].assetPath).toContain('/Editor/VRForge_EventAvatarCrowd_LodShaderAudit.cs')
  })

  it('renders both platform comparisons, distance bars, diagnostics and exports during SSR', () => {
    const html = renderToStaticMarkup(createElement(VrchatLodShaderBudgetPanel))
    for (const text of [
      'イベント会場アバター群', 'PC / Quest Before → After 比較', 'PC の LOD・Shader Before After 比較',
      'Quest の LOD・Shader Before After 比較', '距離別 LOD 負荷', 'Quest 互換性診断',
      '.unitypackage 保存', 'Editor C# 保存', 'Markdown 保存', 'JSON 保存',
      'Editor/VRForge_EventAvatarCrowd_LodShaderAudit.cs', 'VRForge_EventAvatarCrowd_LodShaderBudget.json',
    ]) expect(html).toContain(text)
    expect(html.match(/class="primary"/g)).toHaveLength(1)
    expect(html.match(/上段 Before/g)).toHaveLength(1)
    expect(html).not.toMatch(/#[0-9a-fA-F]{6}/)
  })
})
