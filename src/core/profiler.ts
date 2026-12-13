import { estimateRenderCost } from './optics'
import type { HeadsetProfile } from './headsets'

export interface SimulatorInput {
  objects: number
  density: number
  overdraw: number
  scale: number
  hz: number
  asw: boolean
}
export function simulateGpu(p: SimulatorInput, architecture: HeadsetProfile['gpuArchitecture']) {
  const estimatedDraws = p.objects + p.overdraw
  return {
    source: 'simulation' as const,
    estimatedDraws,
    ...estimateRenderCost({
      hz: p.hz, architecture, asw: p.asw, ffr: 'off', msaa4x: false,
      baseGpuMs: 1 + estimatedDraws * 0.022 + p.objects * (p.density + 1) ** 2 * 0.001 +
        p.scale ** 2 * (1.8 + p.overdraw * 0.95),
    }),
  }
}

export function summarizeWebGL(render: { calls: number; triangles: number }, intervals: readonly number[], gpuMs?: number) {
  const samples = intervals.filter((ms) => Number.isFinite(ms) && ms > 0)
  const sorted = [...samples].sort((a, b) => a - b)
  const percentile = (p: number) => sorted[Math.ceil(sorted.length * p) - 1]
  return {
    source: 'webgl' as const, calls: render.calls, triangles: render.triangles,
    samples, p50: percentile(0.5), p95: percentile(0.95), p99: percentile(0.99), gpuMs,
  }
}
