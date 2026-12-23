import { expect, it } from 'vitest'
import {
  evaluateNetcodeBudget, NETCODE_PRESETS, normalizeNetcodeInput, sampleNetcodeScaling, type NetcodeInput,
} from '../netcodeBudget'

const [social, coop, meeting, duel] = NETCODE_PRESETS

it.each([
  [social, 'vrchat-40', 40, 56, 708.8, 64, 104, 'caution'],
  [coop, 'coop-8', 8, 65.6, 184, 27, 47, 'optimal'],
  [meeting, 'meeting-20', 20, 57.28, 157.12, 70, 100, 'caution'],
  [duel, 'duel-2', 2, 250.56, 250.56, 16, 26, 'optimal'],
] as const)('estimates %s', (input, id, players, up, down, interpBufferMs, motionLatencyMs, status) => {
  expect(input).toMatchObject({ id, players })
  const result = evaluateNetcodeBudget(input)
  expect(result).toMatchObject({ interpBufferMs, motionLatencyMs, status })
  expect(result.clientUpKbps).toBeCloseTo(up)
  expect(result.clientDownKbps).toBeCloseTo(down)
  expect(result.serverDownMbps).toBeCloseTo(players * down / 1000)
  expect(result.advice.length).toBeGreaterThan(0)
})

it('reduces both directions with each compression step', () => {
  const modes = ['raw-float32', 'quantized-10bit', 'delta-quantized'] as const
  const results = modes.map(compression => evaluateNetcodeBudget({ ...social, compression }))
  expect(results.map(r => r.transformBytes)).toEqual([168, 60, 36])
  for (const key of ['clientUpKbps', 'clientDownKbps', 'serverDownMbps'] as const) {
    expect(results[0][key]).toBeGreaterThan(results[1][key])
    expect(results[1][key]).toBeGreaterThan(results[2][key])
  }
})

it('fits exactly 1200 payload bytes and charges a header for each split', () => {
  const run = (players: number) => evaluateNetcodeBudget({ ...social, players, voiceKbps: 0 })
  expect(run(21)).toMatchObject({ downPayloadBytes: 1200, mtuExceeded: false, packetsPerTick: 1, clientDownKbps: 297.6 })
  expect(run(22)).toMatchObject({ downPayloadBytes: 1260, mtuExceeded: true, packetsPerTick: 2, clientDownKbps: 321.6 })
  expect(run(42)).toMatchObject({ packetsPerTick: 3, clientDownKbps: 619.2 })
})

it('caps remote speakers at the peer count without changing local voice', () => {
  const input = { ...coop, players: 2, activeSpeakers: 8 }
  expect(evaluateNetcodeBudget(input)).toMatchObject({ clientUpKbps: 65.6, clientDownKbps: 65.6 })
  expect(evaluateNetcodeBudget({ ...input, activeSpeakers: 0 }).clientDownKbps).toBeCloseTo(33.6)
})

it('bounds invalid inputs and flags overload at high load', () => {
  const invalid = { players: 0, tickHz: NaN, trackingPoints: -1, voiceKbps: NaN, compression: 'invalid',
    activeSpeakers: -2, rttMs: -1, jitterMs: Infinity } as unknown as NetcodeInput
  expect(normalizeNetcodeInput(invalid)).toEqual({ players: 2, tickHz: 10, trackingPoints: 3, voiceKbps: 0,
    compression: 'raw-float32', activeSpeakers: 0, rttMs: 10, jitterMs: 0 })
  expect(evaluateNetcodeBudget(invalid)).toMatchObject({ motionLatencyMs: 105, clientDownKbps: 9.92 })
  const high = { ...duel, players: 99, tickHz: 100, activeSpeakers: 15, rttMs: 500, jitterMs: 70 }
  expect(normalizeNetcodeInput(high)).toMatchObject({ players: 80, tickHz: 90, activeSpeakers: 8, rttMs: 250, jitterMs: 60 })
  expect(evaluateNetcodeBudget(high)).toMatchObject({ status: 'overload', motionLatencyMs: 257 })
})

it('samples every room size with the corresponding voice and packet limits', () => {
  const samples = sampleNetcodeScaling(social)
  expect(samples).toHaveLength(79)
  samples.forEach((sample, i) => {
    const players = i + 2
    const { clientDownKbps, serverDownMbps } = evaluateNetcodeBudget({ ...social, players })
    expect(sample).toEqual({ players, clientDownKbps, serverDownMbps })
  })
})
