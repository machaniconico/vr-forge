import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { VrchatMaterialAuditEditor } from '../../features/studio/VrchatMaterialAuditEditor'
import { useAppStore } from '../../store/useAppStore'
import {
  buildMaterialAuditMarkdown, evaluateMaterialAudit, generateMaterialAutoFixEditorCs,
  MATERIAL_AUDIT_DEFAULTS, MATERIAL_AUDIT_PRESETS, type MaterialAuditSpec,
} from '../vrchatMaterialAudit'

const [quest, pcvr, optimized] = MATERIAL_AUDIT_PRESETS
const noFixes: MaterialAuditSpec['autoFix'] = {
  clampTextureSize: false, enableMipmaps: false, compressTextures: false,
  enableInstancing: false, stripUnusedKeywords: false,
}

describe('evaluateMaterialAudit', () => {
  it('provides three deterministic presets and a clean reference', () => {
    expect(MATERIAL_AUDIT_PRESETS.map(preset => preset.profileName)).toEqual([
      'Quest アバター最適化前', 'PCVR ワールド量産セット', '軽量化済みリファレンス',
    ])
    for (const preset of MATERIAL_AUDIT_PRESETS) {
      const result = evaluateMaterialAudit(preset)
      expect(result).toEqual(evaluateMaterialAudit(preset))
      expect(result.score).toBeGreaterThanOrEqual(0)
      expect(result.score).toBeLessThanOrEqual(100)
    }
    expect(evaluateMaterialAudit(optimized)).toMatchObject({ score: 100, findings: [], keywordVariantRisk: 'low' })
  })

  it('rounds finite inputs and clamps every numeric field', () => {
    expect(evaluateMaterialAudit({
      materialCount: 501, uniqueShaderCount: 0, maxTextureSize: 1500,
      uncompressedTextureCount: 201, mipmapMissingCount: -1,
      activeKeywordCount: 513, transparentMaterialCount: 101, gpuInstancingRatioPct: -1,
    }).spec).toMatchObject({
      materialCount: 500, uniqueShaderCount: 1, maxTextureSize: 1024,
      uncompressedTextureCount: 200, mipmapMissingCount: 0,
      activeKeywordCount: 512, transparentMaterialCount: 100, gpuInstancingRatioPct: 0,
    })
    expect(evaluateMaterialAudit({
      materialCount: -3, uniqueShaderCount: 101, maxTextureSize: 9000,
      uncompressedTextureCount: -1, mipmapMissingCount: 201,
      activeKeywordCount: -1, transparentMaterialCount: -1, gpuInstancingRatioPct: 110,
    }).spec).toMatchObject({
      materialCount: 1, uniqueShaderCount: 100, maxTextureSize: 4096,
      uncompressedTextureCount: 0, mipmapMissingCount: 200,
      activeKeywordCount: 0, transparentMaterialCount: 0, gpuInstancingRatioPct: 100,
    })
    expect(evaluateMaterialAudit({ maxTextureSize: 0, materialCount: 4.6 }).spec)
      .toMatchObject({ maxTextureSize: 512, materialCount: 5 })
  })

  it('uses defaults for NaN and infinities', () => {
    expect(evaluateMaterialAudit({
      materialCount: NaN, uniqueShaderCount: Infinity, maxTextureSize: -Infinity,
      uncompressedTextureCount: NaN, mipmapMissingCount: Infinity,
      activeKeywordCount: Infinity, transparentMaterialCount: -Infinity, gpuInstancingRatioPct: NaN,
    })).toEqual(evaluateMaterialAudit(MATERIAL_AUDIT_DEFAULTS))
  })

  it('applies stricter Quest thresholds to the same material batch', () => {
    const batch = {
      maxTextureSize: 2048, uncompressedTextureCount: 4, mipmapMissingCount: 1,
      activeKeywordCount: 17, transparentMaterialCount: 12, gpuInstancingRatioPct: 50,
    }
    const questResult = evaluateMaterialAudit({ ...batch, target: 'quest' })
    const pcvrResult = evaluateMaterialAudit({ ...batch, target: 'pcvr' })
    expect(questResult.findings.map(finding => finding.category)).toEqual([
      'texture-size', 'uncompressed-textures', 'missing-mipmaps',
      'keyword-bloat', 'transparent-overdraw', 'gpu-instancing',
    ])
    expect(questResult.keywordVariantRisk).toBe('high')
    expect(pcvrResult).toMatchObject({ findings: [], score: 100, keywordVariantRisk: 'moderate' })
    expect(questResult.score).toBeLessThan(pcvrResult.score)
  })

  it('projects savings for enabled fixes and preserves metrics with fixes disabled', () => {
    const projected = evaluateMaterialAudit(quest)
    expect(projected.savedVramMb).toBeGreaterThan(0)
    expect(projected.savedSetPassCalls).toBeGreaterThan(0)
    expect(projected.afterScore).toBeGreaterThan(projected.score)
    expect(projected.afterSpec.transparentMaterialCount).toBe(quest.transparentMaterialCount)
    const unchanged = evaluateMaterialAudit({ ...quest, autoFix: noFixes })
    expect(unchanged).toMatchObject({
      savedVramMb: 0, savedSetPassCalls: 0, afterScore: unchanged.score,
      afterVramMb: unchanged.estimatedVramMb, afterSetPassCalls: unchanged.estimatedSetPassCalls,
    })
    const mipmaps = evaluateMaterialAudit({
      ...quest, autoFix: { ...noFixes, enableMipmaps: true },
    })
    expect(mipmaps.afterVramMb).toBeGreaterThan(mipmaps.estimatedVramMb)
    expect(mipmaps.savedVramMb).toBe(0)
    expect(mipmaps.afterScore).toBeGreaterThan(mipmaps.score)
  })
})

describe('material audit exports', () => {
  it('generates a dry-run menu, an opt-in repair action and shader-aware keyword filtering', () => {
    const code = generateMaterialAutoFixEditorCs(quest)
    for (const expected of [
      'VRForgeMaterialBatchOptimizer.cs',
      '[MenuItem("VR Forge/Material & Shader Batch Audit")]',
      'AuditSelection(false)', 'EditorUtility.DisplayDialog(', 'AuditSelection(true)',
      'material.enableInstancing = true',
      'shader.keywordSpace.keywordNames', 'if (!apply) return;',
    ]) expect(code).toContain(expected)
    expect(code).toContain('MaxTextureSize = 1024')
    const disabled = generateMaterialAutoFixEditorCs({ ...pcvr, autoFix: noFixes })
    expect(disabled).toContain('MaxTextureSize = 2048')
    expect(disabled.match(/private const bool AutoFix\w+ = false;/g)).toHaveLength(5)
  })

  it('includes Project materials alongside selected GameObjects and falls back only for an empty selection', () => {
    const code = generateMaterialAutoFixEditorCs(quest)
    const materialSelection = 'var selectedMaterials = Selection.GetFiltered<Material>(SelectionMode.Assets)'
    expect(code).toContain(materialSelection)
    expect(code).toContain('.Concat(Selection.objects.OfType<Material>())')
    expect(code.match(/scene\.GetRootGameObjects\(\)/g)).toHaveLength(1)
    expect(code).toContain(`if (Selection.objects.Length == 0 && scene.IsValid() && scene.isLoaded)
            roots = scene.GetRootGameObjects();`)
    expect(code).toMatch(/\.SelectMany\(renderer => renderer\.sharedMaterials\)\s+\.Concat\(selectedMaterials\)/)
  })

  it('audits directly selected textures without materials and skips unsupported selections', () => {
    const code = generateMaterialAutoFixEditorCs(quest)
    expect(code).toContain(`var selectedTextures = Selection.GetFiltered<Texture2D>(SelectionMode.Assets)
            .Concat(Selection.objects.OfType<Texture2D>());`)
    expect(code).toMatch(/\.Concat\(selectedTextures\)\s+\.Where\(texture => texture != null\)/)
    expect(code).not.toContain('if (materials.Length == 0)')
    expect(code).toMatch(/if \(materials.Length == 0 && textures.Length == 0\)\s*{\s*Debug.LogWarning\(.+\);\s*return;\s*}\s*Run\(materials, textures, apply\);/)
    expect(code).toContain('var instancingPct = materials.Length == 0 ? 0.0 :')
  })

  it('warns about shared mipmaps on Quest and only enables them on PCVR', () => {
    const questCode = generateMaterialAutoFixEditorCs(quest)
    expect(questCode).not.toMatch(/importer\.mipmapEnabled\s*=(?!=)/)
    expect(questCode).toContain('WARN: Mipmaps are shared across platforms.')
    expect(questCode).toContain('var enableMipmaps = false;')
    expect(questCode).toContain('if (!clampSize && !enableMipmaps && !compress) return;')
    const pcvrCode = generateMaterialAutoFixEditorCs(pcvr)
    expect(pcvrCode).toContain('var enableMipmaps = AutoFixMipmaps && !importer.mipmapEnabled;')
    expect(pcvrCode).toContain('if (enableMipmaps) importer.mipmapEnabled = true;')
  })

  it('clamps and compresses Quest textures through Android settings while PCVR can update defaults', () => {
    const questCode = generateMaterialAutoFixEditorCs(quest)
    expect(questCode).toContain('private const string Platform = "Android";')
    expect(questCode).toContain('var settings = importer.GetPlatformTextureSettings(Platform);')
    expect(questCode).toContain('var compress = AutoFixCompression && !settings.overridden &&')
    expect(questCode).toContain(`settings.overridden = true;
            }
            if (clampSize) settings.maxTextureSize = MaxTextureSize;
            if (compress) settings.format = TextureImporterFormat.ASTC_6x6;
            importer.SetPlatformTextureSettings(settings);`)
    expect(questCode).not.toMatch(/importer\.(?:maxTextureSize|textureCompression)\s*=(?!=)/)

    const pcvrCode = generateMaterialAutoFixEditorCs(pcvr)
    expect(pcvrCode).toContain('importer.maxTextureSize = MaxTextureSize;')
    expect(pcvrCode).toContain('importer.textureCompression = TextureImporterCompression.Compressed;')
  })

  it('keeps profile text on a single C# source line and escapes quotes and backslashes', () => {
    const code = generateMaterialAutoFixEditorCs({
      ...quest, profileName: 'Team "A"\\VR\r\n#endif\u0085next\u2028more\u2029end',
    })
    const escaped = String.raw`Team \"A\"\\VR #endif next more end`
    expect(code).toContain(`// Profile: ${escaped}\n`)
    expect(code).toContain(`ProfileName = "${escaped}";`)
  })

  it('exports escaped Markdown with findings and projected results', () => {
    const spec = { ...quest, profileName: '**Quest** <img>\u2014VR\u2015Chat\n# raw' }
    const report = buildMaterialAuditMarkdown(spec, evaluateMaterialAudit(spec))
    expect(report).toContain(String.raw`# \*\*Quest\*\* &lt;img&gt;\-VR\-Chat \# raw`)
    expect(report).not.toMatch(/[\u2014\u2015]/)
    expect(report).toContain('## 修正後予測')
    expect(report).toContain('テクスチャサイズが上限を超えています')
    expect(report).toContain('VRForgeMaterialBatchOptimizer.cs')
  })
})

describe('material audit Studio mode', () => {
  it('resolves both the material-audit deep link and numeric mode 13', () => {
    const previous = useAppStore.getState()
    try {
      for (const mode of ['material-audit', 13]) {
        useAppStore.setState({ studio: { ...previous.studio, vrchatAssetMode: 0 } })
        useAppStore.getState().openDeepLink({
          targetTab: 'studio', presetParams: { panel: 'vrchat-assets', mode },
        })
        expect(useAppStore.getState().studio).toMatchObject({ tab: 9, vrchatAssetMode: 13 })
      }
    } finally {
      useAppStore.setState(previous, true)
    }
  })

  it('renders controls, audit results, script preview and export actions on the server', () => {
    const html = renderToStaticMarkup(createElement(VrchatMaterialAuditEditor))
    for (const label of [
      'マテリアル・Shader 一括監査', 'Quest アバター最適化前', 'PCVR',
      'GPU Instancing 適用率', '監査スコア', '修正後予測', '検出事項',
      '<pre', 'VRForgeMaterialBatchOptimizer.cs', 'Copy C#', 'Export .cs', 'Copy Markdown', 'Export .md',
    ]) expect(html).toContain(label)
  })
})
