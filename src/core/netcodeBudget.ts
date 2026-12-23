import { clamp } from './spatialMath'

export interface NetcodeInput {
  players: number
  tickHz: number
  trackingPoints: 3 | 6 | 11
  compression: 'raw-float32' | 'quantized-10bit' | 'delta-quantized'
  voiceKbps: 0 | 16 | 32 | 48
  activeSpeakers: number
  rttMs: number
  jitterMs: number
}

export const NETCODE_LIMITS = {
  players: [2, 80], tickHz: [10, 90], activeSpeakers: [0, 8], rttMs: [10, 250], jitterMs: [0, 60],
} as const

export const NETCODE_PRESETS = [
  { id: 'vrchat-40', name: '40人ソーシャルワールド', players: 40, tickHz: 30, trackingPoints: 6,
    compression: 'quantized-10bit', voiceKbps: 32, activeSpeakers: 4, rttMs: 80, jitterMs: 15 },
  { id: 'coop-8', name: '8人協力ゲーム', players: 8, tickHz: 60, trackingPoints: 3,
    compression: 'quantized-10bit', voiceKbps: 32, activeSpeakers: 2, rttMs: 40, jitterMs: 5 },
  { id: 'meeting-20', name: '20人遠隔会議', players: 20, tickHz: 20, trackingPoints: 3,
    compression: 'delta-quantized', voiceKbps: 48, activeSpeakers: 2, rttMs: 60, jitterMs: 10 },
  { id: 'duel-2', name: '2人低遅延対戦', players: 2, tickHz: 90, trackingPoints: 11,
    compression: 'raw-float32', voiceKbps: 0, activeSpeakers: 0, rttMs: 20, jitterMs: 2 },
] as const satisfies readonly (NetcodeInput & { id: string; name: string })[]

export const MTU_PAYLOAD_BYTES = 1200
const headerBytes = 28 + 12
const pointBytes = { 'raw-float32': 28, 'quantized-10bit': 10, 'delta-quantized': 6 }

export function normalizeNetcodeInput(input: NetcodeInput): NetcodeInput {
  function bounded(key: keyof typeof NETCODE_LIMITS) {
    const [min, max] = NETCODE_LIMITS[key]
    const value = input[key]
    return Number.isFinite(value) ? clamp(value, min, max) : min
  }
  const players = Math.round(bounded('players'))
  return {
    players, tickHz: bounded('tickHz'),
    trackingPoints: [3, 6, 11].includes(input.trackingPoints) ? input.trackingPoints : 3,
    compression: Object.hasOwn(pointBytes, input.compression) ? input.compression : 'raw-float32',
    voiceKbps: [0, 16, 32, 48].includes(input.voiceKbps) ? input.voiceKbps : 0,
    activeSpeakers: Math.min(players - 1, Math.round(bounded('activeSpeakers'))),
    rttMs: bounded('rttMs'), jitterMs: bounded('jitterMs'),
  }
}

function bandwidth(input: NetcodeInput) {
  const { players, tickHz, trackingPoints, compression, voiceKbps, activeSpeakers } = input
  const transformBytes = trackingPoints * pointBytes[compression]
  const upPacketBytes = transformBytes + headerBytes
  const downPayloadBytes = (players - 1) * transformBytes
  const packetsPerTick = Math.ceil(downPayloadBytes / MTU_PAYLOAD_BYTES)
  const clientUpKbps = upPacketBytes * tickHz * 8 / 1000 + voiceKbps
  const clientDownKbps = (downPayloadBytes + packetsPerTick * headerBytes) * tickHz * 8 / 1000 + activeSpeakers * voiceKbps
  const serverDownMbps = players * clientDownKbps / 1000
  return { transformBytes, upPacketBytes, downPayloadBytes, packetsPerTick, mtuExceeded: packetsPerTick > 1,
    clientUpKbps, clientDownKbps, serverDownMbps }
}

export function evaluateNetcodeBudget(input: NetcodeInput) {
  const settings = normalizeNetcodeInput(input)
  const { tickHz, jitterMs, rttMs, compression, activeSpeakers, voiceKbps } = settings
  const rates = bandwidth(settings)
  const interpBufferMs = Math.ceil(1000 / tickHz + jitterMs * 2)
  const motionLatencyMs = Math.round(rttMs / 2 + interpBufferMs)
  // 設計時の目安。分割だけでは過負荷としない。
  const highTraffic = rates.clientDownKbps >= 1000 || rates.serverDownMbps >= 50
  const overload = rates.clientDownKbps >= 3000 || rates.serverDownMbps >= 150 || motionLatencyMs >= 180
  const caution = rates.mtuExceeded || highTraffic || motionLatencyMs >= 100
  const status: 'optimal' | 'caution' | 'overload' = overload ? 'overload' : caution ? 'caution' : 'optimal'
  const advice: string[] = []
  if (rates.mtuExceeded || highTraffic) {
    if (compression !== 'delta-quantized') advice.push('差分量子化に切り替えて、同期データを 1 点あたり平均 6 B に削減します。')
    advice.push('関心領域（AOI）を絞り、遠くのプレイヤーの更新を間引きます。')
    if (tickHz > 30 && motionLatencyMs < 100) advice.push('更新頻度を 30 Hz に下げ、帯域と遅延を比較してください。')
  }
  if (voiceKbps && activeSpeakers > 2) advice.push('近くの話者を優先し、同時に受信する音声を 2 人までに制限します。')
  if (motionLatencyMs >= 100) {
    if (tickHz < 30) advice.push('更新頻度を 30 Hz に上げると、補間待ちを短縮できます。')
    advice.push('参加者に近いサーバーを選び、RTT とジッターを再計測してください。')
  }
  if (!advice.length) advice.push('想定する最大人数でも帯域と遅延を確認してください。')
  return { ...rates, interpBufferMs, motionLatencyMs, status, advice }
}

export function sampleNetcodeScaling(input: NetcodeInput) {
  const [min, max] = NETCODE_LIMITS.players
  return Array.from({ length: max - min + 1 }, (_, i) => {
    const players = min + i
    const { clientDownKbps, serverDownMbps } = bandwidth(normalizeNetcodeInput({ ...input, players }))
    return { players, clientDownKbps, serverDownMbps }
  })
}
