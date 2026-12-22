import { clamp } from './spatialMath'

export interface SpatialUiInput {
  distanceM: number
  canvasWidthM: number
  canvasWidthPx: number
  fontSizePx: number
  ppd: number
}

export const SPATIAL_UI_LIMITS = {
  distanceM: [0.3, 10],
  canvasWidthM: [0.1, 6],
  canvasWidthPx: [256, 4096],
  fontSizePx: [8, 160],
} as const

export const SPATIAL_UI_PRESETS = [
  { name: '手元 HUD', distanceM: 0.65, canvasWidthM: 0.4, canvasWidthPx: 1024, fontSizePx: 24 },
  { name: '作業パネル', distanceM: 1.5, canvasWidthM: 1, canvasWidthPx: 1920, fontSizePx: 32 },
  { name: 'シアター UI', distanceM: 3, canvasWidthM: 4, canvasWidthPx: 3840, fontSizePx: 48 },
  { name: 'ワールド看板', distanceM: 5, canvasWidthM: 3, canvasWidthPx: 2048, fontSizePx: 48 },
] as const

const optimalArcmin = 20
const optimalPx = 14
export function readabilityRank(arcmin: number, renderedPx: number) {
  if (arcmin >= optimalArcmin && renderedPx >= optimalPx) return 'optimal'
  if (arcmin >= 14 && renderedPx >= 10) return 'readable'
  if (arcmin >= 10 && renderedPx >= 7) return 'marginal'
  return 'too-small'
}

export const VAC_BOUNDARIES = [0.75, 1.2, 3] as const
function vacZoneAt(distance: number) {
  const [near, start, end] = VAC_BOUNDARIES
  if (distance < near) return 'danger'
  if (distance < start) return 'caution'
  return distance <= end ? 'comfort' : 'far'
}

// 180 度でも 14 px に届かない PPD は逆算に使えない。
export function usableSpatialPpd(ppd: number) {
  return ppd > optimalPx / 180 && ppd <= Number.MAX_VALUE / 180
}

export function evaluateSpatialUi(input: SpatialUiInput) {
  function bounded(key: keyof typeof SPATIAL_UI_LIMITS) {
    const [min, max] = SPATIAL_UI_LIMITS[key]
    return Number.isFinite(input[key]) ? clamp(input[key], min, max) : min
  }
  const distanceM = bounded('distanceM')
  const canvasWidthM = bounded('canvasWidthM')
  const mmPerPx = canvasWidthM * 1000 / bounded('canvasWidthPx')
  const charHeightMm = bounded('fontSizePx') * mmPerPx
  const ppd = usableSpatialPpd(input.ppd) ? input.ppd : 1
  const angle = (sizeM: number) => 2 * Math.atan(sizeM / (2 * distanceM)) * (180 / Math.PI)
  const angularDeg = angle(charHeightMm / 1000)
  const arcmin = angularDeg * 60
  const renderedPx = angularDeg * ppd
  const targetDeg = Math.max(optimalArcmin / 60, optimalPx / ppd)
  // 入力上限を超える場合も、必要なサイズをそのまま返す。
  const recommendedMinFontPx = Math.max(SPATIAL_UI_LIMITS.fontSizePx[0],
    Math.ceil(2 * distanceM * Math.tan(targetDeg * Math.PI / 360) * 1000 / mmPerPx))
  return {
    mmPerPx, charHeightMm, angularDeg, arcmin, renderedPx, canvasFovDeg: angle(canvasWidthM),
    readability: readabilityRank(arcmin, renderedPx), vacZone: vacZoneAt(distanceM), recommendedMinFontPx,
  } as const
}
