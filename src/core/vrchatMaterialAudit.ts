import { markdownText, normalizeDashes } from './content'
import { quoteCSharp } from './csharp'

export type MaterialAuditTarget = 'quest' | 'pcvr'
export type MaterialAuditKeywordRisk = 'low' | 'moderate' | 'high'
export type MaterialAuditSeverity = 'warn' | 'error'
export type MaterialAuditFindingCategory =
  | 'texture-size'
  | 'uncompressed-textures'
  | 'missing-mipmaps'
  | 'keyword-bloat'
  | 'transparent-overdraw'
  | 'gpu-instancing'

export interface MaterialAuditAutoFix {
  clampTextureSize: boolean
  enableMipmaps: boolean
  compressTextures: boolean
  enableInstancing: boolean
  stripUnusedKeywords: boolean
}

export interface MaterialAuditSpec {
  id?: string
  label?: string
  name?: string
  profileName: string
  target: MaterialAuditTarget
  materialCount: number
  uniqueShaderCount: number
  maxTextureSize: number
  uncompressedTextureCount: number
  mipmapMissingCount: number
  activeKeywordCount: number
  transparentMaterialCount: number
  gpuInstancingRatioPct: number
  autoFix: MaterialAuditAutoFix
  /** Flat aliases accepted from older drafts and external callers. */
  clampTextureSize?: boolean
  enableMipmaps?: boolean
  compressTextures?: boolean
  enableInstancing?: boolean
  stripUnusedKeywords?: boolean
  optimize?: Partial<MaterialAuditAutoFix>
}

export interface MaterialAuditFinding {
  id: string
  key: string
  category: MaterialAuditFindingCategory
  severity: MaterialAuditSeverity
  level: MaterialAuditSeverity
  title: string
  label: string
  message: string
  detail: string
  recommendation: string
  suggestion: string
  hint: string
  value: number
  threshold: number
  target: MaterialAuditTarget
}

export interface MaterialAuditResult {
  input: MaterialAuditSpec
  spec: MaterialAuditSpec
  normalized: MaterialAuditSpec
  estimatedVramMb: number
  estimatedSetPassCalls: number
  keywordVariantRisk: MaterialAuditKeywordRisk
  findings: MaterialAuditFinding[]
  score: number
  afterScore: number
  savedVramMb: number
  savedSetPassCalls: number
  afterVramMb: number
  afterSetPassCalls: number
  afterEstimatedVramMb: number
  afterEstimatedSetPassCalls: number
  afterSpec: MaterialAuditSpec
  projected: {
    savedVramMb: number
    savedSetPassCalls: number
    afterScore: number
    afterVramMb: number
    afterSetPassCalls: number
  }
}

export const MATERIAL_AUDIT_TARGET_LABELS: Readonly<Record<MaterialAuditTarget, string>> = {
  quest: 'Quest',
  pcvr: 'PCVR',
}

export const MATERIAL_AUDIT_RISK_LABELS: Readonly<Record<MaterialAuditKeywordRisk, string>> = {
  low: '低',
  moderate: '中',
  high: '高',
}

export const MATERIAL_AUDIT_TEXTURE_SIZES = [512, 1024, 2048, 4096] as const

export const MATERIAL_AUDIT_LIMITS = {
  quest: {
    maxTextureSize: 1024,
    uncompressedTextures: 0,
    missingMipmaps: 0,
    activeKeywords: 8,
    transparentMaterials: 4,
    gpuInstancingRatioPct: 70,
    keywordRiskModerate: 4,
    keywordRiskHigh: 16,
  },
  pcvr: {
    maxTextureSize: 2048,
    uncompressedTextures: 4,
    missingMipmaps: 1,
    activeKeywords: 24,
    transparentMaterials: 12,
    gpuInstancingRatioPct: 50,
    keywordRiskModerate: 8,
    keywordRiskHigh: 32,
  },
} as const

export const MATERIAL_AUDIT_DEFAULTS: MaterialAuditSpec = {
  profileName: 'Untitled Audit',
  target: 'quest',
  materialCount: 12,
  uniqueShaderCount: 4,
  maxTextureSize: 2048,
  uncompressedTextureCount: 0,
  mipmapMissingCount: 0,
  activeKeywordCount: 0,
  transparentMaterialCount: 0,
  gpuInstancingRatioPct: 0,
  autoFix: {
    clampTextureSize: true,
    enableMipmaps: true,
    compressTextures: true,
    enableInstancing: true,
    stripUnusedKeywords: true,
  },
}

const allAutoFix: MaterialAuditAutoFix = { ...MATERIAL_AUDIT_DEFAULTS.autoFix }

const preset = (
  id: string, profileName: string, values: Partial<MaterialAuditSpec>,
): MaterialAuditSpec & { id: string; label: string; name: string } => ({
  ...MATERIAL_AUDIT_DEFAULTS,
  ...values,
  id,
  label: profileName,
  name: profileName,
  profileName,
  autoFix: { ...allAutoFix, ...(values.autoFix ?? {}) },
})

export const MATERIAL_AUDIT_PRESETS: readonly (MaterialAuditSpec & { id: string; label: string; name: string })[] = [
  preset('quest-avatar-preopt', 'Quest アバター最適化前', {
    target: 'quest',
    materialCount: 24,
    uniqueShaderCount: 9,
    maxTextureSize: 4096,
    uncompressedTextureCount: 6,
    mipmapMissingCount: 4,
    activeKeywordCount: 18,
    transparentMaterialCount: 8,
    gpuInstancingRatioPct: 20,
  }),
  preset('pcvr-world-bulk', 'PCVR ワールド量産セット', {
    target: 'pcvr',
    materialCount: 64,
    uniqueShaderCount: 12,
    maxTextureSize: 2048,
    uncompressedTextureCount: 8,
    mipmapMissingCount: 2,
    activeKeywordCount: 28,
    transparentMaterialCount: 16,
    gpuInstancingRatioPct: 35,
  }),
  preset('optimized-reference', '軽量化済みリファレンス', {
    target: 'quest',
    materialCount: 10,
    uniqueShaderCount: 3,
    maxTextureSize: 1024,
    uncompressedTextureCount: 0,
    mipmapMissingCount: 0,
    activeKeywordCount: 3,
    transparentMaterialCount: 1,
    gpuInstancingRatioPct: 85,
  }),
]

const record = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {}

const finiteNumber = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined

const clampNumber = (value: unknown, min: number, max: number, fallback: number) => {
  const parsed = finiteNumber(value)
  return Math.max(min, Math.min(max, parsed ?? fallback))
}

const clampInteger = (value: unknown, min: number, max: number, fallback: number) =>
  Math.round(clampNumber(value, min, max, fallback))

const round = (value: number, digits = 2) => {
  const factor = 10 ** digits
  const rounded = Math.round((Number.isFinite(value) ? value : 0) * factor) / factor
  return Object.is(rounded, -0) ? 0 : rounded
}

function nearestTextureSize(value: unknown, fallback: number) {
  const parsed = finiteNumber(value)
  if (parsed === undefined) return fallback
  const clamped = Math.max(512, Math.min(4096, parsed))
  let best: number = MATERIAL_AUDIT_TEXTURE_SIZES[0]
  for (const size of MATERIAL_AUDIT_TEXTURE_SIZES) {
    if (Math.abs(size - clamped) < Math.abs(best - clamped)) best = size
  }
  return best
}

const flag = (sources: Record<string, unknown>[], keys: string[], fallback: boolean) => {
  for (const source of sources) {
    for (const key of keys) {
      const value = source[key]
      if (typeof value === 'boolean') return value
    }
  }
  return fallback
}

export function normalizeMaterialAuditSpec(raw: unknown): MaterialAuditSpec {
  const input = record(raw)
  const autoFixSource = record(input.autoFix)
  const optimizeSource = record(input.optimize)
  const sources = [autoFixSource, optimizeSource, input]
  const profileName = typeof input.profileName === 'string' && input.profileName.trim()
    ? input.profileName
    : MATERIAL_AUDIT_DEFAULTS.profileName
  const defaults = MATERIAL_AUDIT_DEFAULTS
  return {
    profileName,
    target: input.target === 'pcvr' ? 'pcvr' : 'quest',
    materialCount: clampInteger(input.materialCount, 1, 500, defaults.materialCount),
    uniqueShaderCount: clampInteger(input.uniqueShaderCount, 1, 100, defaults.uniqueShaderCount),
    maxTextureSize: nearestTextureSize(input.maxTextureSize, defaults.maxTextureSize),
    uncompressedTextureCount: clampInteger(input.uncompressedTextureCount, 0, 200, defaults.uncompressedTextureCount),
    mipmapMissingCount: clampInteger(input.mipmapMissingCount, 0, 200, defaults.mipmapMissingCount),
    activeKeywordCount: clampInteger(input.activeKeywordCount, 0, 512, defaults.activeKeywordCount),
    transparentMaterialCount: clampInteger(input.transparentMaterialCount, 0, 100, defaults.transparentMaterialCount),
    gpuInstancingRatioPct: round(clampNumber(input.gpuInstancingRatioPct, 0, 100, defaults.gpuInstancingRatioPct), 1),
    autoFix: {
      clampTextureSize: flag(sources, ['clampTextureSize', 'maxTextureSizeClamp', 'limitMaxTextureSize', 'autoFixTextureSize'], defaults.autoFix.clampTextureSize),
      enableMipmaps: flag(sources, ['enableMipmaps', 'mipmapEnabled', 'autoFixMipmaps', 'fixMipmaps'], defaults.autoFix.enableMipmaps),
      compressTextures: flag(sources, ['compressTextures', 'enableCompression', 'textureCompression', 'autoFixCompression'], defaults.autoFix.compressTextures),
      enableInstancing: flag(sources, ['enableInstancing', 'enableGpuInstancing', 'gpuInstancing', 'autoFixInstancing'], defaults.autoFix.enableInstancing),
      stripUnusedKeywords: flag(sources, ['stripUnusedKeywords', 'stripKeywords', 'keywordStrip', 'autoFixKeywords', 'stripUnusedShaderKeywords'], defaults.autoFix.stripUnusedKeywords),
    },
  }
}

function keywordVariantRisk(spec: MaterialAuditSpec): MaterialAuditKeywordRisk {
  const limits = MATERIAL_AUDIT_LIMITS[spec.target]
  if (spec.activeKeywordCount > limits.keywordRiskHigh) return 'high'
  if (spec.activeKeywordCount > limits.keywordRiskModerate) return 'moderate'
  return 'low'
}

// Estimate two square textures per material unless the input counts imply more.
const texturesPerMaterial = 2
const mipFactor = 4 / 3

function estimateVramMb(spec: MaterialAuditSpec, totalTextures: number) {
  const pixels = spec.maxTextureSize * spec.maxTextureSize
  const uncompressed = spec.uncompressedTextureCount
  const compressed = totalTextures - uncompressed
  const averageMipFactor = 1 + (mipFactor - 1) * (1 - spec.mipmapMissingCount / totalTextures)
  const textureMb = pixels * averageMipFactor * (compressed * 0.5 + uncompressed * 4) / (1024 * 1024)
  const overheadMb = spec.materialCount * 0.02 + spec.uniqueShaderCount * 0.05
  return round(textureMb + overheadMb, 2)
}

function estimateSetPassCalls(spec: MaterialAuditSpec) {
  const base = spec.materialCount + spec.transparentMaterialCount + spec.uniqueShaderCount * 0.25
  const instancingFactor = 1 - (spec.gpuInstancingRatioPct / 100) * 0.35
  return Math.max(1, Math.round(base * instancingFactor))
}

function evaluateFindings(spec: MaterialAuditSpec): MaterialAuditFinding[] {
  const limits = MATERIAL_AUDIT_LIMITS[spec.target]
  const findings: MaterialAuditFinding[] = []
  const add = (
    id: string, category: MaterialAuditFindingCategory, severity: MaterialAuditSeverity,
    title: string, message: string, recommendation: string, value: number, threshold: number,
  ) => {
    findings.push({
      id, key: id, category, severity, level: severity,
      title, label: title, message, detail: message,
      recommendation, suggestion: recommendation, hint: recommendation,
      value, threshold, target: spec.target,
    })
  }

  if (spec.maxTextureSize > limits.maxTextureSize) {
    add(
      'texture-size', 'texture-size',
      spec.maxTextureSize >= limits.maxTextureSize * 2 ? 'error' : 'warn',
      'テクスチャサイズが上限を超えています',
      `最大テクスチャ ${spec.maxTextureSize}px が ${MATERIAL_AUDIT_TARGET_LABELS[spec.target]} の目安 ${limits.maxTextureSize}px を超えています。`,
      `TextureImporter の maxTextureSize を ${limits.maxTextureSize} 以下に制限してください。`,
      spec.maxTextureSize, limits.maxTextureSize,
    )
  }
  if (spec.uncompressedTextureCount > limits.uncompressedTextures) {
    add(
      'uncompressed-textures', 'uncompressed-textures',
      spec.uncompressedTextureCount > Math.max(8, limits.uncompressedTextures * 4) ? 'error' : 'warn',
      '非圧縮テクスチャが残っています',
      `非圧縮テクスチャ ${spec.uncompressedTextureCount} 枚が ${MATERIAL_AUDIT_TARGET_LABELS[spec.target]} の許容 ${limits.uncompressedTextures} 枚を超えています。`,
      'TextureImporterCompression.Compressed へ変更し、メモリ使用量を削減してください。',
      spec.uncompressedTextureCount, limits.uncompressedTextures,
    )
  }
  if (spec.mipmapMissingCount > limits.missingMipmaps) {
    add(
      'missing-mipmaps', 'missing-mipmaps',
      spec.mipmapMissingCount > Math.max(4, limits.missingMipmaps * 4) ? 'error' : 'warn',
      'Mipmap が無効なテクスチャがあります',
      `Mipmap なしテクスチャ ${spec.mipmapMissingCount} 枚が許容 ${limits.missingMipmaps} 枚を超えています。`,
      'mipmapEnabled を有効化し、遠景のちらつきとキャッシュ負荷を抑えてください。',
      spec.mipmapMissingCount, limits.missingMipmaps,
    )
  }
  if (spec.activeKeywordCount > limits.activeKeywords) {
    add(
      'keyword-bloat', 'keyword-bloat',
      spec.activeKeywordCount > limits.activeKeywords * 2 ? 'error' : 'warn',
      'Shader キーワードが過剰です',
      `有効キーワード ${spec.activeKeywordCount} 件が ${MATERIAL_AUDIT_TARGET_LABELS[spec.target]} の目安 ${limits.activeKeywords} 件を超えています。`,
      '使っていないキーワードを削除し、シェーダーバリアントの増加を抑えてください。',
      spec.activeKeywordCount, limits.activeKeywords,
    )
  }
  if (spec.transparentMaterialCount > limits.transparentMaterials) {
    add(
      'transparent-overdraw', 'transparent-overdraw',
      spec.transparentMaterialCount > limits.transparentMaterials * 2 ? 'error' : 'warn',
      '透過マテリアルによるオーバードローが多めです',
      `透過マテリアル ${spec.transparentMaterialCount} 件が ${MATERIAL_AUDIT_TARGET_LABELS[spec.target]} の目安 ${limits.transparentMaterials} 件を超えています。`,
      'Cutout への置換やアトラス統合で透過パスと重なりを削減してください。',
      spec.transparentMaterialCount, limits.transparentMaterials,
    )
  }
  if (spec.gpuInstancingRatioPct < limits.gpuInstancingRatioPct) {
    add(
      'gpu-instancing', 'gpu-instancing',
      spec.gpuInstancingRatioPct === 0 && spec.materialCount >= 16 ? 'error' : 'warn',
      'GPU Instancing の適用率が低いです',
      `GPU Instancing 適用率 ${spec.gpuInstancingRatioPct}% が ${MATERIAL_AUDIT_TARGET_LABELS[spec.target]} の目標 ${limits.gpuInstancingRatioPct}% を下回っています。`,
      'enableInstancing を有効化し、同一マテリアルの描画をまとめてください。',
      spec.gpuInstancingRatioPct, limits.gpuInstancingRatioPct,
    )
  }
  return findings
}

function scoreFor(spec: MaterialAuditSpec, findings: MaterialAuditFinding[]) {
  const limits = MATERIAL_AUDIT_LIMITS[spec.target]
  let penalty = 0
  for (const finding of findings) {
    if (finding.category === 'texture-size') {
      const ratio = spec.maxTextureSize / limits.maxTextureSize
      penalty += Math.min(25, 10 + (ratio - 1) * 15)
    } else if (finding.category === 'uncompressed-textures') {
      penalty += Math.min(20, 8 + (spec.uncompressedTextureCount - limits.uncompressedTextures) * 2)
    } else if (finding.category === 'missing-mipmaps') {
      penalty += Math.min(15, 6 + (spec.mipmapMissingCount - limits.missingMipmaps) * 1.5)
    } else if (finding.category === 'keyword-bloat') {
      penalty += Math.min(20, 8 + (spec.activeKeywordCount - limits.activeKeywords) * 0.5)
    } else if (finding.category === 'transparent-overdraw') {
      penalty += Math.min(10, 5 + (spec.transparentMaterialCount - limits.transparentMaterials))
    } else if (finding.category === 'gpu-instancing') {
      const deficit = (limits.gpuInstancingRatioPct - spec.gpuInstancingRatioPct) / limits.gpuInstancingRatioPct
      penalty += Math.min(12, Math.max(0, deficit) * 12)
    }
  }
  return Math.round(Math.max(0, Math.min(100, 100 - penalty)))
}

function autoFixedSpec(spec: MaterialAuditSpec): MaterialAuditSpec {
  const limits = MATERIAL_AUDIT_LIMITS[spec.target]
  const { autoFix } = spec
  return {
    ...spec,
    maxTextureSize: autoFix.clampTextureSize
      ? (nearestTextureSize(Math.min(spec.maxTextureSize, limits.maxTextureSize), limits.maxTextureSize))
      : spec.maxTextureSize,
    uncompressedTextureCount: autoFix.compressTextures ? 0 : spec.uncompressedTextureCount,
    mipmapMissingCount: autoFix.enableMipmaps ? 0 : spec.mipmapMissingCount,
    activeKeywordCount: autoFix.stripUnusedKeywords
      ? Math.min(spec.activeKeywordCount, limits.activeKeywords)
      : spec.activeKeywordCount,
    gpuInstancingRatioPct: autoFix.enableInstancing
      ? Math.max(spec.gpuInstancingRatioPct, limits.gpuInstancingRatioPct)
      : spec.gpuInstancingRatioPct,
  }
}

export const normalizeMaterialAuditInput = normalizeMaterialAuditSpec

export function evaluateMaterialAudit(input: Partial<MaterialAuditSpec> = {}): MaterialAuditResult {
  const spec = normalizeMaterialAuditSpec(input)
  const findings = evaluateFindings(spec)
  const totalTextures = Math.max(spec.materialCount * texturesPerMaterial, spec.uncompressedTextureCount, spec.mipmapMissingCount)
  const estimatedVramMb = estimateVramMb(spec, totalTextures)
  const estimatedSetPassCalls = estimateSetPassCalls(spec)
  const score = scoreFor(spec, findings)

  const afterSpec = autoFixedSpec(spec)
  const afterFindings = evaluateFindings(afterSpec)
  const afterVramMb = estimateVramMb(afterSpec, totalTextures)
  const afterSetPassCalls = estimateSetPassCalls(afterSpec)
  const afterScore = scoreFor(afterSpec, afterFindings)

  const savedVramMb = round(Math.max(0, estimatedVramMb - afterVramMb), 2)
  const savedSetPassCalls = Math.max(0, estimatedSetPassCalls - afterSetPassCalls)
  return {
    input: spec,
    spec,
    normalized: spec,
    estimatedVramMb,
    estimatedSetPassCalls,
    keywordVariantRisk: keywordVariantRisk(spec),
    findings,
    score,
    afterScore,
    savedVramMb,
    savedSetPassCalls,
    afterVramMb,
    afterSetPassCalls,
    afterEstimatedVramMb: afterVramMb,
    afterEstimatedSetPassCalls: afterSetPassCalls,
    afterSpec,
    projected: {
      savedVramMb, savedSetPassCalls, afterScore, afterVramMb, afterSetPassCalls,
    },
  }
}

function safeProfileName(value: unknown) {
  const text = typeof value === 'string' ? value : ''
  return text
    .replace(/[\r\n\u0085\u2028\u2029]+/g, ' ')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .trim() || MATERIAL_AUDIT_DEFAULTS.profileName
}

function csharpCommentText(value: string) {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
}

export function generateMaterialAutoFixEditorCs(rawSpec: Partial<MaterialAuditSpec>): string {
  const spec = normalizeMaterialAuditSpec(rawSpec)
  const profile = normalizeDashes(safeProfileName(spec.profileName))
  const limits = MATERIAL_AUDIT_LIMITS[spec.target]
  const isQuestTarget = spec.target === 'quest'
  const mipmapCheck = isQuestTarget ? `        if (AutoFixMipmaps && !importer.mipmapEnabled)
            lines.Add("  WARN: Mipmaps are shared across platforms. Review this texture manually before enabling them.");
        var enableMipmaps = false;` : `        var enableMipmaps = AutoFixMipmaps && !importer.mipmapEnabled;`
  const textureFixes = isQuestTarget ? `        if (clampSize || compress)
        {
            if (!settings.overridden)
            {
                importer.GetDefaultPlatformTextureSettings().CopyTo(settings);
                settings.name = Platform;
                settings.overridden = true;
            }
            if (clampSize) settings.maxTextureSize = MaxTextureSize;
            if (compress) settings.format = TextureImporterFormat.ASTC_6x6;
            importer.SetPlatformTextureSettings(settings);
        }` : `        if (clampSize && settings.overridden)
        {
            settings.maxTextureSize = MaxTextureSize;
            importer.SetPlatformTextureSettings(settings);
        }
        else if (clampSize)
        {
            importer.maxTextureSize = MaxTextureSize;
        }
        if (compress) importer.textureCompression = TextureImporterCompression.Compressed;
        if (enableMipmaps) importer.mipmapEnabled = true;`
  return `// VRForgeMaterialBatchOptimizer.cs
// Profile: ${csharpCommentText(profile)}
// applyFixes=false performs the dry-run audit; applyFixes=true applies enabled batch fixes.
#if UNITY_EDITOR
using System;
using System.Collections.Generic;
using System.Linq;
using UnityEditor;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.SceneManagement;

public static class VRForgeMaterialBatchOptimizer
{
    private const string ProfileName = ${quoteCSharp(profile)};
    private const string Platform = "${isQuestTarget ? 'Android' : 'Standalone'}";
    private const int MaxTextureSize = ${limits.maxTextureSize};
    private const bool AutoFixMaxTextureSize = ${spec.autoFix.clampTextureSize};
    private const bool AutoFixMipmaps = ${spec.autoFix.enableMipmaps};
    private const bool AutoFixCompression = ${spec.autoFix.compressTextures};
    private const bool AutoFixInstancing = ${spec.autoFix.enableInstancing};
    private const bool AutoFixKeywords = ${spec.autoFix.stripUnusedKeywords};

    [MenuItem("VR Forge/Material & Shader Batch Audit")]
    public static void AuditDryRun()
    {
        AuditSelection(false);
    }

    [MenuItem("VR Forge/Apply Material & Shader Batch Fixes")]
    public static void ApplyAutoFixes()
    {
        if (EditorUtility.DisplayDialog(
            "VR Forge Material Batch Audit",
            "Run the dry-run audit for this selection first. Apply enabled fixes to writable project assets? Shared assets can affect other objects.",
            "Apply Fixes", "Cancel"))
        {
            AuditSelection(true);
        }
    }

    private static void AuditSelection(bool apply)
    {
        var scene = SceneManager.GetActiveScene();
        var roots = Selection.gameObjects;
        var selectedMaterials = Selection.GetFiltered<Material>(SelectionMode.Assets)
            .Concat(Selection.objects.OfType<Material>())
            .Where(material => material != null)
            .ToArray();
        var selectedTextures = Selection.GetFiltered<Texture2D>(SelectionMode.Assets)
            .Concat(Selection.objects.OfType<Texture2D>());
        if (Selection.objects.Length == 0 && scene.IsValid() && scene.isLoaded)
            roots = scene.GetRootGameObjects();

        var materials = roots
            .SelectMany(root => root.GetComponentsInChildren<Renderer>(true))
            .SelectMany(renderer => renderer.sharedMaterials)
            .Concat(selectedMaterials)
            .Where(material => material != null)
            .Distinct()
            .OrderBy(material => AssetDatabase.GetAssetPath(material), StringComparer.Ordinal)
            .ThenBy(material => material.name, StringComparer.Ordinal)
            .ToArray();

        // Include direct selections and material properties, skipping unrelated shader dependencies.
        var textures = materials.Where(material => material.shader != null)
            .SelectMany(material => material.GetTexturePropertyNames()
                .Select(property => material.GetTexture(property)))
            .Concat(selectedTextures)
            .Where(texture => texture != null)
            .Select(texture => AssetDatabase.GetAssetPath(texture))
            .Where(path => !string.IsNullOrEmpty(path))
            .Distinct(StringComparer.Ordinal)
            .OrderBy(path => path, StringComparer.Ordinal)
            .Select(path => AssetImporter.GetAtPath(path) as TextureImporter)
            .Where(importer => importer != null)
            .ToArray();

        if (materials.Length == 0 && textures.Length == 0)
        {
            Debug.LogWarning("[VR Forge] No materials or importable textures found in the selection or active scene.");
            return;
        }
        Run(materials, textures, apply);
    }

    private static void Run(Material[] materials, TextureImporter[] textures, bool apply)
    {
        var shaders = materials.Select(material => material.shader).Where(shader => shader != null).Distinct();
        var keywordCount = materials.SelectMany(material => material.shaderKeywords).Distinct(StringComparer.Ordinal).Count();
        var transparent = materials.Count(material => material.renderQueue > (int)RenderQueue.GeometryLast);
        var instancingPct = materials.Length == 0 ? 0.0 : 100.0 * materials.Count(material => material.enableInstancing) / materials.Length;
        var uncompressed = textures.Count(importer => !importer.GetPlatformTextureSettings(Platform).overridden &&
            importer.textureCompression == TextureImporterCompression.Uncompressed);
        var missingMipmaps = textures.Count(importer => !importer.mipmapEnabled);
        var lines = new List<string>
        {
            "[VR Forge] " + ProfileName + " (" + Platform + ") " + (apply ? "APPLY" : "DRY RUN"),
            $"Materials={materials.Length}, Shaders={shaders.Count()}, Keywords={keywordCount}, " +
                $"Transparent={transparent}, Instancing={instancingPct:F1}%, Texture importers={textures.Length}, " +
                $"Uncompressed (default settings)={uncompressed}, Missing mipmaps={missingMipmaps}"
        };
        if (keywordCount > ${limits.activeKeywords}) lines.Add("WARN: active keyword budget exceeded.");
        if (transparent > ${limits.transparentMaterials}) lines.Add("WARN: transparent material budget exceeded.");
        if (materials.Length > 0 && instancingPct < ${limits.gpuInstancingRatioPct}) lines.Add("WARN: GPU instancing below target.");
        if (uncompressed > ${limits.uncompressedTextures}) lines.Add("WARN: uncompressed texture budget exceeded.");
        if (missingMipmaps > ${limits.missingMipmaps}) lines.Add("WARN: missing mipmap budget exceeded.");
        foreach (var material in materials)
            AuditMaterial(material, apply, lines);
        foreach (var importer in textures)
            AuditTexture(importer, apply, lines);

        Debug.Log(string.Join("\\n", lines));
    }

    private static bool CanEdit(string path)
    {
        return path.StartsWith("Assets/", StringComparison.Ordinal) && AssetDatabase.IsOpenForEdit(path);
    }

    private static void AuditMaterial(Material material, bool apply, List<string> lines)
    {
        var shader = material.shader;
        if (shader == null)
        {
            lines.Add(material.name + ": missing shader");
            return;
        }

        var current = material.shaderKeywords;
        // Preserve all keywords declared by the material's shader, regardless of property names.
        var declared = new HashSet<string>(shader.keywordSpace.keywordNames, StringComparer.Ordinal);
        var stale = current.Where(keyword => !declared.Contains(keyword)).ToArray();
        lines.Add($"{material.name}: shader={shader.name}, queue={material.renderQueue}, " +
            $"instancing={material.enableInstancing}, keywords={current.Length}, stale=[{string.Join(", ", stale)}]");

        var enableInstancing = AutoFixInstancing && !material.enableInstancing;
        var stripKeywords = AutoFixKeywords && stale.Length > 0;
        if (!enableInstancing && !stripKeywords) return;

        var path = AssetDatabase.GetAssetPath(material);
        if (!path.EndsWith(".mat", StringComparison.OrdinalIgnoreCase) || !CanEdit(path))
        {
            lines.Add("  Skipped: requires a writable project .mat asset.");
            return;
        }
        lines.Add($"  Fixes: enableInstancing={enableInstancing}, stripUnusedKeywords={stripKeywords}");
        if (!apply) return;

        Undo.RecordObject(material, "VR Forge Material Audit");
        if (enableInstancing) material.enableInstancing = true;
        if (stripKeywords)
            material.shaderKeywords = current.Where(declared.Contains).ToArray();
        EditorUtility.SetDirty(material);
        AssetDatabase.SaveAssetIfDirty(material);
    }

    private static void AuditTexture(TextureImporter importer, bool apply, List<string> lines)
    {
        var path = importer.assetPath;
        var settings = importer.GetPlatformTextureSettings(Platform);
        var maxSize = settings.overridden ? settings.maxTextureSize : importer.maxTextureSize;
        lines.Add($"{path}: maxTextureSize={maxSize}, mipmapEnabled={importer.mipmapEnabled}, " +
            $"textureCompression={importer.textureCompression}, format={settings.format}, override={settings.overridden}");

        var oversized = maxSize > MaxTextureSize;
        if (oversized) lines.Add($"  WARN: texture size exceeds {MaxTextureSize}px.");
        var clampSize = AutoFixMaxTextureSize && oversized;
${mipmapCheck}
        // Keep explicitly authored platform formats. Only compress textures using default settings.
        var compress = AutoFixCompression && !settings.overridden &&
            importer.textureCompression == TextureImporterCompression.Uncompressed;
        if (AutoFixCompression && settings.overridden)
            lines.Add("  Review compression manually: platform override is enabled.");
        if (!clampSize && !enableMipmaps && !compress) return;
        if (!CanEdit(path))
        {
            lines.Add("  Skipped: requires a writable project texture.");
            return;
        }
        lines.Add($"  Fixes: clamp to {MaxTextureSize}px={clampSize}, enable mipmaps={enableMipmaps}, compress={compress}");
        if (!apply) return;

${textureFixes}
        importer.SaveAndReimport();
    }
}
#endif
`
}

export function buildMaterialAuditMarkdown(spec: Partial<MaterialAuditSpec>, result: MaterialAuditResult): string {
  const normalized = normalizeMaterialAuditSpec(spec)
  const profile = markdownText(safeProfileName(normalized.profileName))
  const yesNo = (value: boolean) => value ? '有効' : '無効'
  const findingLines = result.findings.length
    ? result.findings.flatMap(finding => [
      `- [${finding.severity.toUpperCase()}] ${markdownText(finding.title)}: ${markdownText(finding.message)}`,
      `  - 推奨: ${markdownText(finding.recommendation)}`,
    ])
    : ['- 問題は検出されませんでした。']
  const lines = [
    `# ${profile} マテリアル・Shader 監査`,
    '',
    `- ターゲット: ${MATERIAL_AUDIT_TARGET_LABELS[normalized.target]}`,
    `- マテリアル数: ${normalized.materialCount}`,
    `- ユニーク Shader 数: ${normalized.uniqueShaderCount}`,
    `- 最大テクスチャサイズ: ${normalized.maxTextureSize}px`,
    `- 非圧縮テクスチャ: ${normalized.uncompressedTextureCount}`,
    `- Mipmap なし: ${normalized.mipmapMissingCount}`,
    `- 有効キーワード: ${normalized.activeKeywordCount}`,
    `- 透過マテリアル: ${normalized.transparentMaterialCount}`,
    `- GPU Instancing 適用率: ${normalized.gpuInstancingRatioPct}%`,
    '',
    '## 監査スコアと推定値',
    '',
    `- 監査スコア: ${result.score} / 100`,
    `- 推定 VRAM: ${result.estimatedVramMb} MB`,
    `- 推定 SetPass コール: ${result.estimatedSetPassCalls}`,
    `- キーワードバリアントリスク: ${MATERIAL_AUDIT_RISK_LABELS[result.keywordVariantRisk]}`,
    '',
    '## 修正後予測',
    '',
    `- 修正後スコア: ${result.afterScore} / 100`,
    `- 修正後推定 VRAM: ${result.afterVramMb} MB`,
    `- 修正後推定 SetPass コール: ${result.afterSetPassCalls}`,
    `- VRAM 削減: ${result.savedVramMb} MB`,
    `- SetPass 削減: ${result.savedSetPassCalls}`,
    `- 最大テクスチャサイズ制限: ${yesNo(normalized.autoFix.clampTextureSize)}`,
    `- Mipmap 有効化: ${yesNo(normalized.autoFix.enableMipmaps)}`,
    `- テクスチャ圧縮: ${yesNo(normalized.autoFix.compressTextures)}`,
    `- GPU Instancing 有効化: ${yesNo(normalized.autoFix.enableInstancing)}`,
    `- 未使用キーワード整理: ${yesNo(normalized.autoFix.stripUnusedKeywords)}`,
    '',
    '修正後の値は、予算超過分のキーワードを整理でき、GPU Instancing が目標値に達すると仮定した推定値です。',
    '',
    '## 検出事項',
    '',
    ...findingLines,
    '',
    '## Unity Editor 自動修正スクリプト',
    '',
    '`VRForgeMaterialBatchOptimizer.cs` を Unity プロジェクトの `Assets/Editor/` に配置し、',
    '`VR Forge/Material & Shader Batch Audit` のドライラン結果を Console で確認し、',
    '`VR Forge/Apply Material & Shader Batch Fixes` で修正を適用してください。',
    '',
  ]
  return normalizeDashes(lines.join('\n'))
}
