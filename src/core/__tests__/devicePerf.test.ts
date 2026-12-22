import { expect, it } from 'vitest'
import { buildDevicePerfCsv, summarizeDevicePerf } from '../devicePerf'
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
