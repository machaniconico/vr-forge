import type { DevicePerfSample, QuestTuningRequest, ScrcpyPreset } from '@/lib/tauriBridge'
import type { Benchmark } from './portfolioBuilder'

export const TARGET_REFRESH_RATES = [72, 80, 90, 120] as const
export type TargetRefreshRate = (typeof TARGET_REFRESH_RATES)[number]

export const AUTO_CAPTURE_DURATIONS_SEC = [0, 15, 30, 60] as const
export type AutoCaptureDurationSec = (typeof AUTO_CAPTURE_DURATIONS_SEC)[number]

export interface DevicePerfTimingDiagnosis {
  p50FrameMs: number | null
  p95FrameMs: number | null
  p99FrameMs: number | null
  jitterMs: number | null
  maxConsecutiveOverBudget: number
  thermalDeltaC: number | null
  peakThermalRiseC: number | null
  findings: string[]
}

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
  return s.fps != null && Number.isFinite(s.fps) && s.fps > 0 ? 1000 / s.fps : null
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

export function analyzeDevicePerfTiming(samples: readonly DevicePerfSample[], targetHz: TargetRefreshRate): DevicePerfTimingDiagnosis {
  const budgetMs = 1000 / targetHz
  const intervals = samples.map(interval).filter((ms): ms is number => ms != null && Number.isFinite(ms) && ms > 0)
  const sorted = [...intervals].sort((a, b) => a - b)
  const percentile = (p: number) => sorted.length
    ? sorted[Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)]
    : null
  const p50FrameMs = percentile(0.5)
  const p95FrameMs = percentile(0.95)
  const p99FrameMs = percentile(0.99)
  const jitterMs = p99FrameMs != null && p50FrameMs != null ? p99FrameMs - p50FrameMs : null
  let maxConsecutiveOverBudget = 0
  let run = 0
  for (const sample of samples) {
    const ms = interval(sample)
    if (ms != null && Number.isFinite(ms) && ms > 0 && ms > budgetMs) {
      run++
      maxConsecutiveOverBudget = Math.max(maxConsecutiveOverBudget, run)
    } else {
      run = 0
    }
  }
  const temperatures = samples.map(s => s.temperatureC)
    .filter((t): t is number => t != null && Number.isFinite(t))
  let thermalDeltaC: number | null = null
  let peakThermalRiseC: number | null = null
  let thermalRiseFinding: string | null = null
  if (temperatures.length >= 2) {
    const baseline = temperatures[0]
    const delta = temperatures[temperatures.length - 1] - baseline
    const roundedDelta = Number(delta.toFixed(1))
    thermalDeltaC = Object.is(roundedDelta, -0) ? 0 : roundedDelta
    const peakRise = temperatures.reduce((max, t) => Math.max(max, t), baseline) - baseline
    const roundedPeakRise = Number(peakRise.toFixed(1))
    peakThermalRiseC = Object.is(roundedPeakRise, -0) ? 0 : roundedPeakRise
    if (peakThermalRiseC >= 3.0) {
      const peak = `+${peakThermalRiseC.toFixed(1)} ℃`
      const signedDelta = `${thermalDeltaC >= 0 ? '+' : ''}${thermalDeltaC.toFixed(1)} ℃`
      const rise = peakThermalRiseC > thermalDeltaC
        ? `最大 ${peak} 上昇しました（現在 ${signedDelta}）`
        : ` ${peak} 上昇しました`
      thermalRiseFinding = `計測開始比で温度が${rise}。長時間運用時のサーマルスロットリングに注意してください。`
    }
  }
  const overBudgetCount = intervals.filter(ms => ms > budgetMs).length
  const findings: string[] = []
  if (maxConsecutiveOverBudget >= 3) {
    findings.push(`連続 ${maxConsecutiveOverBudget} 件の予算超過バーストを検出。GPU/サーマル負荷や描画スパイクを確認してください。`)
  } else if (overBudgetCount > 0) {
    findings.push(`目標 ${targetHz} Hz の予算超過を ${overBudgetCount} / ${intervals.length} 件検出しました。フレーム負荷を確認してください。`)
  }
  if (jitterMs != null && jitterMs >= 2.5) {
    findings.push(`フレームジッター（P99 - P50）が ${jitterMs.toFixed(2)} ms と大きめです。GC スパイクやシェーダーコンパイルを確認してください。`)
  }
  if (thermalRiseFinding != null) findings.push(thermalRiseFinding)
  if (intervals.length > 0 && findings.length === 0) {
    if (temperatures.length >= 2) {
      findings.push(`フレームタイミングと温度は目標 ${targetHz} Hz に対して安定しています。`)
    } else {
      const temperatureNote = temperatures.length === 0 ? '温度データ未取得' : '温度変化は計測点 1 件のため未判定'
      findings.push(`フレームタイミングは目標 ${targetHz} Hz に対して安定しています（${temperatureNote}）。`)
    }
  }
  return { p50FrameMs, p95FrameMs, p99FrameMs, jitterMs, maxConsecutiveOverBudget, thermalDeltaC, peakThermalRiseC, findings }
}

const budgetStatusLabels = { none: 'データなし', ok: '予算内', warn: '要注意', critical: '超過' } as const

function formatMetric(n: number | null, digits: number, unit = '') {
  return n == null || !Number.isFinite(n) ? '不明' : n.toFixed(digits) + unit
}

function roundFinite(n: number | null, digits: number) {
  if (n == null || !Number.isFinite(n)) return 0
  const rounded = Number(n.toFixed(digits))
  return Object.is(rounded, -0) ? 0 : rounded
}

export function buildDevicePerfCiMetricsJson(samples: readonly DevicePerfSample[], targetHz: TargetRefreshRate): string {
  const summary = summarizeDevicePerf(samples)
  const timing = analyzeDevicePerfTiming(samples, targetHz)
  const payload = {
    gpuMs: roundFinite(summary.averageFrameMs, 2),
    vramMb: Math.round(roundFinite(summary.maxMemoryUsedMb, 0)),
    fps: roundFinite(summary.averageFps, 1),
    p50FrameMs: roundFinite(timing.p50FrameMs, 2),
    p95FrameMs: roundFinite(timing.p95FrameMs, 2),
    p99FrameMs: roundFinite(timing.p99FrameMs, 2),
    jitterMs: roundFinite(timing.jitterMs, 2),
    maxConsecutiveOverBudget: timing.maxConsecutiveOverBudget,
    targetHz,
    sampleCount: samples.length,
  }
  return JSON.stringify(payload, null, 2)
}

export function buildDevicePerfMarkdown(samples: readonly DevicePerfSample[], targetHz: TargetRefreshRate,
  options?: { deviceName?: string; simulated?: boolean }): string {
  const summary = summarizeDevicePerf(samples)
  const budget = analyzeDevicePerfBudget(samples, targetHz)
  const timing = analyzeDevicePerfTiming(samples, targetHz)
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
    `- P50 / P99 / ジッター: ${formatMetric(timing.p50FrameMs, 2, ' ms')} / ${formatMetric(timing.p99FrameMs, 2, ' ms')} / ${formatMetric(timing.jitterMs, 2, ' ms')}`,
    `- 最大連続超過バースト: ${timing.maxConsecutiveOverBudget} 件`,
    `- 診断所見: ${timing.findings[0] ?? 'データなし'}`,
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
