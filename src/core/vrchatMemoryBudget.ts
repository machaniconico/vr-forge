import { markdownText } from './content'
import { quoteCSharp } from './csharp'
import type { GeneratedFile } from './generators'
import { safeName } from './safeName'

export type MemoryAssetKind = 'avatar' | 'world'
export type MemoryTarget = 'pc' | 'quest' | 'both'
export type PcTextureFormat = 'BC7' | 'DXT5' | 'RGBA32'
export type QuestTextureFormat = 'ASTC_6x6' | 'ASTC_4x4' | 'ASTC_8x8' | 'RGBA32'
export type MeshCompressionLevel = 'Off' | 'Low' | 'Medium' | 'High'
export type LightmapResolution = 512 | 1024 | 2048
type MemoryPlatform = Exclude<MemoryTarget, 'both'>
type MemoryStatus = 'ok' | 'warn' | 'over'

export interface VrchatMemoryBudgetInput {
  id?: string
  label?: string
  assetName: string
  kind: MemoryAssetKind
  target: MemoryTarget
  textures: {
    count4k: number
    count2k: number
    count1k: number
    count512: number
    useMipmaps: boolean
    pcFormat: PcTextureFormat
    questFormat: QuestTextureFormat
  }
  mesh: { triangles: number; blendShapeCount: number; compression: MeshCompressionLevel }
  audioMb: number
  lightmaps: { count: number; size: LightmapResolution }
  optimize: {
    downscale4kTo2k: boolean
    downscale2kTo1k: boolean
    compressQuestAstc6x6: boolean
    enableMeshCompression: boolean
    trimUnusedBlendShapes: boolean
  }
}

export const VRCHAT_MEMORY_LIMITS = {
  avatar: {
    pc: { vramWarn: 75, vramLimit: 150, dlWarn: 100, dlLimit: 200 },
    quest: { vramWarn: 25, vramLimit: 40, dlWarn: 7, dlLimit: 10 },
  },
  world: {
    pc: { vramWarn: 350, vramLimit: 512, dlWarn: 300, dlLimit: 500 },
    quest: { vramWarn: 110, vramLimit: 160, dlWarn: 70, dlLimit: 100 },
  },
} as const

export const MEMORY_KIND_LABELS = { avatar: 'アバター', world: 'ワールド' } as const
export const MEMORY_TARGET_LABELS = { pc: 'PC', quest: 'Quest', both: 'PC + Quest' } as const
export const MEMORY_STATUS_LABELS = { ok: '予算内', warn: '要注意', over: '予算超過' } as const
export const PC_TEXTURE_FORMATS = ['BC7', 'DXT5', 'RGBA32'] as const
export const QUEST_TEXTURE_FORMATS = ['ASTC_6x6', 'ASTC_4x4', 'ASTC_8x8', 'RGBA32'] as const
export const MESH_COMPRESSION_LEVELS = ['Off', 'Low', 'Medium', 'High'] as const
export const LIGHTMAP_RESOLUTIONS = [512, 1024, 2048] as const
export const MEMORY_TEXTURE_SIZES = { count4k: 4096, count2k: 2048, count1k: 1024, count512: 512 } as const

const baseTextures = {
  count4k: 0, count2k: 0, count1k: 0, count512: 0,
  useMipmaps: true, pcFormat: 'BC7', questFormat: 'ASTC_6x6',
} as const
const noOptimization = {
  downscale4kTo2k: false, downscale2kTo1k: false, compressQuestAstc6x6: false,
  enableMeshCompression: false, trimUnusedBlendShapes: false,
}

export const VRCHAT_MEMORY_PRESETS: readonly (VrchatMemoryBudgetInput & { id: string; label: string })[] = [
  {
    id: 'booth-avatar', label: 'BOOTH アバター標準', assetName: 'BoothAvatar', kind: 'avatar', target: 'both',
    textures: { ...baseTextures, count4k: 2, count2k: 6, count1k: 4, questFormat: 'ASTC_4x4' },
    mesh: { triangles: 70000, blendShapeCount: 40, compression: 'Off' },
    audioMb: 2, lightmaps: { count: 0, size: 1024 },
    optimize: { ...noOptimization, downscale4kTo2k: true, downscale2kTo1k: true,
      compressQuestAstc6x6: true, enableMeshCompression: true, trimUnusedBlendShapes: true },
  },
  {
    id: 'quest-lite-avatar', label: 'Quest 軽量アバター', assetName: 'QuestLiteAvatar', kind: 'avatar', target: 'quest',
    textures: { ...baseTextures, count1k: 4, count512: 4 },
    mesh: { triangles: 10000, blendShapeCount: 8, compression: 'Medium' },
    audioMb: 0.5, lightmaps: { count: 0, size: 512 }, optimize: { ...noOptimization },
  },
  {
    id: 'quest-world-100mb', label: 'Quest ワールド 100MB 制約', assetName: 'QuestWorld', kind: 'world', target: 'quest',
    textures: { ...baseTextures, count4k: 4, count2k: 24, count1k: 30, questFormat: 'ASTC_4x4' },
    mesh: { triangles: 400000, blendShapeCount: 0, compression: 'Low' },
    audioMb: 24, lightmaps: { count: 8, size: 2048 },
    optimize: { ...noOptimization, downscale4kTo2k: true, downscale2kTo1k: true,
      compressQuestAstc6x6: true, enableMeshCompression: true },
  },
  {
    id: 'pc-rich-world', label: 'PC リッチワールド', assetName: 'RichWorld', kind: 'world', target: 'pc',
    textures: { ...baseTextures, count4k: 20, count2k: 40, count1k: 40, count512: 16 },
    mesh: { triangles: 1500000, blendShapeCount: 0, compression: 'Low' },
    audioMb: 64, lightmaps: { count: 16, size: 2048 },
    optimize: { ...noOptimization, downscale4kTo2k: true, enableMeshCompression: true },
  },
]

const record = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
const optionalText = (value: unknown) => typeof value === 'string' ? value.trim() || undefined : undefined
const nonnegative = (value: unknown) => typeof value === 'number' && Number.isFinite(value)
  ? Math.min(Number.MAX_SAFE_INTEGER, Math.max(0, value)) : 0
const count = (value: unknown) => Math.floor(nonnegative(value))
const choice = <T>(value: unknown, options: readonly T[], fallback: T) =>
  options.find(option => option === value) ?? fallback

export function normalizeVrchatMemoryInput(raw: unknown): VrchatMemoryBudgetInput {
  const input = record(raw)
  const textures = record(input.textures)
  const mesh = record(input.mesh)
  const lightmaps = record(input.lightmaps)
  const optimize = record(input.optimize)
  const id = optionalText(input.id)
  const label = optionalText(input.label)
  return {
    ...(id ? { id } : {}),
    ...(label ? { label } : {}),
    assetName: optionalText(input.assetName) ?? 'VRChatAsset',
    kind: choice(input.kind, ['avatar', 'world'], 'avatar'),
    target: choice(input.target, ['pc', 'quest', 'both'], 'both'),
    textures: {
      count4k: count(textures.count4k), count2k: count(textures.count2k),
      count1k: count(textures.count1k), count512: count(textures.count512),
      useMipmaps: typeof textures.useMipmaps === 'boolean' ? textures.useMipmaps : baseTextures.useMipmaps,
      pcFormat: choice(textures.pcFormat, PC_TEXTURE_FORMATS, baseTextures.pcFormat),
      questFormat: choice(textures.questFormat, QUEST_TEXTURE_FORMATS, baseTextures.questFormat),
    },
    mesh: {
      triangles: count(mesh.triangles), blendShapeCount: count(mesh.blendShapeCount),
      compression: choice(mesh.compression, MESH_COMPRESSION_LEVELS, 'Off'),
    },
    audioMb: nonnegative(input.audioMb),
    lightmaps: { count: count(lightmaps.count), size: choice(lightmaps.size, LIGHTMAP_RESOLUTIONS, 1024) },
    optimize: {
      downscale4kTo2k: optimize.downscale4kTo2k === true,
      downscale2kTo1k: optimize.downscale2kTo1k === true,
      compressQuestAstc6x6: optimize.compressQuestAstc6x6 === true,
      enableMeshCompression: optimize.enableMeshCompression === true,
      trimUnusedBlendShapes: optimize.trimUnusedBlendShapes === true,
    },
  }
}

const textureBuckets = Object.entries(MEMORY_TEXTURE_SIZES) as [keyof typeof MEMORY_TEXTURE_SIZES, number][]
const platforms = ['pc', 'quest'] as const
const selectedPlatforms = (target: MemoryTarget): readonly MemoryPlatform[] => target === 'both' ? platforms : [target]
const bytesPerMb = 1024 ** 2
const blockWidths = { BC7: 4, DXT5: 4, ASTC_4x4: 4, ASTC_6x6: 6, ASTC_8x8: 8 } as const
const meshDownloadFactors = { Off: 1, Low: 0.8, Medium: 0.6, High: 0.45 } as const

function textureMb(size: number, format: PcTextureFormat | QuestTextureFormat, mipmaps: boolean) {
  let bytes = 0
  for (let width = size; width >= 1; width /= 2) {
    bytes += format === 'RGBA32' ? width ** 2 * 4 : Math.ceil(width / blockWidths[format]) ** 2 * 16
    if (!mipmaps) break
  }
  return bytes / bytesPerMb
}

export const MEMORY_METRIC_LABELS = {
  textureVramMb: 'テクスチャ VRAM',
  uncompressedTextureVramMb: '非圧縮テクスチャ VRAM（RGBA32 換算）',
  meshRamMb: 'メッシュ・BlendShape RAM',
  audioRamMb: 'オーディオ RAM',
  lightmapVramMb: 'ライトマップ VRAM',
  totalVramMb: '合計 VRAM',
  estimatedDownloadMb: 'AssetBundle 推定 DL',
} as const
const memoryMetrics = Object.entries(MEMORY_METRIC_LABELS) as [
  keyof typeof MEMORY_METRIC_LABELS, string,
][]

const memoryAssumption = '容量は 1 MB = 1,024² バイトで換算します。VRAM はテクスチャとライトマップの合計です。'
  + 'ライトマップは PC BC7 / Quest ASTC 6×6（ミップあり）、メッシュは三角形あたり 1 頂点・48 B と 12 B のインデックスを仮定します。'
  + 'BlendShape は各形状が頂点の 10% に 40 B の差分を持つ想定です。削除レバーは形状数を半減します。'
  + 'DL はテクスチャ・ライトマップの 85%、圧縮後メッシュの 75%、音声 RAM の 35% の合算です。'
  + 'Mesh Compression は DL 推定に反映します。予算判定は設計の目安です。実際の容量は Unity の計測と VRChat SDK のビルド結果で確認してください。'

function optimizedInput(input: VrchatMemoryBudgetInput): VrchatMemoryBudgetInput {
  const { textures, mesh, optimize } = input
  return {
    ...input,
    textures: {
      ...textures,
      count4k: optimize.downscale4kTo2k ? 0 : textures.count4k,
      count2k: (optimize.downscale4kTo2k ? textures.count4k : 0) + (optimize.downscale2kTo1k ? 0 : textures.count2k),
      count1k: textures.count1k + (optimize.downscale2kTo1k ? textures.count2k : 0),
      questFormat: optimize.compressQuestAstc6x6 ? 'ASTC_6x6' : textures.questFormat,
    },
    mesh: {
      ...mesh,
      blendShapeCount: optimize.trimUnusedBlendShapes ? Math.floor(mesh.blendShapeCount / 2) : mesh.blendShapeCount,
      compression: optimize.enableMeshCompression && (mesh.compression === 'Off' || mesh.compression === 'Low')
        ? 'Medium' : mesh.compression,
    },
  }
}

function budgetStatus(value: number, warn: number, limit: number): MemoryStatus {
  return value > limit ? 'over' : value >= warn ? 'warn' : 'ok'
}

function estimate(input: VrchatMemoryBudgetInput, platform: MemoryPlatform) {
  const { textures, mesh, audioMb, lightmaps, kind } = input
  const format = platform === 'pc' ? textures.pcFormat : textures.questFormat
  const textureTotal = (textureFormat: typeof format) => textureBuckets.reduce((total, [key, size]) =>
    total + textures[key] * textureMb(size, textureFormat, textures.useMipmaps), 0)
  const textureVramMb = textureTotal(format)
  const uncompressedTextureVramMb = textureTotal('RGBA32')
  const meshRamMb = mesh.triangles * (60 + 4 * mesh.blendShapeCount) / bytesPerMb
  const lightmapVramMb = kind === 'world'
    ? lightmaps.count * textureMb(lightmaps.size, platform === 'pc' ? 'BC7' : 'ASTC_6x6', true)
    : 0
  const totalVramMb = textureVramMb + lightmapVramMb
  const downloadMb = totalVramMb * 0.85 + meshRamMb * meshDownloadFactors[mesh.compression] * 0.75 + audioMb * 0.35
  // Decimal download factors can move exact budget boundaries by a few floating-point units.
  const estimatedDownloadMb = Number(downloadMb.toFixed(9))
  const limits = VRCHAT_MEMORY_LIMITS[kind][platform]
  const vramStatus = budgetStatus(totalVramMb, limits.vramWarn, limits.vramLimit)
  const downloadStatus = budgetStatus(estimatedDownloadMb, limits.dlWarn, limits.dlLimit)
  const status = vramStatus === 'over' || downloadStatus === 'over' ? 'over'
    : vramStatus === 'warn' || downloadStatus === 'warn' ? 'warn' : 'ok'
  return {
    textureVramMb, uncompressedTextureVramMb, meshRamMb, audioRamMb: audioMb, lightmapVramMb,
    totalVramMb, estimatedDownloadMb, vramStatus, downloadStatus, status,
  } as const
}

function compare(before: ReturnType<typeof estimate>, after: ReturnType<typeof estimate>) {
  return memoryMetrics.map(([key, label]) => ({
    key, label, before: before[key], after: after[key], saved: before[key] - after[key],
  }))
}

export function formatMemoryMb(value: number) {
  return Number.isFinite(value) ? Number(value.toFixed(2)).toString() : '0'
}

/** Positive saved capacity is displayed as a negative change. */
export function formatMemoryReduction(saved: number) {
  const magnitude = formatMemoryMb(Math.abs(saved))
  return magnitude === '0' ? '0' : (saved > 0 ? '-' : '+') + magnitude
}

export function evaluateVrchatMemoryBudget(raw: unknown) {
  const input = normalizeVrchatMemoryInput(raw)
  const optimized = optimizedInput(input)
  const before = { pc: estimate(input, 'pc'), quest: estimate(input, 'quest') }
  const after = { pc: estimate(optimized, 'pc'), quest: estimate(optimized, 'quest') }
  const selected = selectedPlatforms(input.target)
  const reductions = { pc: compare(before.pc, after.pc), quest: compare(before.quest, after.quest) }
  const comparisons = selected.map(platform => ({
    platform, before: before[platform], after: after[platform], reductions: reductions[platform],
  }))
  const warnings = comparisons.flatMap(({ platform, before, after }) => {
    const name = MEMORY_TARGET_LABELS[platform]
    const limits = VRCHAT_MEMORY_LIMITS[input.kind][platform]
    return ([['Before', before], ['After', after]] as const).flatMap(([stage, result]) => {
      const messages: string[] = []
      if (result.vramStatus !== 'ok') messages.push(
        `${name} ${stage} VRAM ${formatMemoryMb(result.totalVramMb)} MB / 上限 ${limits.vramLimit} MB（${MEMORY_STATUS_LABELS[result.vramStatus]}）`,
      )
      if (result.downloadStatus !== 'ok') messages.push(
        `${name} ${stage} 推定 DL ${formatMemoryMb(result.estimatedDownloadMb)} MB / 上限 ${limits.dlLimit} MB（${MEMORY_STATUS_LABELS[result.downloadStatus]}）`,
      )
      return messages
    })
  })
  const activeStatuses = selected.map(platform => after[platform].status)
  const status: MemoryStatus = activeStatuses.includes('over') ? 'over' : activeStatuses.includes('warn') ? 'warn' : 'ok'
  const recommendations: string[] = []
  if (optimized.textures.count4k || optimized.textures.count2k) recommendations.push('大きいテクスチャから Max Size を見直し、見た目を確認してください。')
  if (input.target !== 'pc' && optimized.textures.questFormat !== 'ASTC_6x6' && optimized.textures.questFormat !== 'ASTC_8x8')
    recommendations.push('Quest のテクスチャは ASTC 6×6 を試し、画質と容量を比較してください。')
  if (optimized.mesh.triangles && optimized.mesh.compression === 'Off') recommendations.push('Mesh Compression を試し、変形と読み込み時間を確認してください。')
  if (optimized.mesh.triangles && optimized.mesh.blendShapeCount) recommendations.push('表情とアニメーションを確認し、参照されない BlendShape を削除してください。')
  if (input.kind === 'world' && input.lightmaps.count) recommendations.push('ライトマップの解像度と枚数をベイク結果と照らし合わせてください。')
  if (status !== 'ok' && input.audioMb > 0) recommendations.push('音源の長さ、圧縮形式とロード方式を見直してください。')
  recommendations.push('Unity でインポート設定を監査し、VRChat SDK のビルドで DL 容量を確認してください。')
  return {
    input, optimized, before, after, comparisons, status,
    reductions,
    warnings, recommendations, assumption: memoryAssumption,
  }
}

export type VrchatMemoryBudgetReport = ReturnType<typeof evaluateVrchatMemoryBudget>

function buildMarkdown(report: VrchatMemoryBudgetReport) {
  const name = markdownText(report.input.assetName.replace(/[\u0085\u2028\u2029]/g, ' '))
  return [
    `# ${name} の VRChat メモリ・DL容量予算`,
    '', `${MEMORY_KIND_LABELS[report.input.kind]} / ${MEMORY_TARGET_LABELS[report.input.target]}`,
    '', '## Before / After 比較',
    ...report.comparisons.flatMap(({ platform, before, after, reductions }) => {
      const limits = VRCHAT_MEMORY_LIMITS[report.input.kind][platform]
      return [
        '', `### ${MEMORY_TARGET_LABELS[platform]}`,
        '', `${MEMORY_STATUS_LABELS[before.status]} → ${MEMORY_STATUS_LABELS[after.status]}（VRAM 上限 ${limits.vramLimit} MB / DL 上限 ${limits.dlLimit} MB）`, '',
        '| 指標 | Before | After | 差分 |', '| --- | ---: | ---: | ---: |',
        ...reductions.map(row => `| ${row.label} | ${formatMemoryMb(row.before)} MB | ${formatMemoryMb(row.after)} MB | ${formatMemoryReduction(row.saved)} MB |`),
      ]
    }),
    '', '## 警告', '', ...(report.warnings.length ? report.warnings.map(warning => '- ' + warning) : ['- 警告はありません。']),
    '', '## 改善アクション', '', ...report.recommendations.map(action => '- [ ] ' + action),
    '', '## 試算条件', '', report.assumption, '',
  ].join('\n')
}

function generateAuditScript(report: VrchatMemoryBudgetReport, stem: string) {
  const className = 'VRForgeMemoryAudit_' + stem
  const { optimized } = report
  const maxSize = textureBuckets.find(([key]) => optimized.textures[key] > 0)?.[1] ?? 0
  const audits = report.comparisons.map(({ platform }) => {
    const pc = platform === 'pc'
    const unityPlatform = pc ? 'Standalone' : 'Android'
    const format = pc ? optimized.textures.pcFormat : optimized.textures.questFormat
    return `            AuditTexture(path, importer, "${MEMORY_TARGET_LABELS[platform]}", "${unityPlatform}",
                importer.GetPlatformTextureSettings("${unityPlatform}"), TextureImporterFormat.${format});`
  }).join('\n')
  const limitChecks = report.comparisons.map(({ platform, before, after }) => {
    const limits = VRCHAT_MEMORY_LIMITS[report.input.kind][platform]
    const label = MEMORY_TARGET_LABELS[platform]
    return `        CheckBudget("${label} Before", ${before.totalVramMb}d, ${before.estimatedDownloadMb}d, ${limits.vramLimit}, ${limits.dlLimit});
        CheckBudget("${label} After", ${after.totalVramMb}d, ${after.estimatedDownloadMb}d, ${limits.vramLimit}, ${limits.dlLimit});`
  }).join('\n')
  return `#if UNITY_EDITOR
using UnityEditor;
using UnityEngine;

public static class ${className}
{
    private const string AssetName = ${quoteCSharp(report.input.assetName)};
    private const int RecommendedMaxSize = ${maxSize};
    private const ModelImporterMeshCompression RecommendedMeshCompression = ModelImporterMeshCompression.${optimized.mesh.compression};

    [MenuItem("VRForge/Memory/Audit ${stem}")]
    public static void Audit()
    {
        Debug.Log("[VRForge] " + AssetName + " / Assets 内のインポート設定を監査します。予算チェックにはレポートの推定値を使います。");
        foreach (var guid in AssetDatabase.FindAssets("t:Texture", new[] { "Assets" }))
        {
            var path = AssetDatabase.GUIDToAssetPath(guid);
            var importer = AssetImporter.GetAtPath(path) as TextureImporter;
            if (importer == null || importer.textureType == TextureImporterType.Lightmap) continue;
${audits}
        }
        foreach (var guid in AssetDatabase.FindAssets("t:Model", new[] { "Assets" }))
        {
            var path = AssetDatabase.GUIDToAssetPath(guid);
            var importer = AssetImporter.GetAtPath(path) as ModelImporter;
            if (importer == null) continue;
            var message = "[VRForge] " + path + " meshCompression=" + importer.meshCompression
                + " / 試算設定=" + RecommendedMeshCompression;
            if (importer.meshCompression != RecommendedMeshCompression) Debug.LogWarning(message, importer);
            else Debug.Log(message, importer);
        }
${limitChecks}
    }

    private static void AuditTexture(string path, TextureImporter importer, string label, string platform,
        TextureImporterPlatformSettings platformSettings, TextureImporterFormat recommendedFormat)
    {
        var settings = platformSettings.overridden ? platformSettings : importer.GetDefaultPlatformTextureSettings();
        var maxTextureSize = settings.maxTextureSize;
        var format = settings.format == TextureImporterFormat.Automatic ? importer.GetAutomaticFormat(platform) : settings.format;
        importer.GetSourceTextureWidthAndHeight(out var width, out var height);
        var effectiveSize = Mathf.Min(maxTextureSize, Mathf.Max(width, height));
        var message = "[VRForge] " + path + " (" + label + ") maxTextureSize=" + maxTextureSize + " format=" + format
            + (platformSettings.overridden ? " (override)" : " (default)");
        if (RecommendedMaxSize > 0 && (effectiveSize > RecommendedMaxSize || format != recommendedFormat))
            Debug.LogWarning(message + " / 試算設定: 最大 " + RecommendedMaxSize + " format=" + recommendedFormat, importer);
        else Debug.Log(message, importer);
    }

    private static void CheckBudget(string label, double vram, double download, int vramLimit, int dlLimit)
    {
        var message = "[VRForge] " + label + " 推定 VRAM " + vram.ToString("0.##") + " / " + vramLimit
            + " MB、DL " + download.ToString("0.##") + " / " + dlLimit + " MB";
        if (vram > vramLimit || download > dlLimit) Debug.LogWarning(message + " (予算超過)");
        else Debug.Log(message);
    }
}
#endif
`
}

export function generateVrchatMemoryBundle(report: VrchatMemoryBudgetReport): GeneratedFile[] {
  const stem = safeName(report.input.assetName)
  const reportStem = 'VRForgeMemoryReport_' + stem
  return [
    { filename: 'Editor/VRForgeMemoryAudit_' + stem + '.cs', language: 'csharp', content: generateAuditScript(report, stem) },
    { filename: reportStem + '.md', language: 'markdown', content: buildMarkdown(report) },
    { filename: reportStem + '.json', language: 'json', content: JSON.stringify({
      ...report, limits: VRCHAT_MEMORY_LIMITS[report.input.kind],
    }, null, 2) + '\n' },
  ]
}
