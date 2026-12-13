export type GpuArchitecture = 'Tile-Based' | 'Immediate-Mode'
export interface HeadsetSpecs {
  optics: 'Pancake' | 'Fresnel' | 'Aspheric' | 'Birdbath' | '未設定'
  panel: 'Micro-OLED' | 'Fast-switch LCD' | 'OLED' | '未設定'
  eyeTracking: boolean
  dynamicFoveatedRendering: boolean
  passthrough: string
  socOrHost: string
  memoryBudgetGb: number | null
  recommendedDrawCalls: number | null
  runtime: string
  openXrExtensions: readonly string[]
  sourceUrl?: string
  isEstimated?: boolean
}
interface CalculationPreset {
  name: string
  width: number
  height: number
  fovHorizontal: number
  fovVertical: number
  refreshRates: readonly number[]
  gpuArchitecture: GpuArchitecture
  fovEstimated?: boolean
  resolutionEstimated?: boolean
}
export type HeadsetProfile = CalculationPreset & HeadsetSpecs & { id: HeadsetId }

const desktop = {
  gpuArchitecture: 'Immediate-Mode',
  memoryBudgetGb: 6, recommendedDrawCalls: 1000,
  runtime: 'SteamVR OpenXR',
  openXrExtensions: ['XR_KHR_D3D11_enable', 'XR_KHR_composition_layer_depth'],
  socOrHost: 'Windows PC / Discrete GPU',
  eyeTracking: false, dynamicFoveatedRendering: false,
  passthrough: 'なし',
} as const

const quest = {
  gpuArchitecture: 'Tile-Based', panel: 'Fast-switch LCD',
  eyeTracking: false, dynamicFoveatedRendering: false,
  socOrHost: 'Snapdragon XR2 Gen 2 / 8 GB RAM',
  memoryBudgetGb: 3.5, recommendedDrawCalls: 180,
  runtime: 'Meta Horizon OS OpenXR（スタンドアロン）',
  openXrExtensions: ['XR_EXT_hand_tracking', 'XR_FB_passthrough', 'XR_FB_space_warp', 'XR_FB_foveation', 'XR_META_environment_depth'],
  sourceUrl: 'https://developers.meta.com/vr/essentials/compare-devices/',
} as const

const vision = {
  width: 3660, height: 3200, fovHorizontal: 100, fovVertical: 90,
  gpuArchitecture: 'Tile-Based', fovEstimated: true, resolutionEstimated: true,
  optics: 'Pancake', panel: 'Micro-OLED', eyeTracking: true, dynamicFoveatedRendering: true,
  passthrough: 'カラー映像。生の視線データは通常のアプリに非公開。',
  memoryBudgetGb: 5, recommendedDrawCalls: 450,
  runtime: 'visionOS / Compositor Services・Metal',
  openXrExtensions: [],
} as const

export const CUSTOM_HEADSET = {
  id: 'custom', name: 'Custom', width: 0, height: 0, fovHorizontal: 0, fovVertical: 0,
  refreshRates: [], gpuArchitecture: 'Immediate-Mode',
  optics: '未設定', panel: '未設定', eyeTracking: false, dynamicFoveatedRendering: false,
  passthrough: '未設定', socOrHost: 'ユーザー設定', runtime: '未設定',
  memoryBudgetGb: null, recommendedDrawCalls: null, openXrExtensions: [],
} as const

// Dimensions are per eye. FOVs are calculation inputs; fit and runtime projections vary.
export const HEADSETS = [
  { ...quest, id: 'quest-3', name: 'Quest 3', width: 2064, height: 2208, fovHorizontal: 104, fovVertical: 96,
    fovEstimated: true, refreshRates: [72, 80, 90, 120], optics: 'Pancake',
    passthrough: 'カラー映像と深度センサー。Environment Depth は実行時に確認。' },
  { ...quest, id: 'quest-3s', name: 'Quest 3S', width: 1832, height: 1920, fovHorizontal: 96, fovVertical: 90,
    fovEstimated: true, refreshRates: [72, 90, 120], optics: 'Fresnel', passthrough: 'カラー映像。深度は推定。' },
  { ...desktop, id: 'valve-index', name: 'Valve Index', width: 1440, height: 1600, fovHorizontal: 108, fovVertical: 105,
    refreshRates: [80, 90, 120, 144], optics: 'Fresnel', panel: 'Fast-switch LCD', fovEstimated: true,
    passthrough: '前面カメラによる Room View',
    sourceUrl: 'https://www.valvesoftware.com/en/index/headset' },
  { ...desktop, id: 'bigscreen-beyond', name: 'Bigscreen Beyond', width: 2560, height: 2560, fovHorizontal: 93, fovVertical: 90,
    refreshRates: [75, 90], optics: 'Pancake', panel: 'Micro-OLED', fovEstimated: true,
    sourceUrl: 'https://beyond.bigscreenvr.com/' },
  { ...desktop, id: 'bigscreen-beyond-2', name: 'Bigscreen Beyond 2', width: 2560, height: 2560, fovHorizontal: 108, fovVertical: 96,
    refreshRates: [75, 90], optics: 'Pancake', panel: 'Micro-OLED',
    sourceUrl: 'https://store.bigscreenvr.com/products/bigscreen-beyond-2' },
  { ...desktop, id: 'bigscreen-beyond-2e', name: 'Bigscreen Beyond 2e', width: 2560, height: 2560, fovHorizontal: 108, fovVertical: 96,
    refreshRates: [75, 90], optics: 'Pancake', panel: 'Micro-OLED', eyeTracking: true, dynamicFoveatedRendering: true,
    sourceUrl: 'https://store.bigscreenvr.com/products/bigscreen-beyond-2' },
  { id: 'pico-4-ultra', name: 'PICO 4 Ultra', width: 2160, height: 2160, fovHorizontal: 105, fovVertical: 105,
    refreshRates: [90], gpuArchitecture: 'Tile-Based', fovEstimated: true, optics: 'Pancake', panel: 'Fast-switch LCD',
    eyeTracking: false, dynamicFoveatedRendering: false, passthrough: '32 MP カラーセンサー 2 基、iToF 深度センサー。',
    socOrHost: 'Snapdragon XR2 Gen 2 / 12 GB RAM', memoryBudgetGb: 4.5, recommendedDrawCalls: 220,
    runtime: 'PICO OS OpenXR。PC ストリーミングは別プロファイル。',
    openXrExtensions: ['XR_EXT_hand_tracking', 'XR_KHR_composition_layer_cylinder'],
    sourceUrl: 'https://www.picoxr.com/global/products/pico4-ultra/specs' },
  { ...vision, id: 'vision-pro', name: 'Apple Vision Pro (M5)', refreshRates: [90, 96, 100, 120],
    socOrHost: 'Apple M5 + R1 / ユニファイドメモリ', sourceUrl: 'https://www.apple.com/apple-vision-pro/specs/' },
  { ...vision, id: 'vision-pro-m2', name: 'Apple Vision Pro (M2)', refreshRates: [90, 96, 100],
    socOrHost: 'Apple M2 + R1 / 16 GB ユニファイドメモリ', sourceUrl: 'https://support.apple.com/en-la/117810' },
  { ...desktop, id: 'ps-vr2-pc', name: 'PlayStation VR2 (PC)', width: 2000, height: 2040, fovHorizontal: 110, fovVertical: 96,
    refreshRates: [90, 120], optics: 'Fresnel', panel: 'OLED', fovEstimated: true,
    passthrough: 'シースルービュー。PC アダプター接続では視線追跡を利用できない。',
    sourceUrl: 'https://blog.playstation.com/?p=392612' },
  { ...desktop, id: 'ps-vr2-ps5', name: 'PlayStation VR2 (PS5)', width: 2000, height: 2040, fovHorizontal: 110, fovVertical: 96,
    refreshRates: [90, 120], optics: 'Fresnel', panel: 'OLED', fovEstimated: true,
    eyeTracking: true, dynamicFoveatedRendering: true, passthrough: 'シースルービュー',
    socOrHost: 'PlayStation 5 / AMD カスタム APU', runtime: 'PS5 / PS VR2 SDK',
    openXrExtensions: [], sourceUrl: 'https://www.playstation.com/en-us/ps-vr2/ps-vr2-tech-specs/' },
  { id: 'steam-frame', name: 'Valve Steam Frame', width: 2160, height: 2160, fovHorizontal: 106, fovVertical: 95,
    refreshRates: [72, 90, 120, 144], gpuArchitecture: 'Tile-Based', optics: 'Pancake', panel: 'Fast-switch LCD',
    eyeTracking: true, dynamicFoveatedRendering: false, fovEstimated: true,
    passthrough: '単色パススルー。Valve 公表の 144 Hz は実験的。',
    socOrHost: 'Snapdragon 8 Gen 3 / 16 GB RAM', memoryBudgetGb: 5, recommendedDrawCalls: 240,
    runtime: 'SteamOS / SteamVR。視線追従ストリーミングはアプリ内 DFR と別機能。',
    openXrExtensions: [], sourceUrl: 'https://store.steampowered.com/hardware/steamframe' },
  { id: 'steamvr-standalone-estimated', name: '次世代 SteamVR 自律型プロファイル', width: 2304, height: 2304,
    fovHorizontal: 105, fovVertical: 96, refreshRates: [72, 90, 120], gpuArchitecture: 'Tile-Based',
    optics: 'Pancake', panel: 'Fast-switch LCD', eyeTracking: true, dynamicFoveatedRendering: false,
    passthrough: 'シミュレーション用。製品仕様に依存しない仮定。',
    socOrHost: 'モバイル SoC を想定', memoryBudgetGb: 5, recommendedDrawCalls: 240,
    runtime: 'SteamVR 系自律環境を想定', openXrExtensions: [],
    isEstimated: true, fovEstimated: true, resolutionEstimated: true },
  { id: 'vive-focus-vision', name: 'HTC VIVE Focus Vision', width: 2448, height: 2448, fovHorizontal: 110, fovVertical: 96,
    refreshRates: [90], gpuArchitecture: 'Tile-Based', fovEstimated: true,
    optics: 'Fresnel', panel: 'Fast-switch LCD', eyeTracking: true, dynamicFoveatedRendering: true,
    passthrough: 'カラー映像、深度センサー。単体 90 Hz プロファイル。',
    socOrHost: 'Snapdragon XR2 / 12 GB RAM', memoryBudgetGb: 4, recommendedDrawCalls: 155,
    runtime: 'VIVE OpenXR（単体）。PC 接続時の対応拡張と表示モードは別途確認。',
    openXrExtensions: ['XR_HTC_eye_tracker', 'XR_EXT_hand_tracking', 'XR_HTC_passthrough'],
    sourceUrl: 'https://business.vive.com/us/product/vive-focus-vision/' },
  { id: 'xreal-air-2-ultra', name: 'XREAL Air 2 Ultra', width: 1920, height: 1080, fovHorizontal: 46, fovVertical: 26,
    refreshRates: [60, 90, 120], gpuArchitecture: 'Tile-Based', fovEstimated: true,
    optics: 'Birdbath', panel: 'Micro-OLED', eyeTracking: false, dynamicFoveatedRendering: false,
    passthrough: '光学透過。表示モードによってリフレッシュレートが異なる。',
    socOrHost: '対応 Android ホスト / XREAL Beam Pro など', memoryBudgetGb: null, recommendedDrawCalls: null,
    runtime: 'XREAL SDK / 対応ホストに依存',
    openXrExtensions: [], sourceUrl: 'https://developer.xreal.com/' },
  CUSTOM_HEADSET,
] as const satisfies readonly (CalculationPreset & HeadsetSpecs & { id: string })[]

export type HeadsetId = typeof HEADSETS[number]['id']

export function getHeadset(id: HeadsetId, custom?: HeadsetProfile | null): HeadsetProfile {
  if (id === 'custom' && custom) return { ...CUSTOM_HEADSET, ...custom, id }
  return HEADSETS.find((headset) => headset.id === id) ?? HEADSETS[0]
}
