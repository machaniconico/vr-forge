import { describe, expect, it } from 'vitest'
import { compareProfilerLogs, parseProfilerLog, profilerSamples, summarizeFrameTimes } from '../profilerLogParser'
import { frameTimePairs } from '../portfolioEvidence'

describe('profiler log parser', () => {
  it('prefers the OVR frame time column and skips malformed measurements', () => {
    const input = '\uFEFFframe,fps,app_gpu_time_ms,frame_time_ms\r\n1,90,7,10\r\n2,90,7,NaN\r\n3,90,7,Infinity\r\n4,90,7,"11"\r\n5,90,7\r\n6,90,7,"bad\r\n'
    expect(parseProfilerLog(input, 'ovr.csv')).toEqual({
      filename: 'ovr.csv', metric: 'frame', samplesMs: [10, 11], skippedRows: 4,
    })
  })

  it('normalizes RenderDoc and Unity headings in seconds and microseconds', () => {
    expect(parseProfilerLog('EID,Event,GPU Duration (s)\n1,"Draw, indexed",0.008').samplesMs).toEqual([8])
    expect(parseProfilerLog('Unity Profiler export\nFrame\tFrame Time (µs)\tEvent\n2\t8500\t').samplesMs).toEqual([8.5])
    expect(parseProfilerLog('Frame,Time (ms)\n1,7.25').samplesMs).toEqual([7.25])
    expect(parseProfilerLog('Frame,App FPS\n1,100').samplesMs).toEqual([10])
    expect(parseProfilerLog('8\n9.5\nNaN').samplesMs).toEqual([8, 9.5])
  })

  it('handles JSON numbers and records, including leading malformed rows', () => {
    expect(parseProfilerLog('[8, 9, null,"10"]', 'log.json')).toMatchObject({ samplesMs: [8, 9, 10], skippedRows: 1 })
    expect(parseProfilerLog('[null, {"frameTimeUs": 9000}, {"frameTimeUs": 10000}, {}]').samplesMs).toEqual([9, 10])
  })

  it('rejects empty, broken and oversized input', () => {
    for (const input of ['', 'frame_time_ms\nNaN\n0\nInfinity', '{not json', 'label,value\na,2', '1\n'.repeat(200001)]) {
      expect(() => parseProfilerLog(input)).toThrow()
    }
    expect(() => parseProfilerLog('0\n'.repeat(200_000) + '1')).toThrow('200,000')
  })

  it('computes interpolated percentiles, exact-budget passes and strict spikes', () => {
    const stats = summarizeFrameTimes([18, 8, 10, 12.5, 9, Infinity], 100)
    expect(stats).toMatchObject({ count: 5, meanMs: 11.5, p50Ms: 10, maxMs: 18, budgetMs: 10, missRatePct: 40, spikeCount: 1 })
    expect(stats.p95Ms).toBeCloseTo(16.9)
    expect(stats.p99Ms).toBeCloseTo(17.78)
    expect(() => summarizeFrameTimes([10], 0)).toThrow()
    expect(() => summarizeFrameTimes([], 90)).toThrow()
  })

  it('reports sample improvements and flags mismatched metrics', () => {
    const before = parseProfilerLog(profilerSamples.before)
    const after = parseProfilerLog(profilerSamples.after)
    const result = compareProfilerLogs(before, after, 90)
    expect(result).toMatchObject({ beforePass: false, afterPass: true, comparable: true })
    expect(result.reductions.p95Ms.ms).toBeGreaterThan(4)
    expect(result.missRateReductionPctPoints).toBeGreaterThan(90)
    expect(compareProfilerLogs(before, parseProfilerLog('gpu_time_ms\n8'), 90).comparable).toBe(false)
    const label = 'フレーム間隔 P95 ms'
    expect(frameTimePairs({ [label]: result.before.p95Ms }, { [label]: result.after.p95Ms })).toHaveLength(1)
  })
})
