import { markdownText } from './content'
import { quoteCSharp } from './csharp'
import type { GeneratedFile } from './generators'
import { safeName } from './safeName'

export type VrchatLodShaderKind = 'avatar' | 'world'
export type VrchatLodShaderPlatform = 'pc' | 'quest'
export type VrchatShaderFamily = 'liltoon' | 'poiyomi' | 'standard'
  | 'vrchat-mobile-toon-lit' | 'vrchat-mobile-standard-lite' | 'unlit-custom'
export type VrchatFallbackTag = 'none' | 'Toon' | 'ToonCutout' | 'Standard' | 'MobileDiffuse' | 'Unlit'
export type VrchatLodShaderStatus = 'ok' | 'warn' | 'over'
export type VrchatLodLevel = 'LOD0' | 'LOD1' | 'LOD2' | 'Cull'
export type VrchatLodDistanceField = 'lod1DistanceM' | 'lod2DistanceM' | 'cullDistanceM'

export interface VrchatLodShaderOptimizations {
  enableLodGroup: boolean
  enforceQuestMobileShader: boolean
  mergeMaterialSlots: boolean
  tightenCullDistance: boolean
}

export interface VrchatLodShaderBudgetInput {
  id?: string
  label?: string
  assetName: string
  kind: VrchatLodShaderKind
  platform: VrchatLodShaderPlatform
  shaderFamily: VrchatShaderFamily
  fallbackTag: VrchatFallbackTag
  baseTriangles: number
  instanceCount: number
  materialSlots: number
  transparentMaterials: number
  lod1Ratio: number
  lod2Ratio: number
  lod1DistanceM: number
  lod2DistanceM: number
  cullDistanceM: number
  viewDistanceM: number
  optimize: VrchatLodShaderOptimizations
}

export const VRCHAT_SHADER_FAMILIES: readonly VrchatShaderFamily[] = [
  'liltoon', 'poiyomi', 'standard', 'vrchat-mobile-toon-lit', 'vrchat-mobile-standard-lite', 'unlit-custom',
]
export const VRCHAT_FALLBACK_TAGS: readonly VrchatFallbackTag[] = [
  'none', 'Toon', 'ToonCutout', 'Standard', 'MobileDiffuse', 'Unlit',
]
export const VRCHAT_SHADER_LABELS: Readonly<Record<VrchatShaderFamily, string>> = {
  liltoon: 'lilToon', poiyomi: 'Poiyomi', standard: 'Standard',
  'vrchat-mobile-toon-lit': 'VRChat/Mobile/Toon Lit',
  'vrchat-mobile-standard-lite': 'VRChat/Mobile/Standard Lite', 'unlit-custom': 'Unlit / カスタム Unlit',
}
export const VRCHAT_LOD_SHADER_KIND_LABELS = { avatar: 'アバター', world: 'ワールド' } as const
export const VRCHAT_LOD_SHADER_PLATFORM_LABELS = { pc: 'PC', quest: 'Quest' } as const
export const VRCHAT_LOD_SHADER_STATUS_LABELS = { ok: '予算内', warn: '要注意', over: '予算超過' } as const
export const VRCHAT_LOD_PROFILE_DISTANCES = [2, 5, 10, 20, 40] as const

export const VRCHAT_LOD_SHADER_LIMITS = {
  avatar: {
    pc: { trianglesWarn: 70000, trianglesLimit: 150000, setPassWarn: 100, setPassLimit: 200, gpuWarnMs: 8.1, gpuLimitMs: 9.5 },
    quest: { trianglesWarn: 20000, trianglesLimit: 50000, setPassWarn: 50, setPassLimit: 100, gpuWarnMs: 9.5, gpuLimitMs: 11.1 },
  },
  world: {
    pc: { trianglesWarn: 1000000, trianglesLimit: 2000000, setPassWarn: 150, setPassLimit: 300, gpuWarnMs: 8.1, gpuLimitMs: 9.5 },
    quest: { trianglesWarn: 300000, trianglesLimit: 600000, setPassWarn: 40, setPassLimit: 80, gpuWarnMs: 9.5, gpuLimitMs: 11.1 },
  },
} as const

const defaultOptimize: VrchatLodShaderOptimizations = {
  enableLodGroup: false, enforceQuestMobileShader: false, mergeMaterialSlots: false, tightenCullDistance: false,
}
const allOptimize: VrchatLodShaderOptimizations = {
  enableLodGroup: true, enforceQuestMobileShader: true, mergeMaterialSlots: true, tightenCullDistance: true,
}

export const VRCHAT_LOD_SHADER_PRESETS: readonly (VrchatLodShaderBudgetInput & { id: string; label: string })[] = [
  {
    id: 'event-avatar-crowd', label: 'イベント会場アバター群', assetName: 'EventAvatarCrowd', kind: 'avatar', platform: 'quest',
    shaderFamily: 'liltoon', fallbackTag: 'Toon', baseTriangles: 65000, instanceCount: 24, materialSlots: 7,
    transparentMaterials: 2, lod1Ratio: 0.45, lod2Ratio: 0.18, lod1DistanceM: 5, lod2DistanceM: 12,
    cullDistanceM: 32, viewDistanceM: 10, optimize: { ...allOptimize },
  },
  {
    id: 'detailed-outfit', label: '高精細衣装アバター', assetName: 'DetailedOutfit', kind: 'avatar', platform: 'pc',
    shaderFamily: 'poiyomi', fallbackTag: 'none', baseTriangles: 180000, instanceCount: 1, materialSlots: 14,
    transparentMaterials: 5, lod1Ratio: 0.55, lod2Ratio: 0.25, lod1DistanceM: 4, lod2DistanceM: 9,
    cullDistanceM: 24, viewDistanceM: 5, optimize: { ...allOptimize, tightenCullDistance: false },
  },
  {
    id: 'large-world-architecture', label: '大規模ワールド建築', assetName: 'GrandArchitecture', kind: 'world', platform: 'pc',
    shaderFamily: 'standard', fallbackTag: 'Standard', baseTriangles: 900000, instanceCount: 3, materialSlots: 12,
    transparentMaterials: 2, lod1Ratio: 0.5, lod2Ratio: 0.2, lod1DistanceM: 10, lod2DistanceM: 22,
    cullDistanceM: 55, viewDistanceM: 20, optimize: { ...allOptimize },
  },
  {
    id: 'quest-cross-platform-exhibition', label: 'Quest クロスプラットフォーム展示会', assetName: 'QuestExhibition', kind: 'world', platform: 'quest',
    shaderFamily: 'liltoon', fallbackTag: 'none', baseTriangles: 180000, instanceCount: 4, materialSlots: 9,
    transparentMaterials: 1, lod1Ratio: 0.4, lod2Ratio: 0.15, lod1DistanceM: 6, lod2DistanceM: 14,
    cullDistanceM: 36, viewDistanceM: 10, optimize: { ...allOptimize },
  },
]

const record = (value: unknown): Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
const optionalText = (value: unknown) => typeof value === 'string' ? value.trim() || undefined : undefined
const finite = (value: unknown, fallback: number) => typeof value === 'number' && Number.isFinite(value) ? value : fallback
const clamp = (value: unknown, min: number, max: number, fallback = min) =>
  Math.max(min, Math.min(max, finite(value, fallback)))
const count = (value: unknown, max: number) => Math.floor(clamp(value, 0, max))
const choice = <T>(value: unknown, options: readonly T[], fallback: T) =>
  options.find(option => option === value) ?? fallback

export function normalizeVrchatLodShaderInput(raw: unknown, editedDistance?: VrchatLodDistanceField): VrchatLodShaderBudgetInput {
  const input = record(raw)
  const optimize = record(Object.keys(record(input.optimize)).length ? input.optimize : input.optimizations)
  const id = optionalText(input.id)
  const label = optionalText(input.label)
  const materialSlots = count(input.materialSlots, 4096)
  const lod1Ratio = clamp(input.lod1Ratio, 0.1, 1, 0.5)
  const distances = [input.lod1DistanceM, input.lod2DistanceM, input.cullDistanceM]
    .map((value, index) => clamp(value, 0.1, 1000, [5, 15, 40][index]))
  if (!editedDistance) distances.sort((a, b) => a - b)
  if (editedDistance === 'cullDistanceM') {
    distances[2] = Math.max(1.1, distances[2])
    distances[1] = Math.min(distances[1], distances[2] - 0.5)
  }
  if (editedDistance === 'lod2DistanceM' || editedDistance === 'cullDistanceM') {
    distances[1] = Math.max(0.6, distances[1])
    distances[0] = Math.min(distances[0], Math.max(0.1, distances[1] - 0.5))
  }
  const lod1DistanceM = Math.min(999, distances[0])
  const lod2DistanceM = Math.min(999.5, Math.max(lod1DistanceM + 0.5, distances[1]))
  const cullDistanceM = Math.min(1000, Math.max(lod2DistanceM + 0.5, distances[2]))
  return {
    ...(id ? { id } : {}),
    ...(label ? { label } : {}),
    assetName: optionalText(input.assetName) ?? 'VRChatAsset',
    kind: choice(input.kind, ['avatar', 'world'] as const, 'avatar'),
    platform: choice(input.platform ?? input.target, ['pc', 'quest'] as const, 'pc'),
    shaderFamily: choice(input.shaderFamily, VRCHAT_SHADER_FAMILIES, 'liltoon'),
    fallbackTag: choice(input.fallbackTag, VRCHAT_FALLBACK_TAGS, 'none'),
    baseTriangles: count(input.baseTriangles, 100000000),
    instanceCount: count(input.instanceCount, 10000),
    materialSlots,
    transparentMaterials: Math.min(materialSlots, count(input.transparentMaterials, 4096)),
    lod1Ratio,
    lod2Ratio: Math.min(lod1Ratio, clamp(input.lod2Ratio, 0.05, 1, 0.25)),
    lod1DistanceM: round(lod1DistanceM),
    lod2DistanceM: round(lod2DistanceM),
    cullDistanceM: round(cullDistanceM),
    viewDistanceM: clamp(input.viewDistanceM, 0, 1000, 10),
    optimize: {
      enableLodGroup: optimize.enableLodGroup === true,
      enforceQuestMobileShader: optimize.enforceQuestMobileShader === true,
      mergeMaterialSlots: optimize.mergeMaterialSlots === true,
      tightenCullDistance: optimize.tightenCullDistance === true,
    },
  }
}

const round = (value: number, digits = 2) => {
  const factor = 10 ** digits
  const rounded = Math.round((Number.isFinite(value) ? value : 0) * factor) / factor
  return Object.is(rounded, -0) ? 0 : rounded
}

function optimizedInput(input: VrchatLodShaderBudgetInput): VrchatLodShaderBudgetInput {
  const { optimize } = input
  const materialSlots = optimize.mergeMaterialSlots && input.materialSlots > 0
    ? Math.max(1, Math.ceil(input.materialSlots / 2)) : input.materialSlots
  return {
    ...input,
    materialSlots,
    transparentMaterials: optimize.mergeMaterialSlots
      ? Math.min(materialSlots, Math.ceil(input.transparentMaterials / 2)) : input.transparentMaterials,
    cullDistanceM: optimize.tightenCullDistance
      ? Math.min(input.cullDistanceM, Math.max(input.lod2DistanceM + 0.5, input.cullDistanceM * 0.65))
      : input.cullDistanceM,
  }
}

const isQuestMobileShader = (family: VrchatShaderFamily) =>
  family === 'vrchat-mobile-toon-lit' || family === 'vrchat-mobile-standard-lite'

function questShader(input: VrchatLodShaderBudgetInput, after: boolean) {
  const family = input.shaderFamily
  if (after && input.optimize.enforceQuestMobileShader) {
    const shaderFamily = isQuestMobileShader(family) ? family
      : family === 'standard' ? 'vrchat-mobile-standard-lite' : 'vrchat-mobile-toon-lit'
    return { compatible: true, mode: 'enforced' as const, shaderFamily,
      message: `After は ${VRCHAT_SHADER_LABELS[shaderFamily]} を使う想定です。` }
  }
  const label = VRCHAT_SHADER_LABELS[family]
  if (input.kind === 'world' || isQuestMobileShader(family)) {
    return { compatible: true, mode: 'native' as const, shaderFamily: family,
      message: `${label} は Quest ${VRCHAT_LOD_SHADER_KIND_LABELS[input.kind]}で使える想定です。` }
  }
  return { compatible: false, mode: 'incompatible' as const, shaderFamily: family,
    message: `${label} は Quest アバターのシェーダー制限に適合しません。` }
}

const shaderCost = {
  liltoon: 1, poiyomi: 1.35, standard: 0.8,
  'vrchat-mobile-toon-lit': 0.55, 'vrchat-mobile-standard-lite': 0.45, 'unlit-custom': 0.2,
} as const

function lodAtDistance(input: VrchatLodShaderBudgetInput, distanceM: number, after: boolean): { level: VrchatLodLevel; ratio: number } {
  if (distanceM >= input.cullDistanceM) return { level: 'Cull', ratio: 0 }
  if (!after || !input.optimize.enableLodGroup || distanceM < input.lod1DistanceM) return { level: 'LOD0', ratio: 1 }
  if (distanceM < input.lod2DistanceM) return { level: 'LOD1', ratio: input.lod1Ratio }
  return { level: 'LOD2', ratio: input.lod2Ratio }
}

function statusFor(value: number, warn: number, limit: number): VrchatLodShaderStatus {
  return value > limit ? 'over' : value >= warn ? 'warn' : 'ok'
}

function estimate(input: VrchatLodShaderBudgetInput, platform: VrchatLodShaderPlatform, after: boolean) {
  const compatibility = platform === 'quest' ? questShader(input, after) : {
    compatible: true, mode: 'native' as const, shaderFamily: input.shaderFamily,
    message: 'PC では指定シェーダーをそのまま使う想定です。',
  }
  const measure = (distanceM: number) => {
    const { level, ratio } = lodAtDistance(input, distanceM, after)
    const effectiveTriangles = Math.round(input.baseTriangles * input.instanceCount * ratio)
    const visibleInstances = ratio > 0 ? input.instanceCount : 0
    const setPassCalls = Math.round(visibleInstances * (input.materialSlots + input.transparentMaterials * 0.5))
    const triangleMsPerMillion = platform === 'quest' ? 1.4 : 0.65
    const setPassMs = platform === 'quest' ? 0.025 : 0.012
    const transparentMs = platform === 'quest' ? 0.012 : 0.006
    const estimatedGpuMs = round(effectiveTriangles / 1000000 * triangleMsPerMillion * shaderCost[compatibility.shaderFamily]
      + setPassCalls * setPassMs + visibleInstances * input.transparentMaterials * transparentMs, 3)
    return { distanceM, lodLevel: level, lodRatio: ratio, effectiveTriangles, setPassCalls, estimatedGpuMs }
  }
  const current = measure(input.viewDistanceM)
  const distanceProfile = VRCHAT_LOD_PROFILE_DISTANCES.map(measure)
  const limits = VRCHAT_LOD_SHADER_LIMITS[input.kind][platform]
  const metricStatuses = [
    statusFor(current.effectiveTriangles, limits.trianglesWarn, limits.trianglesLimit),
    statusFor(current.setPassCalls, limits.setPassWarn, limits.setPassLimit),
    statusFor(current.estimatedGpuMs, limits.gpuWarnMs, limits.gpuLimitMs),
  ]
  const status: VrchatLodShaderStatus = !compatibility.compatible || metricStatuses.includes('over') ? 'over'
    : metricStatuses.includes('warn') ? 'warn' : 'ok'
  return {
    ...current, questCompatibility: compatibility, questCompatible: compatibility.compatible,
    status, distanceProfile, profile: distanceProfile, limits,
  }
}

export type VrchatLodShaderEstimate = ReturnType<typeof estimate>
export interface VrchatLodShaderReduction { before: number; after: number; amount: number; percent: number }
function reduction(before: number, after: number): VrchatLodShaderReduction {
  const difference = before - after
  const percent = before <= 0 ? 0 : after <= 0 ? 100 : round(Math.min(100, difference / before * 100))
  return { before, after, amount: round(difference, 3), percent }
}
function compare(before: VrchatLodShaderEstimate, after: VrchatLodShaderEstimate) {
  return {
    effectiveTriangles: reduction(before.effectiveTriangles, after.effectiveTriangles),
    setPassCalls: reduction(before.setPassCalls, after.setPassCalls),
    estimatedGpuMs: reduction(before.estimatedGpuMs, after.estimatedGpuMs),
  }
}

export const vrchatLodShaderAssumption =
  'Before は LODGroup 未適用として観察距離まで LOD0 を描画し、After は LOD1 / LOD2 / Cull を距離で切り替えます。'
  + '実効三角形数は baseTriangles × instanceCount × LOD 比率、SetPass はマテリアルスロットと透過パスから概算します。'
  + 'マテリアル統合はスロット・透過マテリアルを半減、Cull 短縮は距離を 65%（LOD2 より手前にはしません）と仮定します。'
  + 'GPU ms はシェーダー係数・三角形・SetPass・透過負荷による設計用推定で、Unity Frame Debugger と実機 Profiler の計測を優先してください。'

export function evaluateVrchatLodShaderBudget(raw: unknown, editedDistance?: VrchatLodDistanceField) {
  const input = normalizeVrchatLodShaderInput(raw, editedDistance)
  const optimized = optimizedInput(input)
  const before = { pc: estimate(input, 'pc', false), quest: estimate(input, 'quest', false) }
  const after = { pc: estimate(optimized, 'pc', true), quest: estimate(optimized, 'quest', true) }
  const platforms: readonly VrchatLodShaderPlatform[] = ['pc', 'quest']
  const reductions = { pc: compare(before.pc, after.pc), quest: compare(before.quest, after.quest) }
  const comparisons = platforms.map(platform => ({ platform, before: before[platform], after: after[platform], reductions: reductions[platform] }))
  const warnings: string[] = []
  if (input.baseTriangles > 0 && input.instanceCount > 0 && !input.optimize.enableLodGroup) {
    warnings.push('LODGroup 最適化が無効です。Before / After とも距離にかかわらず Cull 手前で LOD0 を描画します。')
  }
  for (const { platform, before: b, after: a } of comparisons) {
    const name = VRCHAT_LOD_SHADER_PLATFORM_LABELS[platform]
    for (const [stage, result] of [['Before', b], ['After', a]] as const) {
      const { compatible, message, shaderFamily } = result.questCompatibility
      if (!compatible) warnings.push(`${name} ${stage}: ${message}`)
      if (platform === 'quest' && input.kind === 'world' && !isQuestMobileShader(shaderFamily) && shaderFamily !== 'unlit-custom') {
        warnings.push(`${name} ${stage}: ${VRCHAT_SHADER_LABELS[shaderFamily]} は Quest ワールドで描画負荷が高くなる可能性があります。実機で計測してください。`)
      }
      const { limits } = result
      const trianglesStatus = statusFor(result.effectiveTriangles, limits.trianglesWarn, limits.trianglesLimit)
      if (trianglesStatus !== 'ok') warnings.push(
        `${name} ${stage} の実効三角形数 ${result.effectiveTriangles.toLocaleString('en-US')} / 上限 ${limits.trianglesLimit.toLocaleString('en-US')}（${VRCHAT_LOD_SHADER_STATUS_LABELS[trianglesStatus]}）`,
      )
      const setPassStatus = statusFor(result.setPassCalls, limits.setPassWarn, limits.setPassLimit)
      if (setPassStatus !== 'ok') warnings.push(
        `${name} ${stage} の SetPass ${result.setPassCalls} / 上限 ${limits.setPassLimit}（${VRCHAT_LOD_SHADER_STATUS_LABELS[setPassStatus]}）`,
      )
      const gpuStatus = statusFor(result.estimatedGpuMs, limits.gpuWarnMs, limits.gpuLimitMs)
      if (gpuStatus !== 'ok') warnings.push(
        `${name} ${stage} の推定 GPU ${result.estimatedGpuMs} ms / 上限 ${limits.gpuLimitMs} ms（${VRCHAT_LOD_SHADER_STATUS_LABELS[gpuStatus]}）`,
      )
    }
  }
  const recommendations: string[] = []
  if (!input.optimize.enableLodGroup && input.baseTriangles > 0) recommendations.push('LODGroup に LOD1 / LOD2 と Cull を設定し、距離別の見た目を確認してください。')
  if (!after.quest.questCompatible) recommendations.push('Quest アバターは VRChat/Mobile 系シェーダーへ置き換えてください。')
  if (!input.optimize.mergeMaterialSlots && input.materialSlots > 2) recommendations.push('テクスチャアトラスとマテリアル統合でスロット数を減らし、SetPass を削減してください。')
  if (!input.optimize.tightenCullDistance && input.cullDistanceM > 30) recommendations.push('遠景の視認性を確認しながら Cull 距離を短縮してください。')
  if (input.transparentMaterials > 0) recommendations.push('透過マテリアルは Cutout への置換と重なり削減を検討してください。')
  if (input.lod1Ratio > 0.8) recommendations.push('LOD1 比率が高いため、シルエットを保つ範囲で削減率を上げてください。')
  recommendations.push('Unity の監査スクリプトで LODGroup・シェーダー・VRCFallback を確認し、PC / Quest 実機で再計測してください。')
  return {
    input, optimized, before, after, comparisons, reductions, status: after[input.platform].status,
    warnings, recommendations, assumption: vrchatLodShaderAssumption,
  }
}

export type VrchatLodShaderBudgetReport = ReturnType<typeof evaluateVrchatLodShaderBudget>

function buildMarkdown(report: VrchatLodShaderBudgetReport) {
  const name = markdownText(report.input.assetName.replace(/[\u0085\u2028\u2029]/g, ' '))
  return [
    `# ${name} の Shader Fallback・LOD 予算`,
    '', `${VRCHAT_LOD_SHADER_KIND_LABELS[report.input.kind]} / 主対象 ${VRCHAT_LOD_SHADER_PLATFORM_LABELS[report.input.platform]}`,
    `シェーダー: ${VRCHAT_SHADER_LABELS[report.input.shaderFamily]} / VRCFallback: ${report.input.fallbackTag}`,
    '', '## Before / After 比較',
    ...report.comparisons.flatMap(({ platform, before, after, reductions }) => [
      '', `### ${VRCHAT_LOD_SHADER_PLATFORM_LABELS[platform]}`,
      '', `${VRCHAT_LOD_SHADER_STATUS_LABELS[before.status]} → ${VRCHAT_LOD_SHADER_STATUS_LABELS[after.status]} / 観察距離 ${report.input.viewDistanceM} m`,
      '', '| 指標 | Before | After | 削減量 | 削減率 |', '| --- | ---: | ---: | ---: | ---: |',
      `| 実効三角形数 | ${before.effectiveTriangles} | ${after.effectiveTriangles} | ${reductions.effectiveTriangles.amount} | ${reductions.effectiveTriangles.percent}% |`,
      `| SetPass | ${before.setPassCalls} | ${after.setPassCalls} | ${reductions.setPassCalls.amount} | ${reductions.setPassCalls.percent}% |`,
      `| 推定 GPU | ${before.estimatedGpuMs} ms | ${after.estimatedGpuMs} ms | ${reductions.estimatedGpuMs.amount} ms | ${reductions.estimatedGpuMs.percent}% |`,
      '', `Quest 互換性: ${after.questCompatibility.message}`,
    ]),
    '', '## 距離別描画負荷（After）',
    ...report.comparisons.flatMap(({ platform, after }) => [
      '', `### ${VRCHAT_LOD_SHADER_PLATFORM_LABELS[platform]}`,
      '', '| 距離 | LOD | 実効三角形数 | SetPass | 推定 GPU |', '| ---: | --- | ---: | ---: | ---: |',
      ...after.distanceProfile.map(row => `| ${row.distanceM} m | ${row.lodLevel} | ${row.effectiveTriangles} | ${row.setPassCalls} | ${row.estimatedGpuMs} ms |`),
    ]),
    '', '## 警告', '', ...(report.warnings.length ? report.warnings.map(warning => '- ' + warning) : ['- 警告はありません。']),
    '', '## 改善アクション', '', ...report.recommendations.map(action => '- [ ] ' + action),
    '', '## 試算条件', '', report.assumption, '',
  ].join('\n')
}

function generateAuditScript(report: VrchatLodShaderBudgetReport, stem: string) {
  const className = 'VRForge_' + stem + '_LodShaderAudit'
  return `#if UNITY_EDITOR
using System.Collections.Generic;
using System.IO;
using System.Linq;
using UnityEditor;
using UnityEngine;
using UnityEngine.SceneManagement;

public static class ${className}
{
    private const string AssetName = ${quoteCSharp(report.input.assetName)};
    private const string ExpectedFallback = ${quoteCSharp(report.input.fallbackTag)};
    private static readonly bool IsAvatar = ${report.input.kind === 'avatar'};
    private static readonly HashSet<string> AllowedQuestAvatarShaders = new HashSet<string>(System.StringComparer.Ordinal)
    {
        "VRChat/Mobile/Standard Lite",
        "VRChat/Mobile/Diffuse",
        "VRChat/Mobile/Bumped Diffuse",
        "VRChat/Mobile/Bumped Mapped Specular",
        "VRChat/Mobile/MatCap Lit",
        "VRChat/Mobile/Toon Lit",
        "VRChat/Mobile/Toon Standard",
        "VRChat/Mobile/Toon Standard (Outline)",
        "VRChat/Mobile/Particles/Additive",
        "VRChat/Mobile/Particles/Multiply",
    };
    private const float Lod1Distance = ${report.input.lod1DistanceM}f;
    private const float Lod2Distance = ${report.input.lod2DistanceM}f;
    private const float CullDistance = ${report.optimized.cullDistanceM}f;

    [MenuItem("VRForge/LOD/Audit ${stem}")]
    public static void Audit()
    {
        var roots = Selection.gameObjects.Length > 0
            ? Selection.gameObjects : SceneManager.GetActiveScene().GetRootGameObjects();
        var lodGroups = roots.SelectMany(root => root.GetComponentsInChildren<LODGroup>(true)).Distinct().ToArray();
        var renderers = roots.SelectMany(root => root.GetComponentsInChildren<Renderer>(true)).Distinct().ToArray();
        var materials = renderers.SelectMany(renderer => renderer.sharedMaterials).Where(material => material != null).Distinct().ToArray();
        var lines = new List<string> { "[VRForge] " + AssetName + " LOD / Shader Fallback 監査" };
        lines.Add("試算距離: LOD1=" + Lod1Distance + "m, LOD2=" + Lod2Distance + "m, Cull=" + CullDistance + "m");
        foreach (var group in lodGroups)
        {
            var lods = group.GetLODs();
            lines.Add("LODGroup " + group.name + ": levels=" + lods.Length + ", renderers=" +
                lods.Sum(lod => lod.renderers.Length) + ", localReferencePoint=" + group.localReferencePoint);
            if (lods.Length < 3) lines.Add("WARNING: LOD0 / LOD1 / LOD2 の3段構成を確認してください: " + group.name);
        }
        if (lodGroups.Length == 0) lines.Add("WARNING: LODGroup が見つかりません。距離別LODを設定してください。");
        foreach (var mat in materials)
        {
            var shaderName = mat.shader.name;
            var fallback = mat.GetTag("VRCFallback", false, "");
            var line = "Material " + mat.name + ": shader=" + shaderName + ", VRCFallback=" +
                (string.IsNullOrEmpty(fallback) ? "none" : fallback) + ", queue=" + mat.renderQueue;
            lines.Add(line);
            if (IsAvatar && !AllowedQuestAvatarShaders.Contains(shaderName))
                lines.Add("WARNING: Quest アバターで許可されていないシェーダーです: " + shaderName + " (" + mat.name + ")");
            if (ExpectedFallback != "none" && fallback != ExpectedFallback)
                lines.Add("CHECK: 試算上の VRCFallback=" + ExpectedFallback + " と異なります: " + mat.name);
        }
        lines.Add("Renderer=" + renderers.Length + ", Material=" + materials.Length + ", LODGroup=" + lodGroups.Length);
        var reportText = string.Join("\\n", lines);
        Debug.Log(reportText);
        var path = EditorUtility.SaveFilePanel("VRForge LOD / Shader 監査レポート", "",
            "VRForge_${stem}_LodShaderAudit.txt", "txt");
        if (!string.IsNullOrEmpty(path)) File.WriteAllText(path, reportText + "\\n");
    }
}
#endif
`
}

export function generateVrchatLodShaderBundle(raw: unknown, report = evaluateVrchatLodShaderBudget(raw)): GeneratedFile[] {
  const stem = safeName(report.input.assetName)
  return [
    { filename: 'Editor/VRForge_' + stem + '_LodShaderAudit.cs', language: 'csharp', content: generateAuditScript(report, stem) },
    { filename: 'VRForge_' + stem + '_LodShaderBudget.md', language: 'markdown', content: buildMarkdown(report) },
    { filename: 'VRForge_' + stem + '_LodShaderBudget.json', language: 'json', content: JSON.stringify({
      ...report, profileDistances: VRCHAT_LOD_PROFILE_DISTANCES, allLimits: VRCHAT_LOD_SHADER_LIMITS,
    }, null, 2) + '\n' },
  ]
}
