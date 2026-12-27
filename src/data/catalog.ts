import type { GeneratorId } from '../core/generators'
import type { WorkspaceTab } from './curriculum'

export type NavGroup = 'WORKSPACE' | 'ENGINEERING' | 'CAREER'

/** 並び順がそのまま Ctrl+1..7 になる */
export const WORKSPACES: readonly { id: WorkspaceTab; name: string; group: NavGroup }[] = [
  { id: 'dashboard', name: 'Dashboard', group: 'WORKSPACE' },
  { id: 'calculators', name: 'Calculators', group: 'ENGINEERING' },
  { id: 'lab', name: '3D Lab', group: 'ENGINEERING' },
  { id: 'studio', name: 'Tool Studio', group: 'ENGINEERING' },
  { id: 'devices', name: 'Devices', group: 'ENGINEERING' },
  { id: 'academy', name: 'Academy', group: 'CAREER' },
  { id: 'portfolio', name: 'Portfolio Studio', group: 'CAREER' },
]

export const workspaceName = (id: WorkspaceTab) => WORKSPACES.find((w) => w.id === id)?.name ?? id

export const CALCULATOR_PANELS = [
  { id: 'optics', name: '光学 PPD / FOV' },
  { id: 'frame-budget', name: 'フレームバジェット' },
  { id: 'comfort', name: 'IPD / VR 酔い' },
  { id: 'coordinates', name: '座標系' },
  { id: 'spatial-ui', name: '空間 UI 可読性', commandLabel: '空間 UI 可読性（VAC）', keywords: '輻輳調節矛盾 快適性 フォント' },
  { id: 'netcode-budget', name: 'ネットコード帯域', keywords: 'マルチプレイヤー VR 同期遅延 MTU RTT Opus' },
  { id: 'mr-playspace', name: 'MR プレイエリア', commandLabel: 'MR パススルー・プレイエリア設計', keywords: 'MR 複合現実 パススルー Guardian Depth 空間アンカー プレイエリア' },
  { id: 'foveated-rendering', name: 'フォービエーション', commandLabel: 'アイトラッキング・フォービエーション設計', keywords: 'FFR DFR ETFR VRS フォービエイテッド アイトラッキング 視線追跡' },
  { id: 'bottleneck-wizard', name: 'ボトルネック診断', commandLabel: 'VR 性能ボトルネック診断ウィザード', keywords: 'CPU GPU VRAM サーマル レイテンシ ASW ボトルネック 診断 最適化' },
  { id: 'hmd-porting', name: 'HMD 比較・移植', commandLabel: 'マルチ HMD 比較マトリクス ＆ 移植プランナー', keywords: 'HMD 比較 移植 Quest Vision Pro PSVR2 Index PICO クロスプラットフォーム OpenXR' },
  { id: 'world-lighting-budget', name: 'ライティング予算', keywords: 'VRChat World Lighting ライトマップ 照明 影 AudioLink GPU Quest PC' },
  { id: 'physbone-budget', name: 'PhysBone 予算', keywords: 'VRChat アバター ボーン 揺れもの コライダー 衝突 最適化 Quest PC' },
  { id: 'world-render-budget', name: '描画・Occlusion 予算', keywords: 'VRChat World DrawCall SetPass Batching Occlusion Culling Mirror GPU Quest PC' },
  { id: 'vrchat-upload-preflight', name: 'VRChat 公開プリフライト', keywords: 'VRChat SDK3 Upload Publish Fallback Quest PC アバター ワールド 公開 チェックリスト' },
  { id: 'udon-sync-budget', name: 'Udon 同期帯域', keywords: 'VRChat World UdonSharp UdonSynced Networking Manual Continuous 同期帯域 11KB/s 人数 スケーリング' },
  { id: 'audiolink-postprocess-budget', name: 'AudioLink・PP 負荷', keywords: 'VRChat World AudioLink PostProcess Bloom AO DoF Quest フォールバック GPU VRAM' },
  { id: 'vrchat-audio-budget', name: 'オーディオ・ボイス', keywords: 'VRChat World Avatar Audio Voice ONSP SpatialAudio Vorbis Streaming Quest RAM CPU 距離減衰' },
  { id: 'vrchat-memory-budget', name: 'メモリ・DL容量', commandLabel: 'メモリ・DL容量予算', keywords: 'VRChat World Avatar VRAM AssetBundle テクスチャ BlendShape ライトマップ ダウンロード Quest PC' },
] as const

export const MODEL_AUDIT_CATEGORY = 'model-audit'
export const PROFILER_CATEGORY = 'profiler-log'
export const BENCHMARK_PANELS = [
  { id: PROFILER_CATEGORY, name: 'プロファイラ CSV 比較' },
  { id: MODEL_AUDIT_CATEGORY, name: 'GLB / VRM 監査記録' },
  { id: 'store-preflight', name: 'ストア審査プリフライト', keywords: 'APK 静的解析 Meta Horizon Store VRC SteamVR VRChat' },
] as const

export const GENERATOR_LABELS: Readonly<Record<GeneratorId, string>> = {
  'unity-xri': 'Unity XRI',
  'unity-editor-bridge': 'Unity Editor Bridge',
  'unity-udonsharp': 'UdonSharp',
  'urp-vr-shader': 'URP VR Shader',
  'openxr-cpp': 'OpenXR C++',
  'blender-bridge': 'Blender Bridge Add-on',
  'unreal-vr-bridge': 'Unreal VR Bridge',
  'vrchat-osc': 'VRChat OSC',
}
