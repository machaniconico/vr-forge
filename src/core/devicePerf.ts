import type { DevicePerfSample, QuestTuningRequest, ScrcpyPreset } from '@/lib/tauriBridge'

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
