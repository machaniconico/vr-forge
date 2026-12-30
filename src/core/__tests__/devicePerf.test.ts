import { expect, it } from 'vitest'
import {
  SAMPLE_DEVICE_PERF_SAMPLES, TARGET_REFRESH_RATES, analyzeDevicePerfBudget, buildDevicePerfBenchmark,
  buildDevicePerfCsv, buildDevicePerfMarkdown, summarizeDevicePerf,
} from '../devicePerf'
import { parseProfilerLog } from '../profilerLogParser'

const missing = { timestampMs: 1, fps: null, frameMs: null, memoryUsedMb: null, memoryTotalMb: null,
  batteryPercent: null, temperatureC: null }
const samples = [missing, { ...missing, timestampMs: 2, fps: 80, frameMs: 12, temperatureC: 33, memoryUsedMb: 0 },
  { ...missing, timestampMs: 3, fps: 50, temperatureC: 29, batteryPercent: 0, memoryUsedMb: 123 }]

it('ignores missing measurements without losing zero', () => {
  expect(summarizeDevicePerf(samples)).toEqual({ averageFps: 65, minFps: 50, maxFps: 80,
    averageFrameMs: 16, maxTemperatureC: 33, maxMemoryUsedMb: 123 })
  expect(summarizeDevicePerf(samples.slice(0, 2)).maxMemoryUsedMb).toBe(0)
  expect(Object.values(summarizeDevicePerf([])).every(n => n === null)).toBe(true)
})

it('round trips frame times and FPS-only rows through Profiler', () => {
  const csv = buildDevicePerfCsv(samples)
  expect(csv).toContain('3,20,50,123,,0,29')
  expect(parseProfilerLog(csv, 'device.csv')).toMatchObject({ metric: 'frame', samplesMs: [12, 20], skippedRows: 1 })
})

const at = (frameMs: number | null, fps: number | null = null) => ({ ...missing, frameMs, fps })

it('analyzes frame budget for empty, ok, warn, and critical inputs', () => {
  expect(TARGET_REFRESH_RATES).toEqual([72, 80, 90, 120])
  expect(analyzeDevicePerfBudget([], 90)).toEqual({
    targetHz: 90, budgetMs: 1000 / 90, validSamples: 0, overBudgetCount: 0,
    overBudgetRate: null, p95FrameMs: null, status: 'none',
  })
  const ok = analyzeDevicePerfBudget(Array.from({ length: 20 }, () => at(11)), 90)
  expect(ok).toMatchObject({ validSamples: 20, overBudgetCount: 0, overBudgetRate: 0, p95FrameMs: 11, status: 'ok' })
  const warn = analyzeDevicePerfBudget([
    ...Array.from({ length: 18 }, () => at(10)), at(14), at(15),
  ], 90)
  expect(warn).toMatchObject({ overBudgetCount: 2, overBudgetRate: 10, status: 'warn' })
  const critical = analyzeDevicePerfBudget([
    ...Array.from({ length: 15 }, () => at(10)), ...Array.from({ length: 5 }, () => at(16)),
  ], 90)
  expect(critical).toMatchObject({ overBudgetCount: 5, overBudgetRate: 25, status: 'critical' })
})

it('uses nearest-rank P95, FPS-only fallback, and ignores zero or non-finite values', () => {
  const ascending = Array.from({ length: 20 }, (_, i) => at(i + 1))
  expect(analyzeDevicePerfBudget(ascending, 90).p95FrameMs).toBe(19)
  expect(analyzeDevicePerfBudget([at(10), at(12), at(14)], 90).p95FrameMs).toBe(14)

  const fpsOnly = analyzeDevicePerfBudget([at(null, 100), at(null, 100), at(null, 40)], 90)
  expect(fpsOnly.validSamples).toBe(3)
  expect(fpsOnly.p95FrameMs).toBe(25)
  expect(fpsOnly.status).toBe('critical')

  const zeros = analyzeDevicePerfBudget([at(0, 0), at(0), at(-3, 0), at(NaN, Infinity), at(0, 50), at(-5, 40)], 90)
  expect(zeros.validSamples).toBe(2)
  expect(zeros.p95FrameMs).toBe(25)
})

it('ships 30 realistic sample rows that round-trip through Profiler CSV parsing', () => {
  expect(SAMPLE_DEVICE_PERF_SAMPLES).toHaveLength(30)
  for (const s of SAMPLE_DEVICE_PERF_SAMPLES) {
    for (const n of [s.fps, s.frameMs, s.memoryUsedMb, s.memoryTotalMb, s.batteryPercent, s.temperatureC])
      expect(Number.isFinite(n)).toBe(true)
  }
  const parsed = parseProfilerLog(buildDevicePerfCsv(SAMPLE_DEVICE_PERF_SAMPLES), 'quest3-sample.csv')
  expect(parsed.metric).toBe('frame')
  expect(parsed.skippedRows).toBe(0)
  expect(parsed.samplesMs).toHaveLength(30)
  expect(parsed.samplesMs[13]).toBeCloseTo(15.38)
  expect(analyzeDevicePerfBudget(SAMPLE_DEVICE_PERF_SAMPLES, 90).status).toBe('warn')
})

it('builds a concise Japanese Markdown summary with simulated notice and unknown fallbacks', () => {
  const md = buildDevicePerfMarkdown(SAMPLE_DEVICE_PERF_SAMPLES.slice(0, 10), 90,
    { deviceName: 'Quest 3', simulated: true })
  expect(md).toContain('Quest 3')
  expect(md).toContain('模擬データ')
  expect(md).toContain('90 Hz')
  expect(md).toContain('11.11 ms')
  expect(md).toContain('P95 フレーム時間')
  expect(md).toContain('予算超過率')
  expect(md).toContain('最高温度')
  expect(md).toContain('最大メモリ使用量')
  expect(md).toContain('サンプル数: 10 件')
  expect(buildDevicePerfMarkdown([missing], 120)).toContain('不明')
})

it('builds a Portfolio benchmark keeping only finite metrics', () => {
  const partial = [at(10), { ...missing, frameMs: 12, temperatureC: 0 }]
  const bench = buildDevicePerfBenchmark(partial, { targetHz: 120, headsetId: 'quest-3', simulated: true })
  expect(bench).toMatchObject({
    category: '実機ライブ性能', source: 'simulation', headsetId: 'quest-3',
    beforeMetrics: { '目標フレーム予算 (ms)': 8.33 },
  })
  expect(bench.id).toBeTruthy()
  expect(Number.isNaN(Date.parse(bench.createdAt))).toBe(false)
  expect(Object.values(bench.afterMetrics).every(Number.isFinite)).toBe(true)
  expect(bench.afterMetrics['平均FPS']).toBeUndefined()
  expect(bench.afterMetrics['最高温度(℃)']).toBe(0)
  expect(bench.afterMetrics['最大メモリ(MB)']).toBeUndefined()
  expect(bench.notes).toContain('模擬データ')
  expect(buildDevicePerfBenchmark([], { targetHz: 90, headsetId: 'quest-3' }).source).toBe('native')
  expect(Object.keys(buildDevicePerfBenchmark([], { targetHz: 90, headsetId: 'quest-3' }).afterMetrics)).toEqual([])
})
