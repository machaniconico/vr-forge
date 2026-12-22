import type { GpuArchitecture, HeadsetProfile } from './headsets'

export const REFRESH_RATES = [72, 80, 90, 120, 144] as const

function positive(value: number, field: string) {
  if (!Number.isFinite(value) || value <= 0) throw new RangeError(`${field} は正の有限値を指定してください`)
  return value
}

export function calculatePpd(width: number, height: number, fovHorizontal: number, fovVertical: number) {
  const horizontal = positive(width, '幅') / positive(fovHorizontal, '水平 FOV')
  const vertical = positive(height, '高さ') / positive(fovVertical, '垂直 FOV')
  return { horizontal, vertical, average: (horizontal + vertical) / 2 }
}

export function headsetPpd({ width, height, fovHorizontal, fovVertical }: HeadsetProfile) {
  if (![width, height, fovHorizontal, fovVertical].every(n => Number.isFinite(n) && n > 0)) return 0
  return calculatePpd(width, height, fovHorizontal, fovVertical).average
}

/** Linear scale per axis. 1.2x produces approximately 1.44x as many pixels. */
export function calculateRenderResolution(width: number, height: number, scale: number) {
  positive(scale, 'レンダースケール')
  return {
    width: Math.max(1, Math.round(positive(width, '幅') * scale)),
    height: Math.max(1, Math.round(positive(height, '高さ') * scale)),
  }
}

export function calculateMPixPerSecond(width: number, height: number, hz: number, eyes = 2) {
  return positive(width, '幅') * positive(height, '高さ') * positive(hz, 'Hz') * positive(eyes, '視点数') / 1e6
}

export function calculateFrameBudget(hz: number) {
  const frameMs = 1000 / positive(hz, 'Hz')
  // Planning allocation. Measured CPU and GPU frame times can overlap in a real pipeline.
  return { hz, frameMs, cpuMs: frameMs * 0.3, gpuMs: frameMs * 0.55, compositorMs: frameMs * 0.15 }
}

export interface MotionToPhotonInput {
  hz: number
  trackingMs: number
  cpuMs: number
  gpuMs: number
  compositorMs: number
  queuedFrames?: number
  transportMs?: number
  pixelResponseMs?: number
}

export function estimateMotionToPhoton(input: MotionToPhotonInput) {
  const frameMs = calculateFrameBudget(input.hz).frameMs
  const terms = [input.trackingMs, input.cpuMs, input.gpuMs, input.compositorMs,
    (input.queuedFrames ?? 0) * frameMs, input.transportMs ?? 0, input.pixelResponseMs ?? 0]
  if (terms.some((term) => !Number.isFinite(term) || term < 0)) throw new RangeError('遅延は 0 以上の有限値を指定してください')
  const scanoutMs = frameMs / 2
  return { scanoutMs, totalMs: terms.reduce((sum, term) => sum + term, scanoutMs) }
}

export type FfrLevel = 'off' | 'low' | 'medium' | 'high'
export interface RenderCostInput {
  hz: number
  baseGpuMs: number
  architecture: GpuArchitecture
  msaa4x: boolean
  ffr: FfrLevel
  asw: boolean
  fragmentFraction?: number
}
export function estimateRenderCost(input: RenderCostInput) {
  const frameMs = calculateFrameBudget(input.hz).frameMs
  const fragmentFraction = input.fragmentFraction ?? 0.65
  if (!Number.isFinite(input.baseGpuMs) || input.baseGpuMs < 0 || !Number.isFinite(fragmentFraction) ||
    fragmentFraction < 0 || fragmentFraction > 1) throw new RangeError('GPU 時間またはフラグメント負荷の割合が範囲外です')
  const msaaExtraMs = input.msaa4x ? input.baseGpuMs * (input.architecture === 'Tile-Based' ? 0.12 : 0.25) : 0
  const ffrSavingsMs = input.baseGpuMs * fragmentFraction * { off: 0, low: 0.12, medium: 0.25, high: 0.4 }[input.ffr]
  const appRenderHz = input.asw ? input.hz / 2 : input.hz
  const reprojectionMs = input.asw ? 1.5 : 0
  const appBudgetMs = 1000 / appRenderHz - reprojectionMs
  const gpuMs = input.baseGpuMs + msaaExtraMs - ffrSavingsMs
  return { frameMs, appRenderHz, appBudgetMs, msaaExtraMs, ffrSavingsMs, reprojectionMs, gpuMs, fitsBudget: gpuMs <= appBudgetMs }
}

/** Horizontal angular intervals for symmetric monocular fields, in a shared angular reference. */
export function binocularField(horizontal: number, axisSeparation: number) {
  const half = positive(horizontal, '水平 FOV') / 2
  if (!Number.isFinite(axisSeparation) || axisSeparation < 0) throw new RangeError('眼軸の開きが範囲外です')
  const shift = axisSeparation / 2
  const left: [number, number] = [-half - shift, half - shift]
  const right: [number, number] = [-half + shift, half + shift]
  const overlap: [number, number] | null = right[0] < left[1] ? [right[0], left[1]] : null
  return { left, right, overlap, overlapDegrees: overlap ? overlap[1] - overlap[0] : 0 }
}
