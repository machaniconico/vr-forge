import { describe, expect, it } from 'vitest'
import { HEADSETS, getHeadset } from '../headsets'
import { calculateFrameBudget, calculateMPixPerSecond, calculatePpd, calculateRenderResolution,
  estimateMotionToPhoton, estimateRenderCost, REFRESH_RATES } from '../optics'

describe('optics and headset presets', () => {
  it('includes all legacy profiles and keeps custom input separate', () => {
    expect(HEADSETS.map((item) => item.id)).toEqual(expect.arrayContaining(['quest-3', 'quest-3s', 'valve-index', 'bigscreen-beyond', 'pico-4-ultra', 'vision-pro', 'ps-vr2-pc', 'custom']))
    expect(getHeadset('quest-3').gpuArchitecture).toBe('Tile-Based')
    expect(getHeadset('ps-vr2-pc').gpuArchitecture).toBe('Immediate-Mode')
    expect(getHeadset('custom').width).toBe(0)
    expect(getHeadset('custom', { ...getHeadset('quest-3'), width: 3000 })).toMatchObject({ id: 'custom', width: 3000 })
  })
  it('computes axis PPD, linear scale and stereo throughput', () => {
    expect(calculatePpd(2000, 1800, 100, 100)).toEqual({ horizontal: 20, vertical: 18, average: 19 })
    const resolution = calculateRenderResolution(2000, 1800, 1.2)
    expect(resolution).toEqual({ width: 2400, height: 2160 })
    expect(calculateMPixPerSecond(resolution.width, resolution.height, 90)).toBeCloseTo(933.12)
    expect(() => calculatePpd(100, 100, 0, 90)).toThrow(RangeError)
    expect(() => calculateRenderResolution(100, 100, NaN)).toThrow(RangeError)
  })
  it.each(REFRESH_RATES)('allocates a full frame at %i Hz', (hz) => {
    const budget = calculateFrameBudget(hz)
    expect(budget.frameMs).toBeCloseTo(1000 / hz)
    expect(budget.cpuMs + budget.gpuMs + budget.compositorMs).toBeCloseTo(budget.frameMs)
  })
  it('accounts for scanout, queued frames and transport in the latency estimate', () => {
    const estimate = estimateMotionToPhoton({ hz: 100, trackingMs: 1, cpuMs: 3, gpuMs: 5,
      compositorMs: 2, transportMs: 4, queuedFrames: 1, pixelResponseMs: 2 })
    expect(estimate).toEqual({ scanoutMs: 5, totalMs: 32 })
  })
  it('models MSAA, fragment-only foveation and half-rate ASW separately', () => {
    const base = { hz: 90, baseGpuMs: 12, architecture: 'Immediate-Mode', msaa4x: true,
      ffr: 'high', asw: false, fragmentFraction: 0.5 } as const
    const desktop = estimateRenderCost(base)
    const mobile = estimateRenderCost({ ...base, architecture: 'Tile-Based', asw: true })
    expect(desktop.msaaExtraMs).toBeCloseTo(3)
    expect(desktop.ffrSavingsMs).toBeCloseTo(2.4)
    expect(desktop.fitsBudget).toBe(false)
    expect(mobile.msaaExtraMs).toBeLessThan(desktop.msaaExtraMs)
    expect(mobile.appRenderHz).toBe(45)
    expect(mobile.fitsBudget).toBe(true)
  })
})
