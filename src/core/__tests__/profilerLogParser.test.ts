import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import {
  buildProfilerComparisonMarkdown, compareProfilerLogs, computeConsecutiveMisses, diagnoseProfilerComparison,
  parseProfilerLog, profilerSamples, summarizeFrameTimes, type ProfilerLog,
} from '../profilerLogParser'
import { frameTimePairs } from '../portfolioEvidence'
import ProfilerLogCompare from '../../features/calculators/ProfilerLogCompare'

const frameLog = (samplesMs: number[], filename = 'log.csv'): ProfilerLog =>
  ({ filename, metric: 'frame', samplesMs, skippedRows: 0 })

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

describe('profiler diagnostics', () => {
  it('computes the longest consecutive miss streak over valid samples only', () => {
    expect(computeConsecutiveMisses([11, 12, 9, 10.5, 13, NaN, Infinity, 14, 15], 10)).toBe(4)
    expect(computeConsecutiveMisses([10, 10, 10], 10)).toBe(0)
    expect(computeConsecutiveMisses([11, 0, -1, 12], 10)).toBe(2)
    expect(computeConsecutiveMisses([], 10)).toBe(0)
  })

  it('classifies stable-pass and keeps jitter and streak diagnostics', () => {
    const before = frameLog(Array(100).fill(8), 'before.csv')
    const after = frameLog(Array(100).fill(8), 'after.csv')
    const diagnosis = diagnoseProfilerComparison(before, after, 90)
    expect(diagnosis.verdict).toBe('stable-pass')
    expect(diagnosis.headline).toContain('安定')
    expect(diagnosis.beforeJitterMs).toBe(0)
    expect(diagnosis.afterJitterMs).toBe(0)
    expect(diagnosis.beforeMaxStreak).toBe(0)
    expect(diagnosis.afterMaxStreak).toBe(0)
    expect(diagnosis.recommendations.length).toBeGreaterThanOrEqual(1)
    expect(diagnosis.recommendations.length).toBeLessThanOrEqual(3)
  })

  it('flags pass-with-spikes when consecutive misses remain inside the P95 budget', () => {
    const samples = [...Array(4).fill(11.5), ...Array(96).fill(8)]
    const diagnosis = diagnoseProfilerComparison(frameLog(samples), frameLog(samples), 90)
    expect(diagnosis.verdict).toBe('pass-with-spikes')
    expect(diagnosis.afterPass).toBe(true)
    expect(diagnosis.afterJitterMs).toBeCloseTo(3.5)
    expect(diagnosis.afterMaxStreak).toBe(4)
    expect(diagnosis.recommendations.join(' ')).toMatch(/ウォームアップ|GC/)
  })

  it('flags over-budget and recommends steady-load reductions', () => {
    const before = frameLog(Array(100).fill(20))
    const after = frameLog(Array(100).fill(20))
    const diagnosis = diagnoseProfilerComparison(before, after, 90)
    expect(diagnosis.verdict).toBe('over-budget')
    expect(diagnosis.afterPass).toBe(false)
    expect(diagnosis.recommendations.join(' ')).toMatch(/解像度|FFR|ドローコール/)
  })

  it('prioritizes regression when P95 worsens', () => {
    const before = frameLog(Array(100).fill(8), 'before.csv')
    const after = frameLog(Array(100).fill(10), 'after.csv')
    const diagnosis = diagnoseProfilerComparison(before, after, 90)
    expect(diagnosis.verdict).toBe('regression')
    expect(diagnosis.afterPass).toBe(true)
    expect(diagnosis.recommendations[0]).toMatch(/切り戻し/)
  })

  it('handles 72, 80, 90 and 120 Hz budgets', () => {
    const sample = Array(100).fill(12)
    const at72 = diagnoseProfilerComparison(frameLog(sample), frameLog(sample), 72)
    const at80 = diagnoseProfilerComparison(frameLog(sample), frameLog(sample), 80)
    const at90 = diagnoseProfilerComparison(frameLog(sample), frameLog(sample), 90)
    const at120 = diagnoseProfilerComparison(frameLog(sample), frameLog(sample), 120)
    expect(at72.budgetMs).toBeCloseTo(1000 / 72)
    expect(at80.budgetMs).toBeCloseTo(1000 / 80)
    expect(at90.budgetMs).toBeCloseTo(1000 / 90)
    expect(at120.budgetMs).toBeCloseTo(1000 / 120)
    expect(at72.verdict).toBe('stable-pass')
    expect(at80.verdict).toBe('stable-pass')
    expect(at90.verdict).toBe('over-budget')
    expect(at120.verdict).toBe('over-budget')
  })

  it('builds a Japanese Markdown report with table rows and no em-dashes', () => {
    const before = frameLog([...Array(4).fill(11.5), ...Array(96).fill(8)], 'before \u2014 old.csv')
    const after = frameLog([...Array(4).fill(11.5), ...Array(96).fill(8)], 'after.csv')
    const markdown = buildProfilerComparisonMarkdown(before, after, 90)
    expect(markdown).toContain('# プロファイラ比較レポート')
    expect(markdown).toContain('before \\- old\\.csv')
    expect(markdown).toContain('after\\.csv')
    expect(markdown).toContain('90 Hz')
    for (const row of ['平均 ms', 'P50 ms', 'P95 ms', 'P99 ms', '最大 ms', '予算超過率', 'スパイク数', '最大連続超過']) {
      expect(markdown).toContain('| ' + row + ' |')
    }
    expect(markdown).toContain('## ジッター')
    expect(markdown).toContain('## 推奨事項')
    expect(markdown).not.toMatch(/[\u2014\u2015]/)
  })

  it('escapes filenames so they cannot open a code fence before the comparison table', () => {
    const filename = 'x\n\n```csv.csv'
    const markdown = buildProfilerComparisonMarkdown(frameLog([12], filename), frameLog([8], filename), 90)
    const escaped = 'x  \\`\\`\\`csv\\.csv'
    expect(markdown).toContain('- Before: ' + escaped)
    expect(markdown).toContain('- After: ' + escaped)
    expect(markdown).not.toContain('```')
    expect(markdown).toContain('| 指標 | Before | After | 変化 |')
  })

  it('reports Markdown changes as After minus Before at 90 Hz', () => {
    const markdown = buildProfilerComparisonMarkdown(frameLog([12]), frameLog([8]), 90)
    expect(markdown).toContain('| P95 ms | 12.00 ms | 8.00 ms | -4.00 ms |')
    expect(markdown).toContain('| 予算超過率 | 100.00% | 0.00% | -100.00 pt |')
    expect(markdown).toContain('| スパイク数 | 0 | 0 | 0 件 |')
    expect(markdown).toContain('| 最大連続超過 | 1 | 0 | -1 件 |')
  })
})

describe('ProfilerLogCompare rendering', () => {
  it('renders 72, 80, 90 and 120 Hz options and the artifact selector', () => {
    const html = renderToStaticMarkup(createElement(ProfilerLogCompare))
    for (const hz of [72, 80, 90, 120]) {
      expect(html).toMatch(new RegExp('<option value="' + hz + '"[^>]*>' + hz + ' Hz</option>'))
    }
    expect(html).toContain('aria-label="添付先の作品"')
    expect(html).toContain('ベンチマークのみ保存')
  })
})
