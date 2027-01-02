import { createElement, useEffect, useState } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import {
  AUTO_CAPTURE_DURATIONS_SEC, SAMPLE_DEVICE_PERF_SAMPLES, analyzeDevicePerfTiming,
  buildDevicePerfCiMetricsJson, buildDevicePerfMarkdown,
} from '../devicePerf'
import { app } from '@/components/ui/common'
import { DevicePerfPanel } from '@/features/devices/DevicePerfPanel'
import type { DevicePerfSample } from '@/lib/tauriBridge'

vi.mock('react', async (importOriginal) => {
  const react = await importOriginal<typeof import('react')>()
  return { ...react, useEffect: vi.fn(react.useEffect), useState: vi.fn(react.useState) }
})

const missing: DevicePerfSample = {
  timestampMs: 0, fps: null, frameMs: null, memoryUsedMb: null, memoryTotalMb: null,
  batteryPercent: null, temperatureC: null,
}

const sample = (partial: Partial<DevicePerfSample>): DevicePerfSample => ({ ...missing, ...partial })

describe('analyzeDevicePerfTiming', () => {
  it('returns null metrics and no findings for empty samples', () => {
    expect(analyzeDevicePerfTiming([], 90)).toEqual({
      p50FrameMs: null,
      p95FrameMs: null,
      p99FrameMs: null,
      jitterMs: null,
      maxConsecutiveOverBudget: 0,
      thermalDeltaC: null,
      peakThermalRiseC: null,
      findings: [],
    })
  })

  it('detects burst, pacing jitter, and thermal rise in the built-in sample data', () => {
    const timing = analyzeDevicePerfTiming(SAMPLE_DEVICE_PERF_SAMPLES, 90)
    expect(timing.maxConsecutiveOverBudget).toBeGreaterThanOrEqual(3)
    expect(timing.p50FrameMs).toBeCloseTo(11.07, 1)
    expect(timing.p95FrameMs).toBeCloseTo(14.21, 2)
    expect(timing.p99FrameMs).toBeGreaterThan(timing.p50FrameMs!)
    expect(timing.jitterMs).toBeCloseTo(timing.p99FrameMs! - timing.p50FrameMs!, 6)
    expect(timing.thermalDeltaC).toBe(2.8)
    expect(timing.peakThermalRiseC).toBe(6.1)
    expect(timing.findings).toContain('計測開始比で温度が最大 +6.1 ℃ 上昇しました（現在 +2.8 ℃）。長時間運用時のサーマルスロットリングに注意してください。')
    expect(timing.findings.some(finding => finding.includes('予算超過バースト'))).toBe(true)
    expect(timing.findings.some(finding => finding.includes('フレームジッター'))).toBe(true)
    expect(timing.findings.every(finding => /[ぁ-んァ-ヶ一-龠]/.test(finding))).toBe(true)
  })

  it('reports a stable diagnosis when frames stay within budget without jitter or thermal rise', () => {
    const samples = Array.from({ length: 12 }, (_, i) =>
      sample({ timestampMs: i * 1000, frameMs: 11, temperatureC: 30 }))
    const timing = analyzeDevicePerfTiming(samples, 90)
    expect(timing.maxConsecutiveOverBudget).toBe(0)
    expect(timing.jitterMs).toBe(0)
    expect(timing.thermalDeltaC).toBe(0)
    expect(timing.peakThermalRiseC).toBe(0)
    expect(timing.findings).toEqual(['フレームタイミングと温度は目標 90 Hz に対して安定しています。'])
  })

  it('reports a budget-miss warning for short over-budget runs below the burst threshold', () => {
    const samples = [sample({ frameMs: 12 }), sample({ frameMs: 12 })]
    const timing = analyzeDevicePerfTiming(samples, 90)
    expect(timing.maxConsecutiveOverBudget).toBe(2)
    expect(timing.findings.some(finding => finding.includes('安定'))).toBe(false)
    expect(timing.findings).toContain('目標 90 Hz の予算超過を 2 / 2 件検出しました。フレーム負荷を確認してください。')
  })

  it('notes missing temperature data instead of claiming thermal stability', () => {
    const samples = Array.from({ length: 12 }, (_, i) =>
      sample({ timestampMs: i * 1000, frameMs: 11, temperatureC: null }))
    const timing = analyzeDevicePerfTiming(samples, 90)
    expect(timing.thermalDeltaC).toBeNull()
    expect(timing.peakThermalRiseC).toBeNull()
    expect(timing.findings).toEqual(['フレームタイミングは目標 90 Hz に対して安定しています（温度データ未取得）。'])
  })

  it('reports a single temperature reading as insufficient to assess change', () => {
    const samples = [36, null].map(temperatureC => sample({ frameMs: 11, temperatureC }))
    const timing = analyzeDevicePerfTiming(samples, 90)
    expect(timing.thermalDeltaC).toBeNull()
    expect(timing.peakThermalRiseC).toBeNull()
    expect(timing.findings).toEqual(['フレームタイミングは目標 90 Hz に対して安定しています（温度変化は計測点 1 件のため未判定）。'])
  })

  it('warns about a mid-session temperature spike even after cooling to baseline', () => {
    const samples = [30.3, 33.3, 30.3].map(temperatureC => sample({ frameMs: 11, temperatureC }))
    const timing = analyzeDevicePerfTiming(samples, 90)
    expect(timing.thermalDeltaC).toBe(0)
    expect(timing.peakThermalRiseC).toBe(3)
    expect(timing.findings).toEqual([
      '計測開始比で温度が最大 +3.0 ℃ 上昇しました（現在 +0.0 ℃）。長時間運用時のサーマルスロットリングに注意してください。',
    ])
  })

  it('reports a single rise when the rounded peak and current delta match', () => {
    const samples = [30.3, 33.33, 33.3].map(temperatureC => sample({ frameMs: 11, temperatureC }))
    const timing = analyzeDevicePerfTiming(samples, 90)
    expect(timing.thermalDeltaC).toBe(3)
    expect(timing.peakThermalRiseC).toBe(3)
    expect(timing.findings).toEqual([
      '計測開始比で温度が +3.0 ℃ 上昇しました。長時間運用時のサーマルスロットリングに注意してください。',
    ])
  })

  it('normalizes a rounded negative zero and keeps a 2.9 °C peak below the warning threshold', () => {
    const samples = [30.3, 33.2, 30.27].map(temperatureC => sample({ frameMs: 11, temperatureC }))
    const timing = analyzeDevicePerfTiming(samples, 90)
    expect(timing.thermalDeltaC).toBe(0)
    expect(timing.peakThermalRiseC).toBe(2.9)
    expect(timing.findings).toEqual(['フレームタイミングと温度は目標 90 Hz に対して安定しています。'])
  })

  it('ignores invalid, non-finite, and negative intervals and temperatures safely', () => {
    const samples = [
      sample({ frameMs: NaN }),
      sample({ frameMs: -5 }),
      sample({ frameMs: 0 }),
      sample({ fps: NaN }),
      sample({ fps: Infinity }),
      sample({ fps: 0 }),
      sample({ frameMs: 10, temperatureC: NaN }),
      sample({ frameMs: 12, temperatureC: 31 }),
      sample({ frameMs: 14, temperatureC: 32 }),
    ]
    const timing = analyzeDevicePerfTiming(samples, 90)
    expect(timing.p50FrameMs).toBe(12)
    expect(timing.p95FrameMs).toBe(14)
    expect(timing.p99FrameMs).toBe(14)
    expect(timing.jitterMs).toBe(2)
    expect(timing.maxConsecutiveOverBudget).toBe(2)
    expect(timing.thermalDeltaC).toBe(1)
  })

  it('exposes the supported auto-capture durations', () => {
    expect(AUTO_CAPTURE_DURATIONS_SEC).toEqual([0, 15, 30, 60])
  })
})

describe('buildDevicePerfCiMetricsJson', () => {
  it('emits finite CI metrics for populated samples', () => {
    const parsed = JSON.parse(buildDevicePerfCiMetricsJson(SAMPLE_DEVICE_PERF_SAMPLES, 90))
    expect(parsed).toMatchObject({ targetHz: 90, sampleCount: 30 })
    for (const key of ['gpuMs', 'vramMb', 'fps', 'p50FrameMs', 'p95FrameMs', 'p99FrameMs', 'jitterMs'])
      expect(Number.isFinite(parsed[key])).toBe(true)
    expect(Number.isInteger(parsed.vramMb)).toBe(true)
    expect(parsed.maxConsecutiveOverBudget).toBeGreaterThanOrEqual(3)
    expect(parsed.p99FrameMs).toBeGreaterThanOrEqual(parsed.p95FrameMs)
  })

  it('ignores non-finite fps when deriving gpuMs', () => {
    const samples = [
      sample({ timestampMs: 0, fps: Infinity, frameMs: null }),
      sample({ timestampMs: 1000, fps: 50, frameMs: 20 }),
    ]
    const parsed = JSON.parse(buildDevicePerfCiMetricsJson(samples, 90))
    expect(parsed.gpuMs).toBe(20)
  })

  it('emits finite zeroed metrics for empty samples', () => {
    const parsed = JSON.parse(buildDevicePerfCiMetricsJson([], 120))
    expect(parsed).toEqual({
      gpuMs: 0, vramMb: 0, fps: 0, p50FrameMs: 0, p95FrameMs: 0, p99FrameMs: 0,
      jitterMs: 0, maxConsecutiveOverBudget: 0, targetHz: 120, sampleCount: 0,
    })
    for (const value of Object.values(parsed)) expect(Number.isFinite(value)).toBe(true)
  })
})

describe('buildDevicePerfMarkdown timing lines', () => {
  it('keeps the existing summary and appends P99, burst, and diagnosis lines', () => {
    const timing = analyzeDevicePerfTiming(SAMPLE_DEVICE_PERF_SAMPLES, 90)
    const markdown = buildDevicePerfMarkdown(SAMPLE_DEVICE_PERF_SAMPLES, 90, { deviceName: 'Quest 3' })
    expect(markdown).toContain('# 実機ライブ性能サマリー')
    expect(markdown).toContain('- 平均 / P95 フレーム時間:')
    expect(markdown).toContain('- サンプル数: 30 件')
    expect(markdown).toContain('- P50 / P99 / ジッター:')
    expect(markdown).toContain(`- 最大連続超過バースト: ${timing.maxConsecutiveOverBudget} 件`)
    expect(markdown).toContain(`- 診断所見: ${timing.findings[0]}`)
  })

  it('renders no-data fallback for timing findings', () => {
    const markdown = buildDevicePerfMarkdown([], 90)
    expect(markdown).toContain('- 診断所見: データなし')
  })
})

describe('DevicePerfPanel timing UI', () => {
  it('renders the auto-stop control and CI metrics export button', () => {
    const html = renderToStaticMarkup(createElement(DevicePerfPanel, { serial: 'abc' }))
    expect(html).toContain('自動停止')
    for (const label of ['手動', '15秒', '30秒', '60秒']) expect(html).toContain(label)
    expect(html).toContain('CI 用 metrics.json 保存')
    expect(html).toContain('目標 Hz')
  })

  it('shows the current and peak rises together in the timing strip', () => {
    vi.mocked(useState).mockReturnValueOnce([[...SAMPLE_DEVICE_PERF_SAMPLES], vi.fn()])
    const html = renderToStaticMarkup(createElement(DevicePerfPanel, { serial: 'abc' }))
    expect(html).toContain('温度変化 (開始比)')
    expect(html).toContain('+2.8 ℃（最大 +6.1 ℃）')
    expect(html).toContain('メモリ / 合計 (MB)')
  })

  it('updates the countdown and stops on delayed interval ticks using wall-clock time', () => {
    const setRunning = vi.fn()
    const setRemainingSec = vi.fn()
    const clock = vi.spyOn(Date, 'now').mockReturnValue(1000)
    const pushToast = vi.spyOn(app(), 'pushToast').mockImplementation(() => {})
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    const state = vi.mocked(useState)
    const effect = vi.mocked(useEffect)
    state.mockReturnValueOnce([[], vi.fn()])
      .mockReturnValueOnce([true, setRunning])
      .mockReturnValueOnce([false, vi.fn()])
      .mockReturnValueOnce(['', vi.fn()])
      .mockReturnValueOnce([90, vi.fn()])
      .mockReturnValueOnce([false, vi.fn()])
      .mockReturnValueOnce([15, vi.fn()])
      .mockReturnValueOnce([0, setRemainingSec])
    effect.mockClear().mockImplementationOnce(() => {}).mockImplementationOnce(() => {})

    try {
      DevicePerfPanel({ serial: 'abc' })
      const cleanup = effect.mock.calls[1][0]()
      try {
        expect(setRemainingSec).toHaveBeenLastCalledWith(15)
        clock.mockReturnValue(6400)
        vi.advanceTimersByTime(1000)
        expect(setRemainingSec).toHaveBeenLastCalledWith(10)
        expect(setRunning).not.toHaveBeenCalled()

        clock.mockReturnValue(17_000)
        vi.advanceTimersByTime(1000)
        expect(setRunning).toHaveBeenCalledExactlyOnceWith(false)
        expect(pushToast).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
          message: '指定時間のフレーム収集が完了しました',
        }))
        expect(vi.getTimerCount()).toBe(0)
      } finally {
        cleanup?.()
      }
    } finally {
      state.mockReset()
      effect.mockReset()
      vi.useRealTimers()
      clock.mockRestore()
      pushToast.mockRestore()
    }
  })
})
