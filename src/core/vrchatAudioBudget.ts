import type { GeneratedFile } from './generators'
import { quoteCSharp } from './csharp'
import { safeName } from './safeName'

export type AudioTarget = 'pc' | 'quest' | 'both'
export type AudioCompression = 'Vorbis' | 'ADPCM' | 'PCM'
export type AudioLoadType = 'Streaming' | 'CompressedInMemory' | 'DecompressOnLoad'
export type AudioSampleRate = 22050 | 44100 | 48000

export interface VrchatVoiceConfig {
  gainDb: number
  nearMeters: number
  farMeters: number
  volumetricRadius: number
  lowpass: boolean
  playerCount: number
  activeSpeakers: number
}

export interface VrchatAudioSourcesConfig {
  spatialSourceCount: number
  avatarAudioSources: number
  bgmClipMinutes: number
  sfxClipCount: number
  sampleRateHz: AudioSampleRate
  compression: AudioCompression
  loadType: AudioLoadType
  forceToMono: boolean
  vorbisQuality: number
}

export interface VrchatAudioOptimizeConfig {
  forceStreamingBgm: boolean
  forceMonoSfx: boolean
  capSpatialSources: boolean
  useVorbisQuality70: boolean
}

export interface VrchatAudioBudgetInput {
  id?: string
  label?: string
  worldName: string
  target: AudioTarget
  voice: VrchatVoiceConfig
  sources: VrchatAudioSourcesConfig
  optimize: VrchatAudioOptimizeConfig
}

export type AudioStatus = 'ok' | 'warn' | 'over'

export interface AudioThreshold {
  limit: number
  warn: number
}

export const VRCHAT_AUDIO_TARGETS: readonly AudioTarget[] = ['pc', 'quest', 'both']
export const VRCHAT_AUDIO_COMPRESSIONS: readonly AudioCompression[] = ['Vorbis', 'ADPCM', 'PCM']
export const VRCHAT_AUDIO_LOAD_TYPES: readonly AudioLoadType[] = ['Streaming', 'CompressedInMemory', 'DecompressOnLoad']
export const VRCHAT_AUDIO_SAMPLE_RATES: readonly AudioSampleRate[] = [22050, 44100, 48000]

export const VRCHAT_AUDIO_TARGET_LABELS: Readonly<Record<AudioTarget, string>> = {
  pc: 'PC',
  quest: 'Quest',
  both: 'PC + Quest',
}

export const VRCHAT_AUDIO_STATUS_LABELS: Readonly<Record<AudioStatus, string>> = {
  ok: '予算内',
  warn: '注意',
  over: '予算超過',
}

export const VRCHAT_AUDIO_LIMITS = {
  gainDb: [0, 24],
  nearMeters: [0, 100],
  farMeters: [0, 200],
  volumetricRadius: [0, 50],
  playerCount: [1, 80],
  activeSpeakers: [0, 80],
  spatialSourceCount: [0, 64],
  avatarAudioSources: [0, 64],
  bgmClipMinutes: [0, 120],
  sfxClipCount: [0, 200],
  vorbisQuality: [0, 100],
} as const

export const VRCHAT_AUDIO_BUDGETS: Readonly<Record<'pc' | 'quest', {
  ramMb: AudioThreshold
  cpuMs: AudioThreshold
}>> = {
  pc: {
    ramMb: { limit: 96, warn: 72 },
    cpuMs: { limit: 3, warn: 1.8 },
  },
  quest: {
    ramMb: { limit: 24, warn: 16 },
    cpuMs: { limit: 2, warn: 1.4 },
  },
}

export const VRCHAT_AUDIO_STREAMING_BUFFER_MB = 0.5
export const VRCHAT_AUDIO_SFX_CLIP_SECONDS = 2
export const VRCHAT_AUDIO_QUEST_CPU_FACTOR = 2.2
export const VRCHAT_AUDIO_SPATIAL_CAP = { pc: 6, quest: 4 } as const
export const vrchatAudioAssumption =
  '音声 RAM は 16-bit PCM 展開サイズ、CompressedInMemory の Vorbis / ADPCM 圧縮率、Streaming の固定バッファ 0.5 MB（SFX は 1 本 2 秒換算）から概算します。CPU は同時話者、空間音源、アバター音源の ONSP 処理係数から算出し、Quest は約 2.2 倍として見積もります。実測値ではないため、Unity Profiler と VRChat 実機で確認してください。'

const NO_OPTIMIZE: VrchatAudioOptimizeConfig = {
  forceStreamingBgm: false,
  forceMonoSfx: false,
  capSpatialSources: false,
  useVorbisQuality70: false,
}

const cafeChat: VrchatAudioBudgetInput = {
  worldName: 'CafeVoice',
  target: 'pc',
  voice: {
    gainDb: 15,
    nearMeters: 0,
    farMeters: 15,
    volumetricRadius: 0,
    lowpass: true,
    playerCount: 20,
    activeSpeakers: 4,
  },
  sources: {
    spatialSourceCount: 2,
    avatarAudioSources: 2,
    bgmClipMinutes: 2,
    sfxClipCount: 4,
    sampleRateHz: 44100,
    compression: 'Vorbis',
    loadType: 'Streaming',
    forceToMono: false,
    vorbisQuality: 80,
  },
  optimize: { ...NO_OPTIMIZE, forceStreamingBgm: true, forceMonoSfx: true, useVorbisQuality70: true },
}

const clubLive: VrchatAudioBudgetInput = {
  worldName: 'ClubLiveAudio',
  target: 'pc',
  voice: {
    gainDb: 18,
    nearMeters: 2,
    farMeters: 35,
    volumetricRadius: 4,
    lowpass: true,
    playerCount: 40,
    activeSpeakers: 8,
  },
  sources: {
    spatialSourceCount: 12,
    avatarAudioSources: 3,
    bgmClipMinutes: 8,
    sfxClipCount: 10,
    sampleRateHz: 48000,
    compression: 'Vorbis',
    loadType: 'CompressedInMemory',
    forceToMono: false,
    vorbisQuality: 80,
  },
  optimize: {
    forceStreamingBgm: true,
    forceMonoSfx: true,
    capSpatialSources: true,
    useVorbisQuality70: true,
  },
}

const questLite: VrchatAudioBudgetInput = {
  worldName: 'QuestLiteAudio',
  target: 'quest',
  voice: {
    gainDb: 12,
    nearMeters: 0,
    farMeters: 12,
    volumetricRadius: 0,
    lowpass: true,
    playerCount: 12,
    activeSpeakers: 3,
  },
  sources: {
    spatialSourceCount: 4,
    avatarAudioSources: 1,
    bgmClipMinutes: 2,
    sfxClipCount: 4,
    sampleRateHz: 44100,
    compression: 'Vorbis',
    loadType: 'Streaming',
    forceToMono: true,
    vorbisQuality: 70,
  },
  optimize: {
    forceStreamingBgm: true,
    forceMonoSfx: true,
    capSpatialSources: true,
    useVorbisQuality70: true,
  },
}

const densePcm: VrchatAudioBudgetInput = {
  worldName: 'DenseUncompressed',
  target: 'pc',
  voice: {
    gainDb: 20,
    nearMeters: 0,
    farMeters: 25,
    volumetricRadius: 6,
    lowpass: false,
    playerCount: 60,
    activeSpeakers: 16,
  },
  sources: {
    spatialSourceCount: 28,
    avatarAudioSources: 8,
    bgmClipMinutes: 10,
    sfxClipCount: 24,
    sampleRateHz: 48000,
    compression: 'PCM',
    loadType: 'DecompressOnLoad',
    forceToMono: false,
    vorbisQuality: 100,
  },
  optimize: {
    forceStreamingBgm: true,
    forceMonoSfx: true,
    capSpatialSources: true,
    useVorbisQuality70: true,
  },
}

export const VRCHAT_AUDIO_PRESETS: readonly (VrchatAudioBudgetInput & { id: string; name: string })[] = [
  { ...cafeChat, id: 'cafe-chat', name: 'カフェ・雑談ワールド（20 人・同時話者 4）' },
  { ...clubLive, id: 'club-live', name: 'クラブ・ライブ会場（BGM 8 分・空間音源 12）' },
  { ...questLite, id: 'quest-lite', name: 'Quest 軽量イベント（Streaming・Mono）' },
  { ...densePcm, id: 'dense-pcm', name: '過密・無圧縮アンチパターン（PCM・48kHz）' },
]

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

const asText = (value: unknown) => (typeof value === 'string' ? value.trim() : '')

const round2 = (value: number) => {
  const n = Math.round((Number.isFinite(value) ? value : 0) * 100) / 100
  return Object.is(n, -0) ? 0 : n
}

const round4 = (value: number) => {
  const n = Math.round((Number.isFinite(value) ? value : 0) * 10000) / 10000
  return Object.is(n, -0) ? 0 : n
}

function normalizeWithErrors(raw: unknown): { input: VrchatAudioBudgetInput; errors: string[] } {
  const errors: string[] = []
  if (!isRecord(raw)) {
    errors.push('入力がオブジェクトではないため、既定値で試算しました。')
  }
  const source = isRecord(raw) ? raw : {}

  if (source.worldName !== undefined && typeof source.worldName !== 'string') {
    errors.push('ワールド名を文字列として扱いました。')
  }
  const id = typeof source.id === 'string' ? source.id.trim() : undefined
  const label = typeof source.label === 'string' ? source.label.trim() : undefined

  const readNumber = (
    value: unknown, [min, max]: readonly [number, number], labelText: string, integer: boolean,
    fallback: number = min,
  ): number => {
    if (value === undefined) return integer ? Math.trunc(fallback) : fallback
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      errors.push(labelText + ' が数値でないため ' + fallback + ' に補正しました。')
      return integer ? Math.trunc(fallback) : fallback
    }
    const bounded = Math.max(min, Math.min(max, value))
    if (bounded !== value) errors.push(labelText + ' を ' + min + '〜' + max + ' に補正しました。')
    return integer ? Math.trunc(bounded) : bounded
  }

  const readBool = (value: unknown, labelText: string): boolean => {
    if (value !== undefined && typeof value !== 'boolean') {
      errors.push(labelText + ' を真偽値として扱いました。')
    }
    return value === true
  }

  const rawTarget = source.target
  const target: AudioTarget = VRCHAT_AUDIO_TARGETS.includes(rawTarget as AudioTarget)
    ? rawTarget as AudioTarget
    : 'pc'
  if (rawTarget !== undefined && target !== rawTarget) {
    errors.push('ターゲットを PC に補正しました。')
  }

  const rawVoice = isRecord(source.voice) ? source.voice : {}
  if (source.voice !== undefined && !isRecord(source.voice)) {
    errors.push('ボイス設定を既定値に補正しました。')
  }
  const playerCount = readNumber(
    rawVoice.playerCount, VRCHAT_AUDIO_LIMITS.playerCount, 'インスタンス人数', true, 20,
  )
  const activeSpeakersRaw = readNumber(
    rawVoice.activeSpeakers, VRCHAT_AUDIO_LIMITS.activeSpeakers, '同時話者数', true, 0,
  )
  const activeSpeakers = Math.min(playerCount, activeSpeakersRaw)
  const nearMeters = readNumber(
    rawVoice.nearMeters, VRCHAT_AUDIO_LIMITS.nearMeters, 'Near 距離', false, 0,
  )
  const farMetersRaw = readNumber(
    rawVoice.farMeters, VRCHAT_AUDIO_LIMITS.farMeters, 'Far 距離', false, 15,
  )
  const farMeters = Math.max(nearMeters + 0.5, farMetersRaw)
  const volumetricRadius = readNumber(
    rawVoice.volumetricRadius, VRCHAT_AUDIO_LIMITS.volumetricRadius, 'Volumetric Radius', false, 0,
  )
  const voice: VrchatVoiceConfig = {
    gainDb: readNumber(rawVoice.gainDb, VRCHAT_AUDIO_LIMITS.gainDb, 'ボイス Gain', false, 15),
    nearMeters,
    farMeters,
    volumetricRadius: Math.min(volumetricRadius, round2(farMeters - 0.1)),
    lowpass: readBool(rawVoice.lowpass, 'ボイス Lowpass'),
    playerCount,
    activeSpeakers,
  }

  const rawSources = isRecord(source.sources) ? source.sources : {}
  if (source.sources !== undefined && !isRecord(source.sources)) {
    errors.push('音源設定を既定値に補正しました。')
  }
  const rawSampleRate = rawSources.sampleRateHz
  const sampleRateHz: AudioSampleRate = VRCHAT_AUDIO_SAMPLE_RATES.includes(rawSampleRate as AudioSampleRate)
    ? rawSampleRate as AudioSampleRate
    : 44100
  if (rawSampleRate !== undefined && sampleRateHz !== rawSampleRate) {
    errors.push('サンプルレートを 44100 Hz に補正しました。')
  }
  const rawCompression = rawSources.compression
  const compression: AudioCompression = VRCHAT_AUDIO_COMPRESSIONS.includes(rawCompression as AudioCompression)
    ? rawCompression as AudioCompression
    : 'Vorbis'
  if (rawCompression !== undefined && compression !== rawCompression) {
    errors.push('圧縮形式を Vorbis に補正しました。')
  }
  const rawLoadType = rawSources.loadType
  const loadType: AudioLoadType = VRCHAT_AUDIO_LOAD_TYPES.includes(rawLoadType as AudioLoadType)
    ? rawLoadType as AudioLoadType
    : 'Streaming'
  if (rawLoadType !== undefined && loadType !== rawLoadType) {
    errors.push('ロード方式を Streaming に補正しました。')
  }
  const sources: VrchatAudioSourcesConfig = {
    spatialSourceCount: readNumber(
      rawSources.spatialSourceCount, VRCHAT_AUDIO_LIMITS.spatialSourceCount, '空間音源数', true, 0,
    ),
    avatarAudioSources: readNumber(
      rawSources.avatarAudioSources, VRCHAT_AUDIO_LIMITS.avatarAudioSources, 'アバター音源数', true, 0,
    ),
    bgmClipMinutes: readNumber(
      rawSources.bgmClipMinutes, VRCHAT_AUDIO_LIMITS.bgmClipMinutes, 'BGM クリップ長', false, 0,
    ),
    sfxClipCount: readNumber(
      rawSources.sfxClipCount, VRCHAT_AUDIO_LIMITS.sfxClipCount, 'SFX クリップ数', true, 0,
    ),
    sampleRateHz,
    compression,
    loadType,
    forceToMono: readBool(rawSources.forceToMono, 'Mono 化'),
    vorbisQuality: readNumber(
      rawSources.vorbisQuality, VRCHAT_AUDIO_LIMITS.vorbisQuality, 'Vorbis 品質', false, 70,
    ),
  }

  const rawOptimize = isRecord(source.optimize) ? source.optimize : {}
  if (source.optimize !== undefined && !isRecord(source.optimize)) {
    errors.push('最適化設定を既定値に補正しました。')
  }
  const optimize: VrchatAudioOptimizeConfig = {
    forceStreamingBgm: readBool(rawOptimize.forceStreamingBgm, 'BGM Streaming 化'),
    forceMonoSfx: readBool(rawOptimize.forceMonoSfx, 'SFX Mono 化'),
    capSpatialSources: readBool(rawOptimize.capSpatialSources, '空間音源の上限化'),
    useVorbisQuality70: readBool(rawOptimize.useVorbisQuality70, 'Vorbis 品質 70 化'),
  }

  return {
    input: {
      ...(id !== undefined ? { id } : {}),
      ...(label !== undefined ? { label } : {}),
      worldName: asText(source.worldName),
      target,
      voice,
      sources,
      optimize,
    },
    errors,
  }
}

export function normalizeVrchatAudioInput(raw: unknown): VrchatAudioBudgetInput {
  return normalizeWithErrors(raw).input
}

type EffectiveSettings = {
  spatialSourceCount: number
  avatarAudioSources: number
  bgmClipMinutes: number
  sfxClipCount: number
  sampleRateHz: AudioSampleRate
  compression: AudioCompression
  bgmLoadType: AudioLoadType
  sfxLoadType: AudioLoadType
  bgmForceToMono: boolean
  sfxForceToMono: boolean
  vorbisQuality: number
  activeSpeakers: number
  playerCount: number
  gainDb: number
  nearMeters: number
  farMeters: number
  volumetricRadius: number
  lowpass: boolean
}

function effectiveBefore(input: VrchatAudioBudgetInput): EffectiveSettings {
  const { voice, sources } = input
  return {
    spatialSourceCount: sources.spatialSourceCount,
    avatarAudioSources: sources.avatarAudioSources,
    bgmClipMinutes: sources.bgmClipMinutes,
    sfxClipCount: sources.sfxClipCount,
    sampleRateHz: sources.sampleRateHz,
    compression: sources.compression,
    bgmLoadType: sources.loadType,
    sfxLoadType: sources.loadType,
    bgmForceToMono: sources.forceToMono,
    sfxForceToMono: sources.forceToMono,
    vorbisQuality: sources.vorbisQuality,
    activeSpeakers: voice.activeSpeakers,
    playerCount: voice.playerCount,
    gainDb: voice.gainDb,
    nearMeters: voice.nearMeters,
    farMeters: voice.farMeters,
    volumetricRadius: voice.volumetricRadius,
    lowpass: voice.lowpass,
  }
}

function effectiveAfter(input: VrchatAudioBudgetInput): EffectiveSettings {
  const before = effectiveBefore(input)
  const optimize = input.optimize
  const spatialCap = input.target === 'quest'
    ? VRCHAT_AUDIO_SPATIAL_CAP.quest
    : VRCHAT_AUDIO_SPATIAL_CAP.pc
  return {
    ...before,
    spatialSourceCount: optimize.capSpatialSources
      ? Math.min(before.spatialSourceCount, spatialCap)
      : before.spatialSourceCount,
    compression: optimize.useVorbisQuality70 ? 'Vorbis' : before.compression,
    bgmLoadType: optimize.forceStreamingBgm ? 'Streaming' : before.bgmLoadType,
    sfxForceToMono: optimize.forceMonoSfx ? true : before.sfxForceToMono,
    vorbisQuality: optimize.useVorbisQuality70
      ? Math.min(before.vorbisQuality, 70)
      : before.vorbisQuality,
  }
}

function compressedClipMb(
  seconds: number, sampleRateHz: number, channels: number,
  compression: AudioCompression, vorbisQuality: number,
) {
  if (seconds <= 0) return 0
  let stereoBytes: number
  if (compression === 'PCM') {
    stereoBytes = seconds * sampleRateHz * 2 * 2
  } else if (compression === 'ADPCM') {
    stereoBytes = seconds * sampleRateHz * 0.5 * 2
  } else {
    const bitrateKbps = 48 + vorbisQuality * 1.1
    stereoBytes = seconds * bitrateKbps * 1000 / 8
  }
  return stereoBytes / (1024 * 1024) * (channels === 1 ? 0.5 : 1)
}

function clipRamMb(
  seconds: number, sampleRateHz: number, compression: AudioCompression, loadType: AudioLoadType,
  forceToMono: boolean, vorbisQuality: number,
) {
  if (seconds <= 0) return 0
  if (loadType === 'Streaming') return VRCHAT_AUDIO_STREAMING_BUFFER_MB
  const channels = forceToMono ? 1 : 2
  if (loadType === 'DecompressOnLoad') {
    return seconds * sampleRateHz * 2 * channels / (1024 * 1024)
  }
  return compressedClipMb(seconds, sampleRateHz, channels, compression, vorbisQuality)
}

function statusFor(value: number, threshold: AudioThreshold): AudioStatus {
  return value > threshold.limit ? 'over' : value > threshold.warn ? 'warn' : 'ok'
}

const statusRank: Record<AudioStatus, number> = { ok: 0, warn: 1, over: 2 }

function worstStatus(...statuses: AudioStatus[]): AudioStatus {
  return statuses.reduce<AudioStatus>(
    (worst, current) => (statusRank[current] > statusRank[worst] ? current : worst),
    'ok',
  )
}

export interface VrchatAudioSide {
  bgmRamMb: number
  sfxRamMb: number
  totalRamMb: number
  pcCpuMs: number
  questCpuMs: number
  pcConcurrentVoices: number
  questConcurrentVoices: number
  concurrentVoices: number
  pcStatus: AudioStatus
  questStatus: AudioStatus
  settings: EffectiveSettings
}

export interface VrchatAudioReduction {
  before: number
  after: number
  saved: number
  percent: number
}

export interface VrchatAudioAttenuationPoint {
  distanceM: number
  gainLinear: number
  gainDb: number
}

export interface VrchatAudioBreakdownRow {
  key: string
  label: string
  unit: string
  before: number
  after: number
}

function computeSide(
  settings: EffectiveSettings, questSpatialSourceCount = settings.spatialSourceCount,
): VrchatAudioSide {
  const bgmSeconds = settings.bgmClipMinutes * 60
  const bgmRamMb = clipRamMb(
    bgmSeconds, settings.sampleRateHz, settings.compression, settings.bgmLoadType,
    settings.bgmForceToMono, settings.vorbisQuality,
  )
  const sfxOneMb = clipRamMb(
    VRCHAT_AUDIO_SFX_CLIP_SECONDS, settings.sampleRateHz, settings.compression, settings.sfxLoadType,
    settings.sfxForceToMono, settings.vorbisQuality,
  )
  const sfxRamMb = sfxOneMb * settings.sfxClipCount
  const totalRamMb = round2(bgmRamMb + sfxRamMb)

  const baseCpuMs = settings.activeSpeakers * 0.06 + settings.avatarAudioSources * 0.02
  const pcCpuMs = round2(baseCpuMs + settings.spatialSourceCount * 0.1)
  const questCpuMs = round2(
    round2(baseCpuMs + questSpatialSourceCount * 0.1) * VRCHAT_AUDIO_QUEST_CPU_FACTOR,
  )
  const concurrentVoices = settings.activeSpeakers + settings.spatialSourceCount

  const ramPc = statusFor(totalRamMb, VRCHAT_AUDIO_BUDGETS.pc.ramMb)
  const ramQuest = statusFor(totalRamMb, VRCHAT_AUDIO_BUDGETS.quest.ramMb)
  const cpuPc = statusFor(pcCpuMs, VRCHAT_AUDIO_BUDGETS.pc.cpuMs)
  const cpuQuest = statusFor(questCpuMs, VRCHAT_AUDIO_BUDGETS.quest.cpuMs)

  return {
    bgmRamMb: round2(bgmRamMb),
    sfxRamMb: round2(sfxRamMb),
    totalRamMb,
    pcCpuMs,
    questCpuMs,
    pcConcurrentVoices: concurrentVoices,
    questConcurrentVoices: settings.activeSpeakers + questSpatialSourceCount,
    concurrentVoices,
    pcStatus: worstStatus(ramPc, cpuPc),
    questStatus: worstStatus(ramQuest, cpuQuest),
    settings,
  }
}

function reduction(before: number, after: number): VrchatAudioReduction {
  const saved = round2(before - after)
  const percent = before > 0 ? round2(saved / before * 100) : 0
  return { before: round2(before), after: round2(after), saved, percent }
}

export function buildAttenuationCurve(nearMeters: number, farMeters: number, segments = 20): VrchatAudioAttenuationPoint[] {
  const segmentCount = Number.isFinite(segments) ? Math.max(1, Math.min(200, Math.round(segments))) : 20
  const maxDistance = Math.max(40, Math.ceil(farMeters))
  const distances = new Set([0, nearMeters, farMeters, maxDistance])
  const span = farMeters - nearMeters
  if (span > 0) distances.add(nearMeters + span / 2)
  for (let i = 0; i <= segmentCount; i += 1) {
    distances.add(maxDistance * i / segmentCount)
  }
  return [...distances].sort((a, b) => a - b).map(distanceM => {
    let gainLinear = 0
    if (distanceM <= nearMeters) {
      gainLinear = 1
    } else if (distanceM < farMeters) {
      const inverse = 1 / (1 + (distanceM - nearMeters) / Math.max(1, span * 0.25))
      const fade = Math.max(0, 1 - (distanceM - nearMeters) / span)
      gainLinear = inverse * fade
    }
    const roundedLinear = round4(gainLinear)
    return {
      distanceM,
      gainLinear: roundedLinear,
      gainDb: roundedLinear > 0 ? round2(20 * Math.log10(roundedLinear)) : -120,
    }
  })
}

function audioPlatforms(target: AudioTarget) {
  return (['pc', 'quest'] as const).filter(platform => target === 'both' || target === platform)
}

export function evaluateVrchatAudioBudget(raw: VrchatAudioBudgetInput) {
  const { input, errors } = normalizeWithErrors(raw)
  const beforeSettings = effectiveBefore(input)
  const afterSettings = effectiveAfter(input)
  const questSpatialSourceCount = input.target === 'both' && input.optimize.capSpatialSources
    ? Math.min(afterSettings.spatialSourceCount, VRCHAT_AUDIO_SPATIAL_CAP.quest)
    : afterSettings.spatialSourceCount
  const before = computeSide(beforeSettings)
  const after = computeSide(afterSettings, questSpatialSourceCount)

  const reductions = {
    ramMb: reduction(before.totalRamMb, after.totalRamMb),
    questCpuMs: reduction(before.questCpuMs, after.questCpuMs),
    pcCpuMs: reduction(before.pcCpuMs, after.pcCpuMs),
  }

  const attenuationCurve = buildAttenuationCurve(input.voice.nearMeters, input.voice.farMeters)

  const breakdown: VrchatAudioBreakdownRow[] = [
    {
      key: 'bgm', label: 'BGM RAM', unit: 'MB',
      before: before.bgmRamMb, after: after.bgmRamMb,
    },
    {
      key: 'sfx', label: 'SFX RAM', unit: 'MB',
      before: before.sfxRamMb, after: after.sfxRamMb,
    },
    {
      key: 'totalRam', label: '音声 RAM 合計', unit: 'MB',
      before: before.totalRamMb, after: after.totalRamMb,
    },
    {
      key: 'pcCpu', label: 'PC CPU (ONSP)', unit: 'ms',
      before: before.pcCpuMs, after: after.pcCpuMs,
    },
    {
      key: 'questCpu', label: 'Quest CPU (ONSP)', unit: 'ms',
      before: before.questCpuMs, after: after.questCpuMs,
    },
    ...audioPlatforms(input.target).map(platform => {
      const field = `${platform}ConcurrentVoices` as const
      return {
        key: input.target === 'both' ? `${platform}Voices` : 'voices',
        label: `${VRCHAT_AUDIO_TARGET_LABELS[platform]} 同時ボイス数`, unit: '本',
        before: before[field], after: after[field],
      }
    }),
  ]

  const warnings: string[] = []
  const voice = input.voice
  const sources = input.sources
  if (input.target !== 'pc' && after.questStatus !== 'ok') {
    warnings.push(
      'Quest では ONSP の空間音源処理が PC の約 2.2 倍になります。空間音源を 4 本以下に絞り、同時話者を減らしてください。',
    )
  }
  if (voice.gainDb >= 20) {
    warnings.push('Voice Gain が 20 dB 以上です。VRChat の標準 15 dB を基準に、割れや聞き疲れがないか実機で確認してください。')
  }
  if (voice.farMeters > 30) {
    warnings.push('Far 距離が 30m を超えています。広範囲で音が届くため、同時発話時の聞き取りやすさと音量バランスを確認してください。')
  }
  if (voice.playerCount >= 40 && voice.activeSpeakers >= 10) {
    warnings.push('同時話者が 10 人以上です。ONSP の同時処理数が増えるため、発話者を絞るか低優先度の音源をミュートしてください。')
  }
  if (sources.spatialSourceCount > 8) {
    warnings.push('空間音源が 8 本を超えています。距離減衰とパンニングの CPU 負荷が増えるため、主要な音源のみに限定してください。')
  }
  if (sources.loadType === 'DecompressOnLoad' && (sources.compression !== 'Vorbis' || sources.bgmClipMinutes >= 2)) {
    warnings.push('DecompressOnLoad は 16-bit PCM へ展開して RAM を占有します。長い BGM や多数の SFX では Streaming / CompressedInMemory を検討してください。')
  }
  if (sources.compression === 'PCM') {
    warnings.push('PCM は非圧縮のため RAM 消費が大きく、Quest では現実的ではありません。Vorbis（品質 70 前後）へ切り替えてください。')
  }
  if (sources.sampleRateHz === 48000 && input.target !== 'pc') {
    warnings.push('Quest 向けに 48 kHz は高コストです。22.05 kHz または 44.1 kHz へ下げると RAM とデコード負荷を削減できます。')
  }
  if (reportStatus(input.target, after) === 'over') {
    warnings.push('最適化後の推定値が予算上限を超えています。音源数、BGM 長、圧縮形式を見直してください。')
  }

  const recommendations: string[] = []
  if (after.settings.bgmLoadType !== 'Streaming' && !input.optimize.forceStreamingBgm) {
    recommendations.push(
      'BGM を Streaming にすると固定バッファ 0.5 MB になり、長尺クリップの RAM を大幅に削減できます。',
    )
  }
  if (after.settings.sfxClipCount > 0 && !after.settings.sfxForceToMono) {
    recommendations.push(
      'SFX を Mono 化するとステレオ展開の RAM とデコード負荷が半分になります。',
    )
  }
  if (
    !input.optimize.useVorbisQuality70
    && (after.settings.compression !== 'Vorbis' || after.settings.vorbisQuality > 70)
  ) {
    recommendations.push(
      'Vorbis 品質を 70 前後に設定すると、聞き分けへの影響を抑えつつ圧縮サイズを削減できます。',
    )
  }
  if (!input.optimize.capSpatialSources && after.settings.spatialSourceCount > 6) {
    recommendations.push(
      '空間音源を PC 6 本 / Quest 4 本以下に制限すると、ONSP の CPU 負荷を抑えられます。',
    )
  }
  if (after.settings.bgmLoadType === 'DecompressOnLoad' && after.settings.bgmClipMinutes >= 2) {
    recommendations.push(
      '長尺 BGM の DecompressOnLoad は避け、Streaming または CompressedInMemory に切り替えてください。',
    )
  }
  if (input.target === 'quest' || input.target === 'both') {
    if (questSpatialSourceCount > VRCHAT_AUDIO_SPATIAL_CAP.quest) {
      recommendations.push('Quest ビルドでは空間音源を 4 本以下に制限し、アバター音源も最小限にしてください。')
    }
  }
  if (recommendations.length === 0) {
    const status = reportStatus(input.target, after)
    const summary = status === 'ok' ? '現在の設定は目標内です。'
      : status === 'warn' ? '予算の警告しきい値を超えています。'
        : '予算の上限を超えています。'
    recommendations.push(summary + ' Unity Profiler と VRChat 実機で音声負荷を確認してください。')
  }

  return {
    input,
    errors,
    target: input.target,
    before,
    after,
    reductions,
    breakdown,
    attenuationCurve,
    warnings,
    recommendations,
    status: reportStatus(input.target, after),
    assumption: vrchatAudioAssumption,
  }
}

function reportStatus(target: AudioTarget, after: VrchatAudioSide): AudioStatus {
  if (target === 'pc') return after.pcStatus
  if (target === 'quest') return after.questStatus
  return worstStatus(after.pcStatus, after.questStatus)
}

export type VrchatAudioBudgetReport = ReturnType<typeof evaluateVrchatAudioBudget>

const markdownText = (value: string) => value.replace(/[\r\n\u0085\u2028\u2029]+/g, ' ')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/[\\`*_\[\]|]/g, '\\$&')

const displayNumber = (value: number) => {
  const n = round2(value)
  if (Number.isInteger(n)) return String(n)
  return n.toFixed(2).replace(/\.?0+$/, '')
}

export function formatAudioReduction(saved: number) {
  const delta = round2(-saved)
  return (delta > 0 ? '+' : '') + displayNumber(delta)
}

function boolText(value: boolean) {
  return value ? '有効' : '無効'
}

export function buildVrchatAudioMarkdown(report: VrchatAudioBudgetReport): string {
  const input = report.input
  const name = markdownText(input.worldName.trim()) || safeName(input.worldName)
  const voice = input.voice
  const sources = input.sources
  const optimize = input.optimize
  const before = report.before
  const after = report.after
  const comparisonRows = report.breakdown.map(row => {
    const { saved, percent } = reduction(row.before, row.after)
    return `| ${row.label} | ${displayNumber(row.before)} ${row.unit} | ${displayNumber(row.after)} ${row.unit} | `
      + `${formatAudioReduction(saved)} ${row.unit} | ${formatAudioReduction(percent)}% |`
  }).join('\n')
  const statusRows = [
    `| PC | ${VRCHAT_AUDIO_STATUS_LABELS[before.pcStatus]} | ${VRCHAT_AUDIO_STATUS_LABELS[after.pcStatus]} |`,
    `| Quest | ${VRCHAT_AUDIO_STATUS_LABELS[before.questStatus]} | ${VRCHAT_AUDIO_STATUS_LABELS[after.questStatus]} |`,
  ].join('\n')
  const warningLines = report.warnings.length
    ? report.warnings.map(warning => '- ' + markdownText(warning)).join('\n')
    : '- 警告はありません。'
  const errorBlock = report.errors.length
    ? '\n## 入力補正\n\n' + report.errors.map(error => '- ' + markdownText(error)).join('\n') + '\n'
    : ''
  return `# ${name} の VRChat オーディオ・ボイス設計

${VRCHAT_AUDIO_TARGET_LABELS[input.target]} / ${VRCHAT_AUDIO_STATUS_LABELS[report.status]}

## 設定サマリー

- ボイス: Gain ${displayNumber(voice.gainDb)} dB / Near ${displayNumber(voice.nearMeters)} m / Far ${displayNumber(voice.farMeters)} m / Volumetric Radius ${displayNumber(voice.volumetricRadius)} m / Lowpass ${boolText(voice.lowpass)}
- インスタンス: ${voice.playerCount} 人 / 同時話者 ${voice.activeSpeakers} 人
- 音源: 空間音源 ${sources.spatialSourceCount} 本 / アバター音源 ${sources.avatarAudioSources} 本 / BGM ${displayNumber(sources.bgmClipMinutes)} 分 / SFX ${sources.sfxClipCount} 本
- インポート: ${sources.sampleRateHz} Hz / ${sources.compression}（品質 ${displayNumber(sources.vorbisQuality)}） / ${sources.loadType} / Mono ${boolText(sources.forceToMono)}
- 最適化: BGM Streaming ${boolText(optimize.forceStreamingBgm)} / SFX Mono ${boolText(optimize.forceMonoSfx)} / 空間音源上限 ${boolText(optimize.capSpatialSources)} / Vorbis 品質 70 ${boolText(optimize.useVorbisQuality70)}
- 音声 RAM ${displayNumber(before.totalRamMb)} → ${displayNumber(after.totalRamMb)} MB、PC CPU ${displayNumber(before.pcCpuMs)} → ${displayNumber(after.pcCpuMs)} ms、Quest CPU ${displayNumber(before.questCpuMs)} → ${displayNumber(after.questCpuMs)} ms
${errorBlock}
## Before / After 比較

| 指標 | Before | After | 削減量 | 削減率 |
| --- | ---: | ---: | ---: | ---: |
${comparisonRows}

## 判定

| ターゲット | Before | After |
| --- | --- | --- |
${statusRows}

## 距離減衰

Near ${displayNumber(voice.nearMeters)} m までは 1.0（0 dB）、Near から Far ${displayNumber(voice.farMeters)} m までは逆距離減衰し、Far で無音になります。

## 警告

${warningLines}

## 改善アクション

${report.recommendations.map(tip => '- [ ] ' + markdownText(tip)).join('\n')}

${vrchatAudioAssumption}
`
}

const floatLiteral = (value: number) => {
  const n = Math.fround(Number.isFinite(value) ? value : 0)
  return (Object.is(n, -0) ? 0 : n).toString() + 'f'
}

const intLiteral = (value: number) => String(Math.trunc(Number.isFinite(value) ? value : 0))

export function generateVrchatAudioAuditScript(report: VrchatAudioBudgetReport): GeneratedFile {
  const input = report.input
  const safe = safeName(input.worldName)
  const className = 'VRForgeAudioAudit_' + safe
  const { compression, vorbisQuality } = report.after.settings
  const ramChecks = audioPlatforms(input.target).map(platform =>
    `        if (EstimatedRamMb > ${floatLiteral(VRCHAT_AUDIO_BUDGETS[platform].ramMb.limit)})
            Debug.LogWarning("[VRForge] 推定音声 RAM が ${VRCHAT_AUDIO_TARGET_LABELS[platform]} 予算を超えています。Streaming / Vorbis 品質 70 を確認してください。");`,
  ).join('\n')
  const script = `#if UNITY_EDITOR
using UnityEditor;
using UnityEngine;

public static class ${className}
{
    private const string WorldName = ${quoteCSharp(input.worldName)};
    private const string Target = ${quoteCSharp(VRCHAT_AUDIO_TARGET_LABELS[input.target])};
    private static readonly bool AuditQuest = ${input.target !== 'pc'};
    private static readonly bool AuditPc = ${input.target !== 'quest'};
    private const AudioCompressionFormat RecommendedCompression = AudioCompressionFormat.${compression};
    private const float RecommendedQuality = ${vorbisQuality / 100}f;
    private const float EstimatedRamMb = ${floatLiteral(report.after.totalRamMb)};
    private const float QuestCpuLimitMs = ${floatLiteral(VRCHAT_AUDIO_BUDGETS.quest.cpuMs.limit)};

    [MenuItem("VRForge/Audio/Audit ${className}")]
    public static void Audit()
    {
        var guids = AssetDatabase.FindAssets("t:AudioClip");
        var total = 0;
        var needsChanges = 0;
        foreach (var guid in guids)
        {
            var path = AssetDatabase.GUIDToAssetPath(guid);
            var importer = AssetImporter.GetAtPath(path) as AudioImporter;
            var clip = AssetDatabase.LoadAssetAtPath<AudioClip>(path);
            if (importer == null || clip == null) continue;
            total++;
            var isBgm = clip.length >= 30f;
            var hasStandaloneOverride = AuditPc && importer.ContainsSampleSettingsOverride("Standalone");
            var hasAndroidOverride = AuditQuest && importer.ContainsSampleSettingsOverride("Android");
            AudioImporterSampleSettings settings = importer.defaultSampleSettings;
            var effectivePcSettings = hasStandaloneOverride ? importer.GetOverrideSampleSettings("Standalone") : settings;
            var effectiveSettings = hasAndroidOverride ? importer.GetOverrideSampleSettings("Android") : settings;
            var needsFix = false;
            if (AuditPc) needsFix |= AuditSettings(path, importer, effectivePcSettings, isBgm, false);
            if (AuditQuest) needsFix |= AuditSettings(path, importer, effectiveSettings, isBgm, true);
            if (needsFix) needsChanges++;
        }
        Debug.Log("[VRForge] " + WorldName + " AudioClip監査: " + total +
            " 件 / 要調整 " + needsChanges + " 件 / ターゲット " + Target +
            " / 推定音声RAM " + EstimatedRamMb + " MB / Quest CPU上限 " + QuestCpuLimitMs + " ms");
${ramChecks}
    }

    private static bool AuditSettings(string path, AudioImporter importer,
        AudioImporterSampleSettings settings, bool isBgm, bool isQuest)
    {
        var recommendedCompression = isQuest ? AudioCompressionFormat.Vorbis : RecommendedCompression;
        var loadTypeOk = isBgm
            ? settings.loadType == AudioClipLoadType.Streaming
            : settings.loadType == AudioClipLoadType.CompressedInMemory ||
              settings.loadType == AudioClipLoadType.DecompressOnLoad;
        var qualityTooHigh = settings.compressionFormat == AudioCompressionFormat.Vorbis &&
            settings.quality > RecommendedQuality;
        var needsFix = !loadTypeOk || settings.compressionFormat != recommendedCompression ||
            qualityTooHigh || (!isBgm && !importer.forceToMono);
        var label = (isQuest ? "Quest" : "PC") + (isBgm ? " / BGM" : " / SFX");
        Debug.Log("[VRForge] " + path + " (" + label + ")" +
            " loadType=" + settings.loadType +
            " compression=" + settings.compressionFormat +
            " quality=" + settings.quality +
            " forceToMono=" + importer.forceToMono);
        if (needsFix)
        {
            var recommendedLoadType = isBgm ? "Streaming" : "CompressedInMemory / DecompressOnLoad";
            Debug.LogWarning("[VRForge] " + path + " (" + label + ") は推奨設定ではありません: loadType=" +
                recommendedLoadType + " compression=" + recommendedCompression +
                (recommendedCompression == AudioCompressionFormat.Vorbis ? " quality<=" + RecommendedQuality : "") +
                (isBgm ? "" : " forceToMono=true"), importer);
        }
        return needsFix;
    }
}
#endif
`
  return {
    filename: 'Editor/VRForgeAudioAudit_' + safe + '.cs',
    language: 'csharp',
    content: script,
  }
}

export function generateVrchatPlayerVoiceScript(report: VrchatAudioBudgetReport): GeneratedFile {
  const input = report.input
  const safe = safeName(input.worldName)
  const className = 'VRForgePlayerVoice_' + safe
  const voice = input.voice
  const script = `#if UDONSHARP
using UdonSharp;
using UnityEngine;
using VRC.SDKBase;

public class ${className} : UdonSharpBehaviour
{
    private const string WorldName = ${quoteCSharp(input.worldName)};
    private const float VoiceGain = ${floatLiteral(voice.gainDb)};
    private const float VoiceDistanceNear = ${floatLiteral(voice.nearMeters)};
    private const float VoiceDistanceFar = ${floatLiteral(voice.farMeters)};
    private const float VoiceVolumetricRadius = ${floatLiteral(voice.volumetricRadius)};
    private const bool VoiceLowpass = ${voice.lowpass ? 'true' : 'false'};

    public override void OnPlayerJoined(VRCPlayerApi player)
    {
        ApplyVoiceSettings(player);
    }

    public void ApplyVoiceSettings(VRCPlayerApi player)
    {
        if (player == null) return;
        player.SetVoiceGain(VoiceGain);
        player.SetVoiceDistanceNear(VoiceDistanceNear);
        player.SetVoiceDistanceFar(VoiceDistanceFar);
        player.SetVoiceVolumetricRadius(VoiceVolumetricRadius);
        player.SetVoiceLowpass(VoiceLowpass);
    }

    private void Start()
    {
        var localPlayer = Networking.LocalPlayer;
        if (localPlayer != null) ApplyVoiceSettings(localPlayer);
        Debug.Log("[VRForge] " + WorldName + " ボイス設定を適用しました。");
    }
}
#endif
`
  return {
    filename: className + '.cs',
    language: 'csharp',
    content: script,
  }
}

export function generateVrchatAudioBundle(report: VrchatAudioBudgetReport): GeneratedFile[] {
  const safe = safeName(report.input.worldName)
  return [
    generateVrchatAudioAuditScript(report),
    generateVrchatPlayerVoiceScript(report),
    {
      filename: 'VRForgeAudioReport_' + safe + '.md',
      language: 'markdown',
      content: buildVrchatAudioMarkdown(report),
    },
  ]
}
