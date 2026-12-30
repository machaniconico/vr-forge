import type { DevicePerfSample, QuestTuningRequest, ScrcpyPreset } from '@/lib/tauriBridge'
import type { Benchmark } from './portfolioBuilder'

export const TARGET_REFRESH_RATES = [72, 80, 90, 120] as const
export type TargetRefreshRate = (typeof TARGET_REFRESH_RATES)[number]

export const questPresets = [
  { label: '標準 90 Hz', request: { refreshRate: 90, foveationLevel: 2, cpuLevel: 2, gpuLevel: 2, textureWidth: 1536, textureHeight: 1536 } },
  { label: '高精細 72 Hz', request: { refreshRate: 72, foveationLevel: 1, cpuLevel: 3, gpuLevel: 4, textureWidth: 2048, textureHeight: 2048 } },
  { label: '快適 120 Hz', request: { refreshRate: 120, foveationLevel: 3, cpuLevel: 3, gpuLevel: 4, textureWidth: 1344, textureHeight: 1344 } },
  { label: 'デバッグ軽量', request: { refreshRate: 72, foveationLevel: 4, cpuLevel: 1, gpuLevel: 1, textureWidth: 1024, textureHeight: 1024 } },
] satisfies { label: string; request: Required<QuestTuningRequest> }[]

export const scrcpyPresets = [
  { label: '全画面', mode: 'full' },
  { label: 'Quest 左目', mode: 'quest-left-eye' },
  { label: 'Quest 右目', mode: 'quest-right-eye' },
] satisfies { label: string; mode: ScrcpyPreset['mode'] }[]

function stats(values: (number | null)[]) {
  let min = Infinity, max = -Infinity, sum = 0, count = 0
  for (const n of values) {
    if (n == null || !Number.isFinite(n)) continue
    min = Math.min(min, n)
    max = Math.max(max, n)
    sum += n
    count++
  }
  return count ? { min, max, mean: sum / count } : { min: null, max: null, mean: null }
}

function interval(s: DevicePerfSample) {
  if (s.frameMs != null && s.frameMs > 0 && Number.isFinite(s.frameMs)) return s.frameMs
  return s.fps != null && s.fps > 0 ? 1000 / s.fps : null
}

export function summarizeDevicePerf(samples: readonly DevicePerfSample[]) {
  const fps = stats(samples.map(s => s.fps))
  return { averageFps: fps.mean, minFps: fps.min, maxFps: fps.max,
    averageFrameMs: stats(samples.map(interval)).mean,
    maxTemperatureC: stats(samples.map(s => s.temperatureC)).max,
    maxMemoryUsedMb: stats(samples.map(s => s.memoryUsedMb)).max }
}

export function buildDevicePerfCsv(samples: readonly DevicePerfSample[]) {
  return ['timestamp_ms,frame_time_ms,fps,memory_used_mb,memory_total_mb,battery_percent,temperature_c',
    ...samples.map(s => [s.timestampMs, interval(s), s.fps, s.memoryUsedMb, s.memoryTotalMb, s.batteryPercent,
      s.temperatureC].map(n => Number.isFinite(n) ? n : '').join(','))].join('\n')
}

// Quest 3 @ 90 Hz: 安定ベースライン → 短い GPU/発熱スパイク → 回復の 30 件
const sampleFrameMs = [
  11.08, 11.05, 11.10, 11.06, 11.09, 11.04, 11.07, 11.11, 11.05, 11.08,
  11.06, 11.09, 13.62, 15.38, 14.21, 12.34, 11.42, 11.18, 11.09, 11.06,
  11.08, 11.04, 11.07, 11.05, 11.09, 11.06, 11.08, 11.05, 11.07, 11.06,
]
export const SAMPLE_DEVICE_PERF_SAMPLES: readonly DevicePerfSample[] = sampleFrameMs.map((frameMs, i) => ({
  timestampMs: 1_700_000_000_000 + i * 1000,
  fps: Number((1000 / frameMs).toFixed(1)),
  frameMs,
  memoryUsedMb: 3240 + i * 6 + (i >= 12 && i < 16 ? 80 : 0),
  memoryTotalMb: 8192,
  batteryPercent: 100 - Math.floor(i / 10),
  temperatureC: Number((i < 12 ? 31.2 + i * 0.12 : i < 18 ? 32.5 + (i - 12) * 0.85 : 37.6 - (i - 17) * 0.3).toFixed(1)),
}))

export function analyzeDevicePerfBudget(samples: readonly DevicePerfSample[], targetHz: TargetRefreshRate): {
  targetHz: TargetRefreshRate
  budgetMs: number
  validSamples: number
  overBudgetCount: number
  overBudgetRate: number | null
  p95FrameMs: number | null
  status: 'none' | 'ok' | 'warn' | 'critical'
} {
  const budgetMs = 1000 / targetHz
  const intervals = samples.map(interval).filter((ms): ms is number => ms != null && Number.isFinite(ms) && ms > 0)
  const validSamples = intervals.length
  const overBudgetCount = intervals.filter(ms => ms > budgetMs).length
  const overBudgetRate = validSamples ? overBudgetCount / validSamples * 100 : null
  const sorted = [...intervals].sort((a, b) => a - b)
  const p95FrameMs = validSamples ? sorted[Math.min(sorted.length - 1, Math.ceil(0.95 * sorted.length) - 1)] : null
  const status = validSamples === 0 || overBudgetRate == null || p95FrameMs == null ? 'none'
    : overBudgetRate <= 5 && p95FrameMs <= budgetMs ? 'ok'
      : overBudgetRate <= 20 ? 'warn' : 'critical'
  return { targetHz, budgetMs, validSamples, overBudgetCount, overBudgetRate, p95FrameMs, status }
}

const budgetStatusLabels = { none: 'データなし', ok: '予算内', warn: '要注意', critical: '超過' } as const

function formatMetric(n: number | null, digits: number, unit = '') {
  return n == null || !Number.isFinite(n) ? '不明' : n.toFixed(digits) + unit
}

export function buildDevicePerfMarkdown(samples: readonly DevicePerfSample[], targetHz: TargetRefreshRate,
  options?: { deviceName?: string; simulated?: boolean }): string {
  const summary = summarizeDevicePerf(samples)
  const budget = analyzeDevicePerfBudget(samples, targetHz)
  return [
    '# 実機ライブ性能サマリー',
    '',
    ...(options?.deviceName ? [`- 端末: ${options.deviceName}`] : []),
    `- データ種別: ${options?.simulated ? 'サンプル計測（模擬データ）' : '実機計測'}`,
    `- 目標リフレッシュレート: ${targetHz} Hz（フレーム予算 ${budget.budgetMs.toFixed(2)} ms）`,
    `- 予算判定: ${budgetStatusLabels[budget.status]}`,
    `- 平均 / 最小 / 最大 FPS: ${formatMetric(summary.averageFps, 1)} / ${formatMetric(summary.minFps, 1)} / ${formatMetric(summary.maxFps, 1)}`,
    `- 平均 / P95 フレーム時間: ${formatMetric(summary.averageFrameMs, 2, ' ms')} / ${formatMetric(budget.p95FrameMs, 2, ' ms')}`,
    `- 予算超過率: ${formatMetric(budget.overBudgetRate, 1, '%')}（${budget.overBudgetCount} / ${budget.validSamples} 件）`,
    `- 最高温度: ${formatMetric(summary.maxTemperatureC, 1, ' ℃')}`,
    `- 最大メモリ使用量: ${formatMetric(summary.maxMemoryUsedMb, 0, ' MB')}`,
    `- サンプル数: ${samples.length} 件`,
  ].join('\n')
}

export function buildDevicePerfBenchmark(samples: readonly DevicePerfSample[],
  options: { targetHz: TargetRefreshRate; headsetId: string; deviceName?: string; simulated?: boolean }): Benchmark {
  const summary = summarizeDevicePerf(samples)
  const budget = analyzeDevicePerfBudget(samples, options.targetHz)
  const afterMetrics: Record<string, number> = {}
  const addMetric = (label: string, n: number | null, digits: number) => {
    if (n != null && Number.isFinite(n)) afterMetrics[label] = Number(n.toFixed(digits))
  }
  addMetric('平均FPS', summary.averageFps, 2)
  addMetric('P95フレーム時間(ms)', budget.p95FrameMs, 2)
  addMetric('予算超過率(%)', budget.overBudgetRate, 1)
  addMetric('最高温度(℃)', summary.maxTemperatureC, 1)
  addMetric('最大メモリ(MB)', summary.maxMemoryUsedMb, 0)
  return {
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
    title: [options.deviceName, '実機ライブ性能 ' + options.targetHz + ' Hz' + (options.simulated ? '（サンプル）' : '')].filter(Boolean).join(' '),
    category: '実機ライブ性能',
    source: options.simulated ? 'simulation' : 'native',
    headsetId: options.headsetId,
    inputs: {
      targetHz: options.targetHz, sampleCount: samples.length, simulated: options.simulated ?? false,
      ...(options.deviceName ? { deviceName: options.deviceName } : {}),
    },
    beforeMetrics: { '目標フレーム予算 (ms)': Number(budget.budgetMs.toFixed(2)) },
    afterMetrics,
    notes: `予算判定: ${budgetStatusLabels[budget.status]}（目標 ${options.targetHz} Hz、予算超過率 ${formatMetric(budget.overBudgetRate, 1, '%')}、P95 ${formatMetric(budget.p95FrameMs, 2, ' ms')}、${budget.validSamples} 件有効）。` +
      (options.simulated ? 'サンプル計測による模擬データです。実機の性能値ではありません。' : ''),
  }
}
