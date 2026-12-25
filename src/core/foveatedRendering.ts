import type { GeneratedFile } from './generators'
import { calculateFrameBudget } from './optics'
import { clamp } from './spatialMath'

export const TARGET_HZ = [72, 90, 120] as const
export const TRACKER_HZ = [60, 90, 120, 240] as const
export const OUTER_RATES = ['2x2', '4x2', '4x4'] as const

export interface FoveationInput {
  mode: 'ffr' | 'etfr'
  fovDeg: number
  innerRadiusDeg: number
  middleRadiusDeg: number
  outerRate: typeof OUTER_RATES[number]
  baseGpuMs: number
  targetHz: typeof TARGET_HZ[number]
  eyeTrackerHz: typeof TRACKER_HZ[number]
  eyeToPhotonMs: number
  gazeOffsetXDeg: number
  gazeOffsetYDeg: number
}

export const FOVEATION_PRESETS = [
  { id: 'quest-3', name: 'Quest 3 FFR 標準', mode: 'ffr', fovDeg: 110, innerRadiusDeg: 24, middleRadiusDeg: 40,
    outerRate: '4x2', baseGpuMs: 12, targetHz: 90, eyeTrackerHz: 120, eyeToPhotonMs: 20, gazeOffsetXDeg: 0, gazeOffsetYDeg: 0 },
  { id: 'tracked', name: 'PSVR2 / Vision Pro ETFR 高効率', mode: 'etfr', fovDeg: 110, innerRadiusDeg: 12, middleRadiusDeg: 28,
    outerRate: '4x4', baseGpuMs: 16, targetHz: 90, eyeTrackerHz: 120, eyeToPhotonMs: 16, gazeOffsetXDeg: 10, gazeOffsetYDeg: 5 },
  { id: 'competitive', name: '競技 VR 低遅延 FFR', mode: 'ffr', fovDeg: 100, innerRadiusDeg: 30, middleRadiusDeg: 42,
    outerRate: '2x2', baseGpuMs: 8, targetHz: 120, eyeTrackerHz: 240, eyeToPhotonMs: 10, gazeOffsetXDeg: 0, gazeOffsetYDeg: 0 },
] as const satisfies readonly (FoveationInput & { id: string; name: string })[]

const fovRange = [70, 130] as const
const innerRange = (fovDeg: number) => [8, Math.min(45, fovDeg / 2 - 5)] as const

export function foveationLimits(fovDeg: number, innerRadiusDeg: number) {
  return {
    fovDeg: fovRange, innerRadiusDeg: innerRange(fovDeg),
    middleRadiusDeg: [innerRadiusDeg + 5, fovDeg / 2], baseGpuMs: [2, 25],
    eyeToPhotonMs: [8, 50], gazeOffsetXDeg: [-25, 25], gazeOffsetYDeg: [-25, 25],
  } as const
}

function bounded(value: number, [min, max]: readonly [number, number]) {
  return clamp(Number.isNaN(value) ? min : value, min, max)
}

export function normalizeFoveationInput(raw: FoveationInput): FoveationInput {
  const fovDeg = bounded(raw.fovDeg, fovRange)
  const innerRadiusDeg = bounded(raw.innerRadiusDeg, innerRange(fovDeg))
  const limits = foveationLimits(fovDeg, innerRadiusDeg)
  return {
    mode: raw.mode === 'etfr' ? 'etfr' : 'ffr', fovDeg, innerRadiusDeg,
    middleRadiusDeg: bounded(raw.middleRadiusDeg, limits.middleRadiusDeg),
    outerRate: OUTER_RATES.includes(raw.outerRate) ? raw.outerRate : '2x2',
    baseGpuMs: bounded(raw.baseGpuMs, limits.baseGpuMs),
    targetHz: TARGET_HZ.includes(raw.targetHz) ? raw.targetHz : 90,
    eyeTrackerHz: TRACKER_HZ.includes(raw.eyeTrackerHz) ? raw.eyeTrackerHz : 120,
    eyeToPhotonMs: bounded(raw.eyeToPhotonMs, limits.eyeToPhotonMs),
    gazeOffsetXDeg: bounded(raw.gazeOffsetXDeg, limits.gazeOffsetXDeg),
    gazeOffsetYDeg: bounded(raw.gazeOffsetYDeg, limits.gazeOffsetYDeg),
  }
}

const factors = { '2x2': 1 / 4, '4x2': 1 / 8, '4x4': 1 / 16 }

export function evaluateFoveation(input: FoveationInput) {
  const v = normalizeFoveationInput(input)
  // 円形視野を正面視で評価。視線オフセットは図だけに適用する。
  const radius = v.fovDeg / 2
  const innerArea = (v.innerRadiusDeg / radius) ** 2
  const throughMiddle = (v.middleRadiusDeg / radius) ** 2
  const effectivePixelRatio = innerArea + (throughMiddle - innerArea) / 4 + (1 - throughMiddle) * factors[v.outerRate]
  const pixelShaderReductionPct = (1 - effectivePixelRatio) * 100
  const estimatedGpuMs = v.baseGpuMs * effectivePixelRatio
  const savedGpuMs = v.baseGpuMs - estimatedGpuMs
  const frameBudgetMs = calculateFrameBudget(v.targetHz).frameMs
  const effectiveRefreshHeadroomMs = frameBudgetMs - estimatedGpuMs

  // Eye-to-Photon はサンプリングを含む総遅延。半径の半分から注意、境界到達で高リスク。
  const lagDeg = v.mode === 'etfr' ? 300 * v.eyeToPhotonMs / 1000 : 0
  const saccadeLagRisk = lagDeg >= v.innerRadiusDeg ? 'high' : lagDeg >= v.innerRadiusDeg / 2 ? 'medium' : 'low'
  const status = effectiveRefreshHeadroomMs < 0 || saccadeLagRisk === 'high' ? 'risk'
    : effectiveRefreshHeadroomMs < frameBudgetMs * 0.1 || saccadeLagRisk === 'medium' ? 'caution' : 'optimal'
  const advice: string[] = []
  if (effectiveRefreshHeadroomMs < frameBudgetMs * 0.1)
    advice.push('GPU の余裕が 10% 未満です。描画解像度や目標 Hz を下げてください。')
  if (saccadeLagRisk !== 'low')
    advice.push('急な視線移動で粗い領域が見えやすくなります。中心窩を広げるか、視線から表示までの遅延を短縮してください。')
  if (v.mode === 'etfr' && v.eyeTrackerHz < v.targetHz)
    advice.push('視線の更新が表示より遅いため、連続するフレームで同じ視線位置が使われる場合があります。')
  if (v.outerRate === '4x4') advice.push('周辺の細い線や文字がちらつく場合は 4×2 を試してください。')
  if (!advice.length) advice.push('実機で視線を左右に動かし、文字の読みやすさと GPU 時間を確認してください。')
  return { effectivePixelRatio, pixelShaderReductionPct, estimatedGpuMs, savedGpuMs, frameBudgetMs,
    effectiveRefreshHeadroomMs, lagDeg, saccadeLagRisk, status, advice } as const
}

export type FoveationEngine = 'unity' | 'unreal' | 'godot' | 'openxr'

const levels = { '2x2': [1, 'Low'], '4x2': [2, 'Medium'], '4x4': [3, 'High'] } as const

export function generateFoveationCode(engine: FoveationEngine, input: FoveationInput): GeneratedFile {
  const v = normalizeFoveationInput(input)
  const tracked = v.mode === 'etfr'
  const [level, name] = levels[v.outerRate]
  const goal = `${v.mode.toUpperCase()} / FOV ${v.fovDeg}° / ${v.innerRadiusDeg}° → ${v.middleRadiusDeg}° / ${v.outerRate} / ${v.targetHz} Hz`
  switch (engine) {
    case 'unity': return { filename: 'FoveationSetup.cs', language: 'csharp', content: `// Unity URP + Meta XR SDK / ${goal}
using UnityEngine;

public class FoveationSetup : MonoBehaviour
{
    void Start()
    {
        OVRManager.fixedFoveatedRenderingLevel = OVRManager.FixedFoveatedRenderingLevel.${name};
        OVRManager.eyeTrackedFoveatedRenderingEnabled = ${tracked};
    }
}
` }
    case 'unreal': return { filename: 'DefaultEngine.ini', language: 'ini', content: `; ${goal}
[SystemSettings]
r.VRS.Enable=1
r.VRS.EnableImage=1
xr.VRS.FoveationLevel=${level}
xr.VRS.GazeTrackedFoveation=${Number(tracked)}
; 対応する OpenXR プラグインでのみ使用
; xr.OpenXRFoveationLevel=${level}
` }
    case 'godot': return { filename: 'foveation.gd', language: 'gdscript', content: `# ${goal}
extends Node

# OpenXR 初期化後に実行。${tracked ? '視線追跡には別途対応拡張が必要。ここでは FFR にフォールバック。' : ''}
func _ready() -> void:
    var xr := XRServer.find_interface("OpenXR") as OpenXRInterface
    if xr and xr.is_initialized():
        xr.foveation_level = ${level}
        xr.foveation_dynamic = false
` }
    case 'openxr': return { filename: 'Foveation.cpp', language: 'cpp', content: `// ${goal}
// XR_FB_foveation + XR_FB_foveation_configuration${tracked ? ' + XR_META_foveation_eye_tracked' : ''}
// 拡張有効化後、xrGetInstanceProcAddr で取得した関数を渡す。
#include <openxr/openxr.h>

XrResult CreateProfile(XrSession session, PFN_xrCreateFoveationProfileFB create,
                       XrFoveationProfileFB* profile) {
    XrFoveationLevelProfileCreateInfoFB level{XR_TYPE_FOVEATION_LEVEL_PROFILE_CREATE_INFO_FB};
    level.level = XR_FOVEATION_LEVEL_${name.toUpperCase()}_FB;
    level.dynamic = XR_FOVEATION_DYNAMIC_DISABLED_FB;
    ${tracked ? `XrFoveationEyeTrackedProfileCreateInfoMETA eye{XR_TYPE_FOVEATION_EYE_TRACKED_PROFILE_CREATE_INFO_META};
    level.next = &eye;
    ` : ''}XrFoveationProfileCreateInfoFB info{XR_TYPE_FOVEATION_PROFILE_CREATE_INFO_FB};
    info.next = &level;
    return create(session, &info, profile);
}
// 呼び出し側で xrUpdateSwapchainFB に適用し、使用後に xrDestroyFoveationProfileFB で解放。
` }
  }
}
