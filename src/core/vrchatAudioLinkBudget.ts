import type { GeneratedFile } from './generators'
import { quoteCSharp } from './csharp'
import { safeName } from './safeName'

export type AudioLinkTarget = 'pc' | 'quest'

export interface AudioLinkConfig {
  enabled: boolean
  reactiveMaterials: number
  screenCoverageRatio: number
  themeColorsEnabled: boolean
  chronoTensityEnabled: boolean
  audioReactiveParticles: number
}

export interface PostProcessConfig {
  bloom: boolean
  bloomHighQuality: boolean
  colorGrading: boolean
  ambientOcclusion: boolean
  depthOfField: boolean
  motionBlur: boolean
  realtimeShadowLights: number
}

export interface AudioLinkFallbackOptions {
  stripPostProcessOnQuest: boolean
  useHalfRateAudioLink: boolean
  disableHeavyVrEffects: boolean
  downgradeBloomQuality: boolean
}

export interface AudioLinkBudgetInput {
  worldName: string
  target: AudioLinkTarget
  audioLink: AudioLinkConfig
  postProcess: PostProcessConfig
  fallback: AudioLinkFallbackOptions
}

export interface AudioLinkThreshold {
  limit: number
  warn: number
}

export const AUDIOLINK_BUDGETS: Readonly<Record<AudioLinkTarget, {
  hz: number
  gpuMs: AudioLinkThreshold
  vramMb: AudioLinkThreshold
}>> = {
  pc: {
    hz: 90,
    gpuMs: { limit: 3.5, warn: 2.8 },
    vramMb: { limit: 96, warn: 72 },
  },
  quest: {
    hz: 72,
    gpuMs: { limit: 1.8, warn: 1.4 },
    vramMb: { limit: 24, warn: 18 },
  },
}

export const AUDIOLINK_TARGETS: readonly AudioLinkTarget[] = ['pc', 'quest']
export const AUDIOLINK_TARGET_LABELS: Readonly<Record<AudioLinkTarget, string>> = {
  pc: 'PC · 90 Hz',
  quest: 'Quest · 72 Hz',
}
export const AUDIOLINK_STATUS_LABELS = { ok: '予算内', warn: '注意', over: '予算超過' } as const
export type AudioLinkStatus = keyof typeof AUDIOLINK_STATUS_LABELS
export const audiolinkStatus = AUDIOLINK_STATUS_LABELS
export const AUDIOLINK_LIMITS = {
  reactiveMaterials: [0, 1000],
  screenCoverageRatio: [0, 1],
  audioReactiveParticles: [0, 1000],
  realtimeShadowLights: [0, 64],
} as const
export const audioLinkAssumption =
  '追加 GPU 負荷と追加 VRAM は AudioLink のマテリアル数・画面占有率・演出と、ポストプロセス各パスの計画用係数から概算します。実測値ではないため、最終確認は Unity Profiler と VRChat 実機で行ってください。'

const NO_FALLBACK: AudioLinkFallbackOptions = {
  stripPostProcessOnQuest: false,
  useHalfRateAudioLink: false,
  disableHeavyVrEffects: false,
  downgradeBloomQuality: false,
}

type AudioLinkPreset = AudioLinkBudgetInput & { id: string; name: string }

const clubPc: AudioLinkPreset = {
  id: 'club-pc',
  name: 'クラブ・音楽ステージ（PC 標準）',
  worldName: 'ClubStagePC',
  target: 'pc',
  audioLink: {
    enabled: true,
    reactiveMaterials: 16,
    screenCoverageRatio: 0.35,
    themeColorsEnabled: true,
    chronoTensityEnabled: true,
    audioReactiveParticles: 6,
  },
  postProcess: {
    bloom: true,
    bloomHighQuality: false,
    colorGrading: true,
    ambientOcclusion: false,
    depthOfField: false,
    motionBlur: false,
    realtimeShadowLights: 1,
  },
  fallback: { ...NO_FALLBACK },
}

const clubQuest: AudioLinkPreset = {
  id: 'club-quest',
  name: 'クラブ・音楽ステージ（Quest 要フォールバック）',
  worldName: 'ClubStageQuest',
  target: 'quest',
  audioLink: {
    enabled: true,
    reactiveMaterials: 12,
    screenCoverageRatio: 0.5,
    themeColorsEnabled: true,
    chronoTensityEnabled: true,
    audioReactiveParticles: 4,
  },
  postProcess: {
    bloom: true,
    bloomHighQuality: true,
    colorGrading: true,
    ambientOcclusion: true,
    depthOfField: false,
    motionBlur: false,
    realtimeShadowLights: 0,
  },
  fallback: {
    stripPostProcessOnQuest: true,
    useHalfRateAudioLink: true,
    disableHeavyVrEffects: true,
    downgradeBloomQuality: true,
  },
}

const chillQuest: AudioLinkPreset = {
  id: 'chill-quest',
  name: '軽量チルワールド（Quest 互換）',
  worldName: 'ChillRoomQuest',
  target: 'quest',
  audioLink: {
    enabled: true,
    reactiveMaterials: 2,
    screenCoverageRatio: 0.08,
    themeColorsEnabled: false,
    chronoTensityEnabled: false,
    audioReactiveParticles: 0,
  },
  postProcess: {
    bloom: false,
    bloomHighQuality: false,
    colorGrading: false,
    ambientOcclusion: false,
    depthOfField: false,
    motionBlur: false,
    realtimeShadowLights: 0,
  },
  fallback: { ...NO_FALLBACK },
}

export const AUDIOLINK_PRESETS: readonly AudioLinkPreset[] = [clubPc, clubQuest, chillQuest]

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

const asText = (value: unknown) => typeof value === 'string' ? value : ''

const round2 = (value: number) => {
  const n = Math.round((Number.isFinite(value) ? value : 0) * 100) / 100
  return Object.is(n, -0) ? 0 : n
}

function normalizeWithErrors(raw: unknown): { input: AudioLinkBudgetInput; errors: string[] } {
  const errors: string[] = []
  if (!isRecord(raw)) {
    errors.push('入力がオブジェクトではないため、既定値で試算しました。')
  }
  const source = isRecord(raw) ? raw : {}
  if (source.worldName !== undefined && typeof source.worldName !== 'string') {
    errors.push('ワールド名を文字列として扱いました。')
  }
  const targetRaw = source.target
  let target: AudioLinkTarget = 'quest'
  if (targetRaw === 'pc' || targetRaw === 'quest') target = targetRaw
  else if (targetRaw !== undefined) errors.push('ターゲットを Quest に補正しました。')

  const readNumber = (
    value: unknown, [min, max]: readonly [number, number], label: string, integer: boolean,
  ): number => {
    if (value === undefined) return min
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      errors.push(label + ' が数値でないため ' + min + ' に補正しました。')
      return min
    }
    const bounded = Math.max(min, Math.min(max, value))
    if (bounded !== value) errors.push(label + ' を ' + min + '〜' + max + ' に補正しました。')
    return integer ? Math.trunc(bounded) : bounded
  }

  const rawAudio = isRecord(source.audioLink) ? source.audioLink : {}
  if (source.audioLink !== undefined && !isRecord(source.audioLink)) {
    errors.push('AudioLink 設定を既定値に補正しました。')
  }
  const audioFlag = (key: string) => {
    const value = rawAudio[key]
    if (value !== undefined && typeof value !== 'boolean') {
      errors.push('AudioLink の ' + key + ' を真偽値として扱いました。')
    }
    return value === true
  }
  const audioLink: AudioLinkConfig = {
    enabled: audioFlag('enabled'),
    reactiveMaterials: readNumber(
      rawAudio.reactiveMaterials, AUDIOLINK_LIMITS.reactiveMaterials, 'AudioLink 対応マテリアル数', true,
    ),
    screenCoverageRatio: readNumber(
      rawAudio.screenCoverageRatio, AUDIOLINK_LIMITS.screenCoverageRatio, '画面占有率', false,
    ),
    themeColorsEnabled: audioFlag('themeColorsEnabled'),
    chronoTensityEnabled: audioFlag('chronoTensityEnabled'),
    audioReactiveParticles: readNumber(
      rawAudio.audioReactiveParticles, AUDIOLINK_LIMITS.audioReactiveParticles,
      'リアクティブパーティクル数', true,
    ),
  }

  const rawPost = isRecord(source.postProcess) ? source.postProcess : {}
  if (source.postProcess !== undefined && !isRecord(source.postProcess)) {
    errors.push('ポストプロセス設定を既定値に補正しました。')
  }
  const postFlag = (key: string) => {
    const value = rawPost[key]
    if (value !== undefined && typeof value !== 'boolean') {
      errors.push('ポストプロセスの ' + key + ' を真偽値として扱いました。')
    }
    return value === true
  }
  const postProcess: PostProcessConfig = {
    bloom: postFlag('bloom'),
    bloomHighQuality: postFlag('bloomHighQuality'),
    colorGrading: postFlag('colorGrading'),
    ambientOcclusion: postFlag('ambientOcclusion'),
    depthOfField: postFlag('depthOfField'),
    motionBlur: postFlag('motionBlur'),
    realtimeShadowLights: readNumber(
      rawPost.realtimeShadowLights, AUDIOLINK_LIMITS.realtimeShadowLights, 'リアルタイム影ライト数', true,
    ),
  }

  const rawFallback = isRecord(source.fallback) ? source.fallback : {}
  if (source.fallback !== undefined && !isRecord(source.fallback)) {
    errors.push('フォールバック設定を既定値に補正しました。')
  }
  const fallbackFlag = (key: string) => {
    const value = rawFallback[key]
    if (value !== undefined && typeof value !== 'boolean') {
      errors.push('フォールバックの ' + key + ' を真偽値として扱いました。')
    }
    return value === true
  }
  const fallback: AudioLinkFallbackOptions = {
    stripPostProcessOnQuest: fallbackFlag('stripPostProcessOnQuest'),
    useHalfRateAudioLink: fallbackFlag('useHalfRateAudioLink'),
    disableHeavyVrEffects: fallbackFlag('disableHeavyVrEffects'),
    downgradeBloomQuality: fallbackFlag('downgradeBloomQuality'),
  }

  return {
    input: { worldName: asText(source.worldName), target, audioLink, postProcess, fallback },
    errors,
  }
}

export function normalizeAudioLinkBudgetInput(raw: AudioLinkBudgetInput): AudioLinkBudgetInput {
  return normalizeWithErrors(raw).input
}

type EffectivePostProcess = {
  bloom: boolean
  bloomHighQuality: boolean
  colorGrading: boolean
  ambientOcclusion: boolean
  depthOfField: boolean
  motionBlur: boolean
}

type CostComponents = {
  audioLinkGpuMs: number
  audioLinkVramMb: number
  bloomGpuMs: number
  bloomVramMb: number
  colorGradingGpuMs: number
  colorGradingVramMb: number
  ambientOcclusionGpuMs: number
  ambientOcclusionVramMb: number
  depthOfFieldGpuMs: number
  depthOfFieldVramMb: number
  motionBlurGpuMs: number
  motionBlurVramMb: number
  shadowGpuMs: number
  shadowVramMb: number
}

export interface AudioLinkSide {
  gpuMs: number
  vramMb: number
  status: AudioLinkStatus
  audioLinkEnabled: boolean
  halfRate: boolean
  postProcessEnabled: boolean
  postProcess: EffectivePostProcess
  realtimeShadowLights: number
  components: CostComponents
}

export interface AudioLinkReduction {
  before: number
  after: number
  amount: number
  percent: number
}

export interface AudioLinkBreakdownRow {
  key: string
  label: string
  beforeGpuMs: number
  afterGpuMs: number
  beforeVramMb: number
  afterVramMb: number
}

function usesPostProcess(value: EffectivePostProcess) {
  return value.bloom || value.colorGrading || value.ambientOcclusion || value.depthOfField || value.motionBlur
}

function effectiveBefore(input: AudioLinkBudgetInput): EffectivePostProcess {
  const post = input.postProcess
  return {
    bloom: post.bloom,
    bloomHighQuality: post.bloom && post.bloomHighQuality,
    colorGrading: post.colorGrading,
    ambientOcclusion: post.ambientOcclusion,
    depthOfField: post.depthOfField,
    motionBlur: post.motionBlur,
  }
}

function effectiveAfter(input: AudioLinkBudgetInput): EffectivePostProcess {
  const post = input.postProcess
  const strip = input.target === 'quest' && input.fallback.stripPostProcessOnQuest
  const heavyDisabled = input.fallback.disableHeavyVrEffects
  const bloom = !strip && post.bloom
  return {
    bloom,
    bloomHighQuality: bloom && post.bloomHighQuality && !input.fallback.downgradeBloomQuality,
    colorGrading: !strip && post.colorGrading,
    ambientOcclusion: !strip && post.ambientOcclusion && !heavyDisabled,
    depthOfField: !strip && post.depthOfField && !heavyDisabled,
    motionBlur: !strip && post.motionBlur && !heavyDisabled,
  }
}

function computeSide(
  input: AudioLinkBudgetInput,
  options: { halfRate: boolean; post: EffectivePostProcess },
): AudioLinkSide {
  const quest = input.target === 'quest'
  const audio = input.audioLink
  const audioEnabled = audio.enabled
  const coverage = Math.max(0, Math.min(1, audio.screenCoverageRatio))
  let audioLinkGpuMs = 0
  let audioLinkVramMb = 0
  if (audioEnabled) {
    const base = 0.15
      + audio.reactiveMaterials * 0.04 * (0.35 + coverage * 1.3)
      + (audio.themeColorsEnabled ? 0.12 + coverage * 0.25 : 0)
      + (audio.chronoTensityEnabled ? 0.18 : 0)
      + audio.audioReactiveParticles * 0.05
    audioLinkGpuMs = base * (quest ? 1.35 : 1) * (options.halfRate ? 0.55 : 1)
    audioLinkVramMb = 4
      + audio.reactiveMaterials * 0.45
      + (audio.themeColorsEnabled ? 1.5 : 0)
      + audio.audioReactiveParticles * 0.6
  }

  const ppScale = quest ? 2.2 : 1
  const post = options.post
  const bloomGpuMs = post.bloom ? (post.bloomHighQuality ? 0.9 : 0.45) * ppScale : 0
  const bloomVramMb = post.bloom ? (post.bloomHighQuality ? 10 : 5) : 0
  const colorGradingGpuMs = post.colorGrading ? 0.18 * ppScale : 0
  const colorGradingVramMb = post.colorGrading ? 1 : 0
  const ambientOcclusionGpuMs = post.ambientOcclusion ? 0.6 * ppScale : 0
  const ambientOcclusionVramMb = post.ambientOcclusion ? 6 : 0
  const depthOfFieldGpuMs = post.depthOfField ? 0.55 * ppScale : 0
  const depthOfFieldVramMb = post.depthOfField ? 5 : 0
  const motionBlurGpuMs = post.motionBlur ? 0.4 * ppScale : 0
  const motionBlurVramMb = post.motionBlur ? 3 : 0
  const shadowGpuMs = input.postProcess.realtimeShadowLights * (quest ? 0.55 : 0.25)
  const shadowVramMb = input.postProcess.realtimeShadowLights * 4

  const components: CostComponents = {
    audioLinkGpuMs: round2(audioLinkGpuMs),
    audioLinkVramMb: round2(audioLinkVramMb),
    bloomGpuMs: round2(bloomGpuMs),
    bloomVramMb: round2(bloomVramMb),
    colorGradingGpuMs: round2(colorGradingGpuMs),
    colorGradingVramMb: round2(colorGradingVramMb),
    ambientOcclusionGpuMs: round2(ambientOcclusionGpuMs),
    ambientOcclusionVramMb: round2(ambientOcclusionVramMb),
    depthOfFieldGpuMs: round2(depthOfFieldGpuMs),
    depthOfFieldVramMb: round2(depthOfFieldVramMb),
    motionBlurGpuMs: round2(motionBlurGpuMs),
    motionBlurVramMb: round2(motionBlurVramMb),
    shadowGpuMs: round2(shadowGpuMs),
    shadowVramMb: round2(shadowVramMb),
  }
  const gpuMs = round2(
    components.audioLinkGpuMs + components.bloomGpuMs + components.colorGradingGpuMs
    + components.ambientOcclusionGpuMs + components.depthOfFieldGpuMs + components.motionBlurGpuMs
    + components.shadowGpuMs,
  )
  const vramMb = round2(
    components.audioLinkVramMb + components.bloomVramMb + components.colorGradingVramMb
    + components.ambientOcclusionVramMb + components.depthOfFieldVramMb + components.motionBlurVramMb
    + components.shadowVramMb,
  )
  const budget = AUDIOLINK_BUDGETS[input.target]
  const status: AudioLinkStatus = gpuMs > budget.gpuMs.limit || vramMb > budget.vramMb.limit ? 'over'
    : gpuMs > budget.gpuMs.warn || vramMb > budget.vramMb.warn ? 'warn' : 'ok'
  return {
    gpuMs,
    vramMb,
    status,
    audioLinkEnabled: audioEnabled,
    halfRate: audioEnabled && options.halfRate,
    postProcessEnabled: usesPostProcess(options.post),
    postProcess: options.post,
    realtimeShadowLights: input.postProcess.realtimeShadowLights,
    components,
  }
}

function reduction(before: number, after: number): AudioLinkReduction {
  const amount = round2(before - after)
  const percent = before > 0 ? round2(amount / before * 100) : 0
  return { before: round2(before), after: round2(after), amount, percent }
}

export function evaluateAudioLinkBudget(raw: AudioLinkBudgetInput) {
  const { input, errors } = normalizeWithErrors(raw)
  const budget = AUDIOLINK_BUDGETS[input.target]
  const beforePost = effectiveBefore(input)
  const afterPost = effectiveAfter(input)
  const before = computeSide(input, { halfRate: false, post: beforePost })
  const after = computeSide(input, {
    halfRate: input.fallback.useHalfRateAudioLink && input.audioLink.enabled,
    post: afterPost,
  })

  const quest = input.target === 'quest'
  const questCompatibilityWarnings: string[] = []
  if (quest && after.postProcessEnabled) {
    const blocked: string[] = []
    if (after.postProcess.bloom) blocked.push('Bloom')
    if (after.postProcess.colorGrading) blocked.push('Color Grading')
    if (after.postProcess.ambientOcclusion) blocked.push('Ambient Occlusion')
    if (after.postProcess.depthOfField) blocked.push('Depth of Field')
    if (after.postProcess.motionBlur) blocked.push('Motion Blur')
    questCompatibilityWarnings.push(
      'Quest の VRChat では Post-Processing（' + blocked.join(' / ')
      + '）が Tile-Based GPU で高負荷となり非推奨です。Quest 用ビルドでは無効化し、Emission やベイク済みライトマップで置き換えてください。',
    )
    if (after.postProcess.bloom) {
      questCompatibilityWarnings.push(
        'Bloom は Quest で追加パスとメモリを消費します。発光は Emission マテリアルと加算パーティクルで表現してください。',
      )
    }
    if (after.postProcess.ambientOcclusion) {
      questCompatibilityWarnings.push(
        'Ambient Occlusion は Quest で高負荷です。陰影は Lightmap と頂点カラーに焼き込んでください。',
      )
    }
  }
  const vrComfortWarnings: string[] = []
  if (!quest) {
    if (after.postProcess.ambientOcclusion) {
      vrComfortWarnings.push('Ambient Occlusion は VR では極めて高負荷です。PC でも多用せず、静的な陰影はベイクで代替してください。')
    }
    if (after.postProcess.depthOfField) {
      vrComfortWarnings.push('Depth of Field は VR で酔いと高負荷を招くため非推奨です。視線誘導は明度と色で行ってください。')
    }
    if (after.postProcess.motionBlur) {
      vrComfortWarnings.push('Motion Blur は VR 非推奨です。HMD の残像や酔いを招くため無効化してください。')
    }
  }

  let status: AudioLinkStatus = after.status
  if (quest && after.postProcessEnabled) status = 'over'
  else if (status === 'ok' && vrComfortWarnings.length > 0) status = 'warn'

  const breakdown: AudioLinkBreakdownRow[] = [
    {
      key: 'audioLink', label: 'AudioLink',
      beforeGpuMs: before.components.audioLinkGpuMs, afterGpuMs: after.components.audioLinkGpuMs,
      beforeVramMb: before.components.audioLinkVramMb, afterVramMb: after.components.audioLinkVramMb,
    },
    {
      key: 'bloom', label: 'Bloom',
      beforeGpuMs: before.components.bloomGpuMs, afterGpuMs: after.components.bloomGpuMs,
      beforeVramMb: before.components.bloomVramMb, afterVramMb: after.components.bloomVramMb,
    },
    {
      key: 'colorGrading', label: 'Color Grading',
      beforeGpuMs: before.components.colorGradingGpuMs, afterGpuMs: after.components.colorGradingGpuMs,
      beforeVramMb: before.components.colorGradingVramMb, afterVramMb: after.components.colorGradingVramMb,
    },
    {
      key: 'ambientOcclusion', label: 'Ambient Occlusion',
      beforeGpuMs: before.components.ambientOcclusionGpuMs, afterGpuMs: after.components.ambientOcclusionGpuMs,
      beforeVramMb: before.components.ambientOcclusionVramMb, afterVramMb: after.components.ambientOcclusionVramMb,
    },
    {
      key: 'depthOfField', label: 'Depth of Field',
      beforeGpuMs: before.components.depthOfFieldGpuMs, afterGpuMs: after.components.depthOfFieldGpuMs,
      beforeVramMb: before.components.depthOfFieldVramMb, afterVramMb: after.components.depthOfFieldVramMb,
    },
    {
      key: 'motionBlur', label: 'Motion Blur',
      beforeGpuMs: before.components.motionBlurGpuMs, afterGpuMs: after.components.motionBlurGpuMs,
      beforeVramMb: before.components.motionBlurVramMb, afterVramMb: after.components.motionBlurVramMb,
    },
    {
      key: 'shadows', label: 'リアルタイム影ライト',
      beforeGpuMs: before.components.shadowGpuMs, afterGpuMs: after.components.shadowGpuMs,
      beforeVramMb: before.components.shadowVramMb, afterVramMb: after.components.shadowVramMb,
    },
  ]

  const metrics = [
    {
      key: 'gpuMs' as const,
      label: '追加 GPU 負荷',
      unit: 'ms',
      value: after.gpuMs,
      before: before.gpuMs,
      limit: budget.gpuMs.limit,
      warnLimit: budget.gpuMs.warn,
      utilization: round2(budget.gpuMs.limit > 0 ? after.gpuMs / budget.gpuMs.limit * 100 : 0),
      status: after.gpuMs > budget.gpuMs.limit ? 'over' as const
        : after.gpuMs > budget.gpuMs.warn ? 'warn' as const : 'ok' as const,
      reduction: reduction(before.gpuMs, after.gpuMs),
    },
    {
      key: 'vramMb' as const,
      label: '追加 VRAM',
      unit: 'MB',
      value: after.vramMb,
      before: before.vramMb,
      limit: budget.vramMb.limit,
      warnLimit: budget.vramMb.warn,
      utilization: round2(budget.vramMb.limit > 0 ? after.vramMb / budget.vramMb.limit * 100 : 0),
      status: after.vramMb > budget.vramMb.limit ? 'over' as const
        : after.vramMb > budget.vramMb.warn ? 'warn' as const : 'ok' as const,
      reduction: reduction(before.vramMb, after.vramMb),
    },
  ]

  const reductions = {
    gpuMs: reduction(before.gpuMs, after.gpuMs),
    vramMb: reduction(before.vramMb, after.vramMb),
  }

  const recommendations: string[] = []
  const options = input.fallback
  if (input.audioLink.enabled && !options.useHalfRateAudioLink) {
    recommendations.push(
      'AudioLink の更新を半分に間引く（Half Rate）と、AudioLink の GPU 更新負荷を約 45% 削減できます。'
      + '音楽の反応速度を確認しながら適用してください。',
    )
  }
  if (quest && after.postProcessEnabled && !options.stripPostProcessOnQuest) {
    recommendations.push(
      'Quest 向けに Post-Processing を無効化し、Bloom は Emission、陰影はベイク済みライトマップへ置き換えてください。',
    )
  }
  if ((after.postProcess.ambientOcclusion || after.postProcess.depthOfField || after.postProcess.motionBlur)
    && !options.disableHeavyVrEffects) {
    recommendations.push(
      'Ambient Occlusion / Depth of Field / Motion Blur は VR で高負荷または酔いの原因になります。無効化して軽量な演出へ置き換えてください。',
    )
  }
  if (after.postProcess.bloom && after.postProcess.bloomHighQuality && !options.downgradeBloomQuality) {
    recommendations.push(
      'Bloom を低品質設定へ下げると、GPU 負荷と VRAM を削減できます。発光の見え方を確認して調整してください。',
    )
  }
  if (status === 'over' && input.audioLink.enabled && input.audioLink.reactiveMaterials > 0) {
    recommendations.push(
      'AudioLink 対応マテリアル数と画面占有率を見直し、主要な演出だけに限定してください。',
    )
  }
  if (status === 'over' && quest) {
    recommendations.push(
      'Quest 目標を超えています。Quest 版は軽量な演出に絞るか、PC 専用ワールドとして分離してください。',
    )
  }
  if (status !== 'ok' && after.realtimeShadowLights > 0) {
    recommendations.push(
      'リアルタイム影付きライトを減らし、固定光源を Baked に切り替えて GPU 負荷と VRAM を削減してください。',
    )
  }
  if (recommendations.length === 0) {
    const summary = status === 'ok' ? '現在の設定は目標内です。'
      : status === 'warn' ? '予算の警告しきい値を超えています。'
        : '予算の上限を超えています。'
    recommendations.push(summary + 'Unity Profiler と VRChat 実機で追加負荷を確認してください。')
  }

  const fallbackChecklist = [
    'Quest では Post-Processing を無効化し、Bloom の代わりに Emission マテリアルと加算パーティクルで発光を表現する。',
    'Ambient Occlusion の代わりにベイク済み Lightmap と頂点カラーで陰影を焼き込む。',
    'Color Grading はテクスチャ側の色調整で代替し、Quest ビルドでは LUT パスを追加しない。',
    'AudioLink は主要なマテリアルとパーティクルに限定し、必要なら Half Rate で更新を間引く。',
    'リアルタイム影付きライトを減らし、固定光源は Baked / Mixed ライトとして焼き込む。',
    'VRChat の Quest 実機で Profiler と Frame Debugger を確認し、GPU 時間とメモリを再測定する。',
  ]

  return {
    input,
    errors,
    target: input.target,
    budget,
    before,
    after,
    metrics,
    breakdown,
    reductions,
    status,
    questCompatibilityWarnings,
    vrComfortWarnings,
    warnings: [...questCompatibilityWarnings, ...vrComfortWarnings],
    recommendations,
    fallbackChecklist,
    assumption: audioLinkAssumption,
  }
}

export type AudioLinkBudgetReport = ReturnType<typeof evaluateAudioLinkBudget>

const markdownText = (value: string) => value.replace(/[\r\n\u0085\u2028\u2029]+/g, ' ')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/[\\`*_\[\]|]/g, '\\$&')

const displayNumber = (value: number) => {
  const n = round2(value)
  if (Number.isInteger(n)) return String(n)
  return n.toFixed(2).replace(/\.?0+$/, '')
}

const percentText = (value: number) => displayNumber(value) + '%'

function boolText(value: boolean) {
  return value ? '有効' : '無効'
}

export function buildAudioLinkBudgetMarkdown(report: AudioLinkBudgetReport): string {
  const input = report.input
  const name = markdownText(input.worldName.trim()) || safeName(input.worldName)
  const targetLabel = input.target === 'quest' ? 'Quest' : 'PC'
  const comparisonRows = report.metrics.map(metric => {
    const unit = metric.unit === 'ms' ? ' ms' : ' MB'
    return `| ${metric.label} | ${displayNumber(metric.before)}${unit} | ${displayNumber(metric.value)}${unit} | `
      + `-${displayNumber(metric.reduction.amount)}${unit} | -${percentText(metric.reduction.percent)} | `
      + `${displayNumber(metric.limit)}${unit} | ${displayNumber(metric.warnLimit)}${unit} | ${metric.utilization}% | ${AUDIOLINK_STATUS_LABELS[metric.status]} |`
  }).join('\n')
  const breakdownRows = report.breakdown.map(row =>
    `| ${markdownText(row.label)} | ${displayNumber(row.beforeGpuMs)} ms | ${displayNumber(row.afterGpuMs)} ms | `
    + `${displayNumber(row.beforeVramMb)} MB | ${displayNumber(row.afterVramMb)} MB |`).join('\n')
  const warningLines = report.warnings.length
    ? report.warnings.map(warning => '- ' + markdownText(warning)).join('\n')
    : '- 警告はありません。'
  const errorBlock = report.errors.length
    ? '\n## 入力補正\n\n' + report.errors.map(error => '- ' + markdownText(error)).join('\n') + '\n'
    : ''
  const audio = input.audioLink
  const post = input.postProcess
  const fallback = input.fallback
  return `# ${name} の AudioLink・ポストプロセス負荷予算

${targetLabel} · ${report.budget.hz} Hz / ${AUDIOLINK_STATUS_LABELS[report.status]}

- AudioLink: ${boolText(audio.enabled)}（対応マテリアル ${audio.reactiveMaterials} 件、画面占有率 ${Math.round(audio.screenCoverageRatio * 100)}%、Theme Colors ${boolText(audio.themeColorsEnabled)}、ChronoTensity ${boolText(audio.chronoTensityEnabled)}、リアクティブパーティクル ${audio.audioReactiveParticles} 基）
- ポストプロセス: Bloom ${boolText(post.bloom)}${post.bloom ? (post.bloomHighQuality ? '（高品質）' : '（標準）') : ''} / Color Grading ${boolText(post.colorGrading)} / AO ${boolText(post.ambientOcclusion)} / DoF ${boolText(post.depthOfField)} / Motion Blur ${boolText(post.motionBlur)} / 影付きライト ${post.realtimeShadowLights} 灯
- フォールバック: Quest で PP を無効化 ${boolText(fallback.stripPostProcessOnQuest)} / AudioLink Half Rate ${boolText(fallback.useHalfRateAudioLink)} / 重量 VR 演出を無効化 ${boolText(fallback.disableHeavyVrEffects)} / Bloom 品質を下げる ${boolText(fallback.downgradeBloomQuality)}
- 追加 GPU 負荷 ${displayNumber(report.before.gpuMs)} → ${displayNumber(report.after.gpuMs)} ms、追加 VRAM ${displayNumber(report.before.vramMb)} → ${displayNumber(report.after.vramMb)} MB
- 上限: 追加 GPU ${displayNumber(report.budget.gpuMs.limit)} ms（警告 ${displayNumber(report.budget.gpuMs.warn)} ms）、追加 VRAM ${displayNumber(report.budget.vramMb.limit)} MB（警告 ${displayNumber(report.budget.vramMb.warn)} MB）
${errorBlock}
## Before / After 比較

| 指標 | Before | After | 削減量 | 削減率 | 上限 | 警告 | 使用率 | 判定 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
${comparisonRows}

## AudioLink / ポストプロセス内訳

| 項目 | Before GPU | After GPU | Before VRAM | After VRAM |
| --- | ---: | ---: | ---: | ---: |
${breakdownRows}

## Quest 互換性・VR 酔い警告

${warningLines}

## Quest フォールバック手順

${report.fallbackChecklist.map(item => '- [ ] ' + markdownText(item)).join('\n')}

${report.assumption}

## 改善提案

${report.recommendations.map(tip => '- [ ] ' + markdownText(tip)).join('\n')}
`
}

const floatLiteral = (value: number) => {
  const n = Math.fround(Number.isFinite(value) ? value : 0)
  return (Object.is(n, -0) ? 0 : n).toString() + 'f'
}

const intLiteral = (value: number) => String(Math.trunc(Number.isFinite(value) ? value : 0))

export function generateAudioLinkAuditScript(report: AudioLinkBudgetReport): GeneratedFile {
  const input = report.input
  const safe = safeName(input.worldName)
  const className = 'VRForge_' + safe + '_AudioLinkAudit'
  const script = `#if UNITY_EDITOR
using System.Collections.Generic;
using UnityEditor;
using UnityEngine;
using UnityEngine.SceneManagement;

public static class ${className}
{
    private const string WorldName = ${quoteCSharp(input.worldName)};
    private const bool TargetQuest = ${input.target === 'quest' ? 'true' : 'false'};
    private const bool AudioLinkEnabled = ${input.audioLink.enabled ? 'true' : 'false'};
    private const float GpuLimitMs = ${floatLiteral(report.budget.gpuMs.limit)};
    private const float VramLimitMb = ${floatLiteral(report.budget.vramMb.limit)};
    private const float EstimatedGpuMs = ${floatLiteral(report.after.gpuMs)};
    private const float EstimatedVramMb = ${floatLiteral(report.after.vramMb)};

    [MenuItem("VRForge/AudioLink/Audit ${className}")]
    public static void Audit()
    {
        var sceneRoots = SceneManager.GetActiveScene().GetRootGameObjects();
        var selectedRoots = Selection.gameObjects;
        var roots = selectedRoots.Length > 0 ? selectedRoots : sceneRoots;
        var audioLinkObjects = new HashSet<GameObject>();
        var postProcessVolumeObjects = new HashSet<GameObject>();
        var postProcessLayerObjects = new HashSet<GameObject>();
        var audioLinkRendererObjects = new HashSet<GameObject>();
        var shadowLightObjects = new HashSet<GameObject>();

        foreach (var root in roots)
        {
            foreach (var component in root.GetComponentsInChildren<Component>(true))
            {
                if (component == null) continue;
                var typeName = component.GetType().Name;
                if (typeName == "AudioLink") audioLinkObjects.Add(component.gameObject);
                if (typeName == "PostProcessVolume") postProcessVolumeObjects.Add(component.gameObject);
                if (typeName == "PostProcessLayer") postProcessLayerObjects.Add(component.gameObject);
                var light = component as Light;
                if (light != null && light.shadows != LightShadows.None &&
                    light.lightmapBakeType != LightmapBakeType.Baked)
                    shadowLightObjects.Add(light.gameObject);
            }
            foreach (var renderer in root.GetComponentsInChildren<MeshRenderer>(true))
            {
                if (renderer == null) continue;
                foreach (var material in renderer.sharedMaterials)
                {
                    if (material == null || material.shader == null) continue;
                    if (material.shader.name.IndexOf("AudioLink", System.StringComparison.OrdinalIgnoreCase) >= 0)
                    {
                        audioLinkRendererObjects.Add(renderer.gameObject);
                        break;
                    }
                }
            }
        }

        Debug.Log("[VRForge] " + WorldName + " AudioLink監査: AudioLink " + audioLinkObjects.Count +
            " / AudioLinkシェーダー MeshRenderer " + audioLinkRendererObjects.Count +
            " / PostProcessVolume " + postProcessVolumeObjects.Count +
            " / PostProcessLayer " + postProcessLayerObjects.Count +
            " / リアルタイム影ライト " + shadowLightObjects.Count, Selection.activeGameObject);
        Debug.Log("[VRForge] 推定追加 GPU " + EstimatedGpuMs + "/" + GpuLimitMs +
            " ms / 追加 VRAM " + EstimatedVramMb + "/" + VramLimitMb +
            " MB（" + (TargetQuest ? "Quest" : "PC") + "）/ AudioLink " + AudioLinkEnabled, Selection.activeGameObject);
        if (TargetQuest && postProcessVolumeObjects.Count > 0)
            Debug.LogWarning("[VRForge] Quest ターゲットで PostProcessVolume が " +
                postProcessVolumeObjects.Count + " 件あります。Quest では Post-Processing を無効化し、Emission やベイクで代替してください。",
                Selection.activeGameObject);
        if (TargetQuest && postProcessLayerObjects.Count > 0)
            Debug.LogWarning("[VRForge] Quest ターゲットで PostProcessLayer が " +
                postProcessLayerObjects.Count + " 件あります。Quest 向けビルドでは無効化を確認してください。",
                Selection.activeGameObject);
        if (EstimatedGpuMs > GpuLimitMs || EstimatedVramMb > VramLimitMb)
            Debug.LogWarning("[VRForge] 見積もりが " + (TargetQuest ? "Quest" : "PC") +
                " の上限を超過しています。Profiler と Frame Debugger で実測を確認してください。",
                Selection.activeGameObject);
    }
}
#endif
`
  return {
    filename: 'Editor/VRForge_' + safe + '_AudioLinkAudit.cs',
    language: 'csharp',
    content: script,
  }
}

export function generateAudioLinkBudgetBundle(report: AudioLinkBudgetReport): GeneratedFile[] {
  const input = report.input
  const safe = safeName(input.worldName)
  return [
    generateAudioLinkAuditScript(report),
    {
      filename: 'VRForge_' + safe + '_AudioLinkBudget.md',
      language: 'markdown',
      content: buildAudioLinkBudgetMarkdown(report),
    },
    {
      filename: 'VRForge_' + safe + '_AudioLinkBudget.json',
      language: 'json',
      content: JSON.stringify({ input, report }, null, 2),
    },
  ]
}
