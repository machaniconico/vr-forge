import type { GeneratedFile } from './generators'
import { quoteCSharp } from './csharp'
import { safeName } from './safeName'

export const VRCHAT_UDON_PLAYER_LIMIT_BYTES_PER_SEC = 11000
export const VRCHAT_UDON_CONTINUOUS_MAX_BYTES = 200
export const VRCHAT_UDON_MANUAL_MAX_BYTES = 280496
export const UDON_PACKET_HEADER_BYTES = 12
export const UDON_MANUAL_CONVERSION_MAX_HZ = 4
export const UDON_WARN_BYTES_PER_SEC = VRCHAT_UDON_PLAYER_LIMIT_BYTES_PER_SEC * 0.85

export type UdonSyncMode = 'manual' | 'continuous'
export type UdonFieldType = 'bool' | 'byte' | 'int' | 'float' | 'Vector3' | 'Quaternion' | 'string'
export type UdonOwnerScope = 'single-master' | 'per-player'

export interface UdonSyncChannel {
  id: string
  name: string
  syncMode: UdonSyncMode
  fieldType: UdonFieldType
  count: number
  avgStringBytes: number
  updatesPerSec: number
  ownerScope: UdonOwnerScope
  behaviorCount: number
}

export interface UdonSyncOptimizations {
  convertContinuousToManual: boolean
  throttleRateHz: number
  packBooleansToBitmask: boolean
  quantizeFloatsToShort: boolean
}

export interface UdonSyncBudgetInput {
  worldName: string
  playerCount: number
  channels: UdonSyncChannel[]
  optimizations: UdonSyncOptimizations
}

export const UDON_SYNC_MODES: readonly UdonSyncMode[] = ['manual', 'continuous']
export const UDON_FIELD_TYPES: readonly UdonFieldType[] = ['bool', 'byte', 'int', 'float', 'Vector3', 'Quaternion', 'string']
export const UDON_OWNER_SCOPES: readonly UdonOwnerScope[] = ['single-master', 'per-player']
export const UDON_SYNC_MODE_LABELS: Readonly<Record<UdonSyncMode, string>> = {
  manual: 'Manual', continuous: 'Continuous',
}
export const UDON_OWNER_SCOPE_LABELS: Readonly<Record<UdonOwnerScope, string>> = {
  'single-master': 'Master 集中（1 オーナー）', 'per-player': 'プレイヤーごと',
}
export const UDON_SYNC_LIMITS = {
  playerCount: [1, 80],
  count: [0, 10000],
  avgStringBytes: [0, 65535],
  updatesPerSec: [0, 240],
  behaviorCount: [0, 10000],
  throttleRateHz: [0, 240],
} as const
export const UDON_SYNC_STATUS_LABELS = { ok: '予算内', warn: '注意', over: '予算超過' } as const
export type UdonSyncStatus = keyof typeof UDON_SYNC_STATUS_LABELS
export type UdonPayloadStatus = 'ok' | 'over'
export const udonSyncAssumption =
  'VRChat Udon Networking の目安として、1 プレイヤーあたりの送信上限 11,000 B/s、Continuous 1 Behaviour 200 B、Manual 1 Behaviour 280,496 B、パケットヘッダ 12 B で概算します。受信帯域は single-master の合計と、人数 - 1 人分の per-player 同期の合計です。数値は計画用の推定です。'

const NO_OPTIMIZATIONS: UdonSyncOptimizations = {
  convertContinuousToManual: false,
  throttleRateHz: 0,
  packBooleansToBitmask: false,
  quantizeFloatsToShort: false,
}

const channel = (
  id: string, name: string, syncMode: UdonSyncMode, fieldType: UdonFieldType, count: number,
  updatesPerSec: number, ownerScope: UdonOwnerScope, behaviorCount: number, avgStringBytes = 0,
): UdonSyncChannel => ({
  id, name, syncMode, fieldType, count, avgStringBytes, updatesPerSec, ownerScope, behaviorCount,
})

const cafeChat: UdonSyncBudgetInput = {
  worldName: 'CafeChat',
  playerCount: 16,
  channels: [
    channel('lights', '照明スイッチ', 'manual', 'bool', 8, 0.2, 'single-master', 4),
    channel('doors', 'ドア開閉', 'manual', 'bool', 4, 0.5, 'single-master', 2),
    channel('bgm', 'BGM プレイヤー', 'manual', 'int', 3, 1, 'single-master', 1),
    channel('notes', 'ボードのメモ', 'manual', 'string', 1, 0.1, 'single-master', 1, 32),
    channel('seats', '席の状態', 'manual', 'bool', 2, 0.2, 'per-player', 1),
  ],
  optimizations: { ...NO_OPTIMIZATIONS },
}

const partyGame: UdonSyncBudgetInput = {
  worldName: 'PartyGame',
  playerCount: 40,
  channels: [
    channel('player-move', 'プレイヤー移動', 'continuous', 'Vector3', 2, 30, 'per-player', 1),
    channel('player-aim', 'プレイヤー向き', 'continuous', 'Quaternion', 1, 30, 'per-player', 1),
    channel('game-state', 'ゲーム進行', 'continuous', 'int', 6, 20, 'single-master', 4),
    channel('items', 'アイテム群', 'continuous', 'float', 4, 30, 'single-master', 10),
    channel('flags', 'ゲームフラグ', 'continuous', 'bool', 16, 10, 'single-master', 2),
  ],
  optimizations: {
    convertContinuousToManual: true,
    throttleRateHz: 10,
    packBooleansToBitmask: true,
    quantizeFloatsToShort: true,
  },
}

const liveEvent: UdonSyncBudgetInput = {
  worldName: 'LiveEvent',
  playerCount: 80,
  channels: [
    channel('show-flags', '演出フラグ', 'continuous', 'bool', 64, 10, 'single-master', 4),
    channel('stage-camera', 'ステージカメラ位置', 'continuous', 'Vector3', 4, 20, 'single-master', 2),
    channel('camera-rotation', '配信カメラ回転', 'continuous', 'Quaternion', 2, 30, 'single-master', 2),
    channel('audience', '観客参加状態', 'manual', 'bool', 4, 1, 'per-player', 1),
    channel('scoreboard', 'スコアボード文字列', 'manual', 'string', 8, 0.5, 'single-master', 2, 64),
    channel('effects', 'エフェクト強度', 'continuous', 'float', 16, 20, 'single-master', 3),
  ],
  optimizations: {
    convertContinuousToManual: false,
    throttleRateHz: 0,
    packBooleansToBitmask: true,
    quantizeFloatsToShort: true,
  },
}

export const UDON_SYNC_PRESETS: readonly (UdonSyncBudgetInput & { id: string; name: string })[] = [
  { ...cafeChat, id: 'cafe-chat-16', name: 'カフェ・雑談ワールド（16 人・余裕）' },
  { ...partyGame, id: 'game-40', name: '多人数ゲームワールド（40 人・要最適化）' },
  { ...liveEvent, id: 'event-80', name: '大型イベント会場（80 人・配信/演出）' },
]

export function createUdonSyncChannel(id: string, name = '新しいチャンネル'): UdonSyncChannel {
  return {
    id, name, syncMode: 'manual', fieldType: 'bool', count: 1, avgStringBytes: 32,
    updatesPerSec: 1, ownerScope: 'single-master', behaviorCount: 1,
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null

const asText = (value: unknown) => typeof value === 'string' ? value : ''
const finiteOr = (value: unknown, fallback: number) =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback
const round2 = (value: number) => {
  const n = Math.round((Number.isFinite(value) ? value : 0) * 100) / 100
  return Object.is(n, -0) ? 0 : n
}

function normalizeWithErrors(raw: unknown): { input: UdonSyncBudgetInput; errors: string[] } {
  const errors: string[] = []
  if (!isRecord(raw)) {
    errors.push('入力がオブジェクトではないため、既定値で試算しました。')
  }
  const source = isRecord(raw) ? raw : {}
  if (source.worldName !== undefined && typeof source.worldName !== 'string') {
    errors.push('ワールド名を文字列として扱いました。')
  }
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

  const playerCount = readNumber(
    source.playerCount === undefined ? UDON_SYNC_LIMITS.playerCount[0] : source.playerCount,
    UDON_SYNC_LIMITS.playerCount, 'インスタンス人数', true,
  )
  const rawOptimizations = isRecord(source.optimizations) ? source.optimizations : {}
  const boolFlag = (key: keyof UdonSyncOptimizations) => rawOptimizations[key] === true
  const throttleRateHz = readNumber(
    rawOptimizations.throttleRateHz === undefined ? 0 : rawOptimizations.throttleRateHz,
    UDON_SYNC_LIMITS.throttleRateHz, '更新頻度上限', false,
  )

  const rawChannels = source.channels
  if (rawChannels !== undefined && !Array.isArray(rawChannels)) {
    errors.push('同期チャンネル一覧が配列でないため空として扱いました。')
  }
  const channels: UdonSyncChannel[] = []
  if (Array.isArray(rawChannels)) {
    rawChannels.forEach((item, index) => {
      const value = isRecord(item) ? item : {}
      if (!isRecord(item)) errors.push('チャンネル ' + (index + 1) + ' を既定値に補正しました。')
      const rawSyncMode = value.syncMode
      const syncMode: UdonSyncMode = UDON_SYNC_MODES.includes(rawSyncMode as UdonSyncMode)
        ? rawSyncMode as UdonSyncMode : 'manual'
      if (rawSyncMode !== undefined && syncMode !== rawSyncMode) {
        errors.push('チャンネル ' + (index + 1) + ' の同期方式を manual に補正しました。')
      }
      const rawFieldType = value.fieldType
      const fieldType: UdonFieldType = UDON_FIELD_TYPES.includes(rawFieldType as UdonFieldType)
        ? rawFieldType as UdonFieldType : 'bool'
      if (rawFieldType !== undefined && fieldType !== rawFieldType) {
        errors.push('チャンネル ' + (index + 1) + ' の型を bool に補正しました。')
      }
      const rawOwnerScope = value.ownerScope
      const ownerScope: UdonOwnerScope = UDON_OWNER_SCOPES.includes(rawOwnerScope as UdonOwnerScope)
        ? rawOwnerScope as UdonOwnerScope : 'single-master'
      if (rawOwnerScope !== undefined && ownerScope !== rawOwnerScope) {
        errors.push('チャンネル ' + (index + 1) + ' のオーナー範囲を single-master に補正しました。')
      }
      const prefix = 'チャンネル ' + (index + 1) + ' の'
      channels.push({
        id: typeof value.id === 'string' && value.id ? value.id : 'channel-' + (index + 1),
        name: asText(value.name),
        syncMode,
        fieldType,
        count: readNumber(value.count === undefined ? 0 : value.count, UDON_SYNC_LIMITS.count, prefix + 'フィールド数', true),
        avgStringBytes: readNumber(
          value.avgStringBytes === undefined ? 0 : value.avgStringBytes,
          UDON_SYNC_LIMITS.avgStringBytes, prefix + '平均文字列バイト', false,
        ),
        updatesPerSec: readNumber(
          value.updatesPerSec === undefined ? 0 : value.updatesPerSec,
          UDON_SYNC_LIMITS.updatesPerSec, prefix + '更新頻度', false,
        ),
        ownerScope,
        behaviorCount: readNumber(
          value.behaviorCount === undefined ? 0 : value.behaviorCount,
          UDON_SYNC_LIMITS.behaviorCount, prefix + 'Behaviour 数', true,
        ),
      })
    })
  }

  return {
    input: {
      worldName: asText(source.worldName),
      playerCount,
      channels,
      optimizations: {
        convertContinuousToManual: boolFlag('convertContinuousToManual'),
        throttleRateHz,
        packBooleansToBitmask: boolFlag('packBooleansToBitmask'),
        quantizeFloatsToShort: boolFlag('quantizeFloatsToShort'),
      },
    },
    errors,
  }
}

export function normalizeUdonSyncBudgetInput(raw: UdonSyncBudgetInput): UdonSyncBudgetInput {
  return normalizeWithErrors(raw).input
}

function effectiveSync(channelValue: UdonSyncChannel, optimizations: UdonSyncOptimizations) {
  const converted = channelValue.syncMode === 'continuous' && optimizations.convertContinuousToManual
  const syncMode: UdonSyncMode = converted ? 'manual' : channelValue.syncMode
  let updatesPerSec = channelValue.updatesPerSec
  if (converted) updatesPerSec = Math.min(updatesPerSec, UDON_MANUAL_CONVERSION_MAX_HZ)
  if (optimizations.throttleRateHz > 0) updatesPerSec = Math.min(updatesPerSec, optimizations.throttleRateHz)
  return { syncMode, updatesPerSec }
}

export function udonChannelPayloadBytes(
  channelValue: UdonSyncChannel,
  optimizations: UdonSyncOptimizations,
): number {
  const count = Math.max(0, finiteOr(channelValue.count, 0))
  const avgStringBytes = Math.max(0, finiteOr(channelValue.avgStringBytes, 0))
  let fieldBytes = 0
  switch (channelValue.fieldType) {
    case 'bool':
      fieldBytes = optimizations.packBooleansToBitmask ? Math.ceil(count / 8) : count
      break
    case 'byte':
      fieldBytes = count
      break
    case 'int':
      fieldBytes = 4 * count
      break
    case 'float':
      fieldBytes = (optimizations.quantizeFloatsToShort ? 2 : 4) * count
      break
    case 'Vector3':
      fieldBytes = (optimizations.quantizeFloatsToShort ? 6 : 12) * count
      break
    case 'Quaternion':
      fieldBytes = (optimizations.quantizeFloatsToShort ? 8 : 16) * count
      break
    case 'string':
      fieldBytes = (2 + avgStringBytes) * count
      break
  }
  return round2(UDON_PACKET_HEADER_BYTES + fieldBytes)
}

export interface UdonPayloadViolation {
  id: string
  name: string
  syncMode: UdonSyncMode
  fieldType: UdonFieldType
  bytesPerPayload: number
  limit: number
  excess: number
  behaviorCount: number
}

export interface UdonSyncSide {
  peakSenderBytesPerSec: number
  instanceReceiveBytesPerSec: number
  continuousPayloadViolations: UdonPayloadViolation[]
  manualPayloadViolations: UdonPayloadViolation[]
  status: UdonSyncStatus
}

export interface UdonSyncScalingRow {
  playerCount: number
  peakSenderBytesPerSec: number
  instanceReceiveBytesPerSec: number
  status: UdonSyncStatus
}

export interface UdonSyncReduction {
  before: number
  after: number
  amount: number
  percent: number
}

export interface UdonChannelEvaluation {
  id: string
  name: string
  syncMode: UdonSyncMode
  originalSyncMode: UdonSyncMode
  fieldType: UdonFieldType
  ownerScope: UdonOwnerScope
  count: number
  avgStringBytes: number
  behaviorCount: number
  beforeUpdatesPerSec: number
  afterUpdatesPerSec: number
  beforeBytesPerPayload: number
  afterBytesPerPayload: number
  beforePayloadLimit: number
  afterPayloadLimit: number
  beforePayloadStatus: UdonPayloadStatus
  afterPayloadStatus: UdonPayloadStatus
  beforeSendBytesPerSec: number
  afterSendBytesPerSec: number
  excessBytes: number
}

export const udonSyncStatus = UDON_SYNC_STATUS_LABELS

function statusFor(peakSender: number, violations: number): UdonSyncStatus {
  if (peakSender > VRCHAT_UDON_PLAYER_LIMIT_BYTES_PER_SEC || violations > 0) return 'over'
  if (peakSender >= UDON_WARN_BYTES_PER_SEC) return 'warn'
  return 'ok'
}

function violationFor(
  channelValue: UdonSyncChannel, syncMode: UdonSyncMode, bytes: number, limit: number,
): UdonPayloadViolation {
  return {
    id: channelValue.id,
    name: channelValue.name,
    syncMode,
    fieldType: channelValue.fieldType,
    bytesPerPayload: bytes,
    limit,
    excess: round2(bytes - limit),
    behaviorCount: channelValue.behaviorCount,
  }
}

function evaluateSide(
  channels: readonly UdonSyncChannel[], playerCount: number, optimizations: UdonSyncOptimizations,
): UdonSyncSide {
  let singleMasterBytesPerSec = 0
  let perPlayerBytesPerSec = 0
  const continuousPayloadViolations: UdonPayloadViolation[] = []
  const manualPayloadViolations: UdonPayloadViolation[] = []
  for (const channelValue of channels) {
    if (channelValue.behaviorCount === 0) continue
    const effective = effectiveSync(channelValue, optimizations)
    const payload = udonChannelPayloadBytes(channelValue, optimizations)
    const perOwnerBytesPerSec = payload * channelValue.behaviorCount * effective.updatesPerSec
    if (channelValue.ownerScope === 'per-player') perPlayerBytesPerSec += perOwnerBytesPerSec
    else singleMasterBytesPerSec += perOwnerBytesPerSec
    if (effective.syncMode === 'continuous' && payload > VRCHAT_UDON_CONTINUOUS_MAX_BYTES) {
      continuousPayloadViolations.push(
        violationFor(channelValue, effective.syncMode, payload, VRCHAT_UDON_CONTINUOUS_MAX_BYTES),
      )
    } else if (effective.syncMode === 'manual' && payload > VRCHAT_UDON_MANUAL_MAX_BYTES) {
      manualPayloadViolations.push(
        violationFor(channelValue, effective.syncMode, payload, VRCHAT_UDON_MANUAL_MAX_BYTES),
      )
    }
  }
  const peakSenderBytesPerSec = round2(singleMasterBytesPerSec + perPlayerBytesPerSec)
  const instanceReceiveBytesPerSec = round2(
    singleMasterBytesPerSec + Math.max(0, playerCount - 1) * perPlayerBytesPerSec,
  )
  const violations = continuousPayloadViolations.length + manualPayloadViolations.length
  return {
    peakSenderBytesPerSec,
    instanceReceiveBytesPerSec,
    continuousPayloadViolations,
    manualPayloadViolations,
    status: statusFor(peakSenderBytesPerSec, violations),
  }
}

function reduction(before: number, after: number): UdonSyncReduction {
  const amount = round2(before - after)
  const percent = before > 0 ? round2(amount / before * 100) : 0
  return { before, after, amount, percent }
}

function evaluateChannels(
  channels: readonly UdonSyncChannel[], input: UdonSyncBudgetInput,
): UdonChannelEvaluation[] {
  return channels.map(channelValue => {
    const beforeEff = effectiveSync(channelValue, NO_OPTIMIZATIONS)
    const afterEff = effectiveSync(channelValue, input.optimizations)
    const beforePayload = udonChannelPayloadBytes(channelValue, NO_OPTIMIZATIONS)
    const afterPayload = udonChannelPayloadBytes(channelValue, input.optimizations)
    const beforeLimit = beforeEff.syncMode === 'continuous'
      ? VRCHAT_UDON_CONTINUOUS_MAX_BYTES : VRCHAT_UDON_MANUAL_MAX_BYTES
    const afterLimit = afterEff.syncMode === 'continuous'
      ? VRCHAT_UDON_CONTINUOUS_MAX_BYTES : VRCHAT_UDON_MANUAL_MAX_BYTES
    const behaviorCount = Math.max(0, channelValue.behaviorCount)
    const beforeOver = behaviorCount > 0 && beforePayload > beforeLimit
    const afterOver = behaviorCount > 0 && afterPayload > afterLimit
    const beforeUpdates = Math.max(0, beforeEff.updatesPerSec)
    const afterUpdates = Math.max(0, afterEff.updatesPerSec)
    return {
      id: channelValue.id,
      name: channelValue.name,
      syncMode: afterEff.syncMode,
      originalSyncMode: channelValue.syncMode,
      fieldType: channelValue.fieldType,
      ownerScope: channelValue.ownerScope,
      count: channelValue.count,
      avgStringBytes: channelValue.avgStringBytes,
      behaviorCount,
      beforeUpdatesPerSec: beforeUpdates,
      afterUpdatesPerSec: afterUpdates,
      beforeBytesPerPayload: beforePayload,
      afterBytesPerPayload: afterPayload,
      beforePayloadLimit: beforeLimit,
      afterPayloadLimit: afterLimit,
      beforePayloadStatus: beforeOver ? 'over' : 'ok',
      afterPayloadStatus: afterOver ? 'over' : 'ok',
      beforeSendBytesPerSec: round2(beforePayload * behaviorCount * beforeUpdates),
      afterSendBytesPerSec: round2(afterPayload * behaviorCount * afterUpdates),
      excessBytes: afterOver ? round2(afterPayload - afterLimit) : 0,
    }
  })
}

function recommendationsFor(
  input: UdonSyncBudgetInput, after: UdonSyncSide,
): string[] {
  const recommendations: string[] = []
  const options = input.optimizations
  const channels = input.channels
  const trialAfter = (patch: Partial<UdonSyncOptimizations>) =>
    evaluateSide(channels, input.playerCount, { ...options, ...patch })

  if (!options.convertContinuousToManual) {
    const targets = channels.filter(item => item.syncMode === 'continuous')
    if (targets.length > 0) {
      const trial = trialAfter({ convertContinuousToManual: true })
      const currentViolations = after.continuousPayloadViolations.length + after.manualPayloadViolations.length
      const trialViolations = trial.continuousPayloadViolations.length + trial.manualPayloadViolations.length
      if (trial.peakSenderBytesPerSec < after.peakSenderBytesPerSec || trialViolations < currentViolations) {
        recommendations.push(
          'Continuous 同期の ' + targets.length + ' チャンネルを Manual 化し、RequestSerialization() のクールダウンで送信頻度を抑えてください。',
        )
      }
    }
  }
  if (!options.throttleRateHz) {
    const fastest = channels.reduce((max, item) => Math.max(max, effectiveSync(item, options).updatesPerSec), 0)
    if (fastest > 10) {
      const trial = trialAfter({ throttleRateHz: 10 })
      if (trial.peakSenderBytesPerSec < after.peakSenderBytesPerSec) {
        recommendations.push(
          '更新頻度を 10 Hz 以下に制限すると送信帯域を削減できます。現在の最大 ' + round2(fastest) + ' Hz を見直してください。',
        )
      }
    }
  }
  if (!options.packBooleansToBitmask) {
    const boolTargets = channels.filter(item => item.fieldType === 'bool' && item.count > 1)
    if (boolTargets.length > 0) {
      recommendations.push(
        'bool チャンネル ' + boolTargets.length + ' 件をビットマスク化（8 個 = 1 B）し、ペイロードを削減してください。',
      )
    }
  }
  if (!options.quantizeFloatsToShort) {
    const floatTargets = channels.filter(item =>
      (item.fieldType === 'float' || item.fieldType === 'Vector3' || item.fieldType === 'Quaternion')
      && item.count > 0)
    if (floatTargets.length > 0) {
      recommendations.push(
        'float / Vector3 / Quaternion の ' + floatTargets.length + ' チャンネルを short 量子化（2 B）し、ペイロードを半減してください。',
      )
    }
  }
  const violationCount = after.continuousPayloadViolations.length + after.manualPayloadViolations.length
  if (violationCount > 0) {
    recommendations.push(
      'ペイロード上限を超えるチャンネルが ' + violationCount + ' 件あります。フィールド数を分割し、Continuous は 200 B、Manual は 280,496 B 以下に収めてください。',
    )
  }
  if (after.peakSenderBytesPerSec > VRCHAT_UDON_PLAYER_LIMIT_BYTES_PER_SEC) {
    recommendations.push(
      '送信帯域が 11,000 B/s を超えています。高頻度チャンネルの更新間隔を延ばし、per-player チャンネルの Behaviour 数を整理してください。',
    )
  }
  if (recommendations.length === 0) {
    recommendations.push('想定人数でも 11,000 B/s 以内です。実機の VRChat で Udon 同期の負荷を確認してください。')
  }
  return recommendations
}

export function evaluateUdonSyncBudget(raw: UdonSyncBudgetInput) {
  const { input, errors } = normalizeWithErrors(raw)
  const before = evaluateSide(input.channels, input.playerCount, NO_OPTIMIZATIONS)
  const after = evaluateSide(input.channels, input.playerCount, input.optimizations)
  const scalingTable: UdonSyncScalingRow[] = [8, 16, 32, 40, 80].map(playerCount => {
    const side = evaluateSide(input.channels, playerCount, input.optimizations)
    return {
      playerCount,
      peakSenderBytesPerSec: side.peakSenderBytesPerSec,
      instanceReceiveBytesPerSec: side.instanceReceiveBytesPerSec,
      status: side.status,
    }
  })
  const channels = evaluateChannels(input.channels, input)
  const recommendations = recommendationsFor(input, after)
  return {
    input,
    errors,
    limitBytesPerSec: VRCHAT_UDON_PLAYER_LIMIT_BYTES_PER_SEC,
    warnBytesPerSec: UDON_WARN_BYTES_PER_SEC,
    before,
    after,
    status: after.status,
    reductions: {
      peakSender: reduction(before.peakSenderBytesPerSec, after.peakSenderBytesPerSec),
      instanceReceive: reduction(before.instanceReceiveBytesPerSec, after.instanceReceiveBytesPerSec),
    },
    scalingTable,
    channels,
    recommendations,
  }
}

export type UdonSyncBudgetReport = ReturnType<typeof evaluateUdonSyncBudget>

const markdownText = (value: string) => value.replace(/[\r\n\u0085\u2028\u2029]+/g, ' ')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/[\\`*_\[\]|]/g, '\\$&')

const displayNumber = (value: number) => {
  const n = round2(value)
  if (Number.isInteger(n)) return String(n)
  return n.toFixed(2).replace(/\.?0+$/, '')
}

const percentText = (value: number) => displayNumber(value) + '%'

export function buildUdonSyncBudgetMarkdown(report: UdonSyncBudgetReport): string {
  const input = report.input
  const name = markdownText(input.worldName.trim()) || safeName(input.worldName)
  const before = report.before
  const after = report.after
  const comparisonRows = [
    ['最大送信帯域', before.peakSenderBytesPerSec, after.peakSenderBytesPerSec, report.reductions.peakSender, before.status, after.status],
    ['受信帯域', before.instanceReceiveBytesPerSec, after.instanceReceiveBytesPerSec, report.reductions.instanceReceive],
  ].map(([label, beforeValue, afterValue, diff, beforeStatus, afterStatus]) => {
    const item = diff as UdonSyncReduction
    return `| ${label} | ${displayNumber(beforeValue as number)} B/s | ${displayNumber(afterValue as number)} B/s | ` +
      `-${displayNumber(item.amount)} B/s | -${percentText(item.percent)} | ` +
      `${beforeStatus ? udonSyncStatus[beforeStatus as UdonSyncStatus] : '-'} | ` +
      `${afterStatus ? udonSyncStatus[afterStatus as UdonSyncStatus] : '-'} |`
  }).join('\n')
  const violationRows = [
    ['Continuous 上限超過', before.continuousPayloadViolations.length, after.continuousPayloadViolations.length, VRCHAT_UDON_CONTINUOUS_MAX_BYTES],
    ['Manual 上限超過', before.manualPayloadViolations.length, after.manualPayloadViolations.length, VRCHAT_UDON_MANUAL_MAX_BYTES],
  ].map(([label, beforeCount, afterCount, limit]) =>
    `| ${label}（${limit} B） | ${beforeCount} 件 | ${afterCount} 件 | ${Number(beforeCount) > 0 || Number(afterCount) > 0 ? '要確認' : 'なし'} |`)
    .join('\n')
  const scalingRows = report.scalingTable.map(row =>
    `| ${row.playerCount} 人 | ${displayNumber(row.peakSenderBytesPerSec)} B/s | ` +
    `${displayNumber(row.instanceReceiveBytesPerSec)} B/s | ${udonSyncStatus[row.status]} |`).join('\n')
  const channelRows = report.channels.map(item =>
    `| ${markdownText(item.name) || item.id} | ${UDON_SYNC_MODE_LABELS[item.syncMode]} | ${item.fieldType} | ` +
    `${UDON_OWNER_SCOPE_LABELS[item.ownerScope]} | ${item.behaviorCount} | ${displayNumber(item.afterUpdatesPerSec)} Hz | ` +
    `${displayNumber(item.beforeBytesPerPayload)} B → ${displayNumber(item.afterBytesPerPayload)} B | ` +
    `${displayNumber(item.afterPayloadLimit)} B | ${item.afterPayloadStatus === 'over' ? '超過 +' + displayNumber(item.excessBytes) + ' B' : 'OK'} |`)
    .join('\n')
  const optimizationLines = [
    'Continuous → Manual: ' + (input.optimizations.convertContinuousToManual ? '有効' : '無効'),
    '更新頻度上限: ' + (input.optimizations.throttleRateHz > 0 ? displayNumber(input.optimizations.throttleRateHz) + ' Hz' : '制限なし'),
    'bool ビットマスク: ' + (input.optimizations.packBooleansToBitmask ? '有効' : '無効'),
    'float / Vector / Quaternion 量子化: ' + (input.optimizations.quantizeFloatsToShort ? '有効' : '無効'),
  ]
  const errors = report.errors.length
    ? '\n## 入力補正\n\n' + report.errors.map(error => '- ' + markdownText(error)).join('\n') + '\n'
    : ''
  return `# ${name} の Udon 同期帯域予算

${udonSyncStatus[report.status]} / 想定 ${input.playerCount} 人 / 送信上限 ${VRCHAT_UDON_PLAYER_LIMIT_BYTES_PER_SEC} B/s（警告 ${displayNumber(report.warnBytesPerSec)} B/s）

- Continuous 1 Behaviour 上限 ${VRCHAT_UDON_CONTINUOUS_MAX_BYTES} B / Manual 1 Behaviour 上限 ${VRCHAT_UDON_MANUAL_MAX_BYTES} B
- パケットヘッダ目安 ${UDON_PACKET_HEADER_BYTES} B
- ${optimizationLines.join(' / ')}
- 最大送信 ${displayNumber(before.peakSenderBytesPerSec)} → ${displayNumber(after.peakSenderBytesPerSec)} B/s、受信 ${displayNumber(before.instanceReceiveBytesPerSec)} → ${displayNumber(after.instanceReceiveBytesPerSec)} B/s
${errors}
## Before / After 比較

| 指標 | Before | After | 削減量 | 削減率 | Before 判定 | After 判定 |
| --- | ---: | ---: | ---: | ---: | --- | --- |
${comparisonRows}

| ペイロード上限 | Before | After | 判定 |
| --- | ---: | ---: | --- |
${violationRows}

## 人数スケーリング

| インスタンス人数 | 最大送信 | 受信 | 判定 |
| ---: | ---: | ---: | --- |
${scalingRows}

## チャンネル内訳

| チャンネル | 同期方式 | 型 | オーナー範囲 | Behaviour 数 | 更新頻度 | ペイロード | 上限 | 判定 |
| --- | --- | --- | --- | ---: | ---: | ---: | ---: | --- |
${channelRows || '| チャンネルなし | - | - | - | 0 | 0 Hz | 0 B | - | OK |'}

${udonSyncAssumption}

## 改善提案

${report.recommendations.map(tip => '- [ ] ' + markdownText(tip)).join('\n')}
`
}

const floatLiteral = (value: number) => {
  const n = Math.fround(Number.isFinite(value) ? value : 0)
  return (Object.is(n, -0) ? 0 : n).toString() + 'f'
}
const intLiteral = (value: number) => String(Math.trunc(Number.isFinite(value) ? value : 0))

export function generateUdonSyncTemplateScript(report: UdonSyncBudgetReport): GeneratedFile {
  const input = report.input
  const safe = safeName(input.worldName)
  const className = 'VRForge_' + safe + '_UdonSyncTemplate'
  const maxHz = report.channels.reduce((max, item) =>
    item.behaviorCount > 0 ? Math.max(max, item.afterUpdatesPerSec) : max, 0)
  const rateHz = input.optimizations.throttleRateHz || maxHz
  const cooldownSeconds = rateHz > 0 ? 1 / rateHz : 1
  const cooldownLiteral = Number.isFinite(Math.fround(cooldownSeconds)) ? floatLiteral(cooldownSeconds) : 'float.MaxValue'
  const peakSender = report.after.peakSenderBytesPerSec
  const receive = report.after.instanceReceiveBytesPerSec
  const script = `using UdonSharp;
using UnityEngine;
using VRC.SDKBase;

[UdonBehaviourSyncMode(BehaviourSyncMode.Manual)]
public class ${className} : UdonSharpBehaviour
{
    private const string WorldName = ${quoteCSharp(input.worldName)};
    private const int ExpectedPlayers = ${intLiteral(input.playerCount)};
    private const float PlayerLimitBytesPerSec = ${floatLiteral(VRCHAT_UDON_PLAYER_LIMIT_BYTES_PER_SEC)};
    private const float ContinuousMaxBytes = ${floatLiteral(VRCHAT_UDON_CONTINUOUS_MAX_BYTES)};
    private const float ManualMaxBytes = ${floatLiteral(VRCHAT_UDON_MANUAL_MAX_BYTES)};
    private const float EstimatedPeakSenderBytesPerSec = ${floatLiteral(peakSender)};
    private const float EstimatedReceiveBytesPerSec = ${floatLiteral(receive)};
    private const float CooldownSeconds = ${cooldownLiteral};

    [UdonSynced] private int syncedValue;
    [UdonSynced] private float syncedFloat;
    [UdonSynced] private Vector3 syncedPosition;
    [UdonSynced] private bool syncedFlag;

    private float nextRequestTime;
    private bool _dirty;
    private bool _flushScheduled;

    public void RequestSync()
    {
        if (_flushScheduled || Time.time < nextRequestTime) return;
        if (!Networking.IsOwner(gameObject)) return;
        _dirty = true;
        FlushPendingSync();
    }

    public void SetSyncedValue(int value)
    {
        if (!Networking.IsOwner(gameObject)) return;
        syncedValue = value;
        _dirty = true;
        if (_flushScheduled) return;

        float remaining = nextRequestTime - Time.time;
        if (remaining > 0f)
        {
            _flushScheduled = true;
            SendCustomEventDelayedSeconds(nameof(FlushPendingSync), remaining);
            return;
        }
        FlushPendingSync();
    }

    public void FlushPendingSync()
    {
        _flushScheduled = false;
        if (!_dirty) return;
        _dirty = false;
        if (!Networking.IsOwner(gameObject)) return;
        nextRequestTime = Time.time + CooldownSeconds;
        RequestSerialization();
    }

    public override void OnDeserialization()
    {
        // Apply syncedValue, syncedFloat, syncedPosition and syncedFlag here.
    }

    private void Start()
    {
        if (EstimatedPeakSenderBytesPerSec > PlayerLimitBytesPerSec)
            Debug.LogWarning("[VRForge] " + WorldName + " の推定送信帯域が 11,000 B/s を超えています。");
    }
}
`
  return { filename: className + '.cs', language: 'csharp', content: script }
}

export function generateUdonSyncBudgetBundle(report: UdonSyncBudgetReport): GeneratedFile[] {
  const safe = safeName(report.input.worldName)
  return [
    generateUdonSyncTemplateScript(report),
    {
      filename: 'VRForge_' + safe + '_UdonSyncBudget.md',
      language: 'markdown',
      content: buildUdonSyncBudgetMarkdown(report),
    },
    {
      filename: 'VRForge_' + safe + '_UdonSyncBudget.json',
      language: 'json',
      content: JSON.stringify({ input: report.input, report }, null, 2),
    },
  ]
}
