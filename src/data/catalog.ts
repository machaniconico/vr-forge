import type { GeneratorId } from '../core/generators'
import type { WorkspaceTab } from './curriculum'

export type NavGroup = 'WORKSPACE' | 'ENGINEERING' | 'CAREER'
export type CalculatorCategory = 'all' | 'core' | 'xr' | 'vrchat' | 'audit'
export const CALCULATOR_CATEGORIES = [
  { id: 'all', label: 'すべて' },
  { id: 'core', label: '基礎・光学' },
  { id: 'xr', label: 'XR 設計・移植' },
  { id: 'vrchat', label: 'VRChat 最適化' },
  { id: 'audit', label: '監査・ログ' },
] as const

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
  { id: 'optics', name: '光学 PPD / FOV', category: 'core' },
  { id: 'frame-budget', name: 'フレームバジェット', category: 'core' },
  { id: 'comfort', name: 'IPD / VR 酔い', category: 'core' },
  { id: 'coordinates', name: '座標系', category: 'core' },
  { id: 'spatial-ui', name: '空間 UI 可読性', commandLabel: '空間 UI 可読性（VAC）', keywords: '輻輳調節矛盾 快適性 フォント', category: 'core' },
  { id: 'netcode-budget', name: 'ネットコード帯域', keywords: 'マルチプレイヤー VR 同期遅延 MTU RTT Opus', category: 'xr' },
  { id: 'mr-playspace', name: 'MR プレイエリア', commandLabel: 'MR パススルー・プレイエリア設計', keywords: 'MR 複合現実 パススルー Guardian Depth 空間アンカー プレイエリア', category: 'xr' },
  { id: 'foveated-rendering', name: 'フォービエーション', commandLabel: 'アイトラッキング・フォービエーション設計', keywords: 'FFR DFR ETFR VRS フォービエイテッド アイトラッキング 視線追跡', category: 'xr' },
  { id: 'bottleneck-wizard', name: 'ボトルネック診断', commandLabel: 'VR 性能ボトルネック診断ウィザード', keywords: 'CPU GPU VRAM サーマル レイテンシ ASW ボトルネック 診断 最適化', category: 'xr' },
  { id: 'hmd-porting', name: 'HMD 比較・移植', commandLabel: 'マルチ HMD 比較マトリクス ＆ 移植プランナー', keywords: 'HMD 比較 移植 Quest Vision Pro PSVR2 Index PICO クロスプラットフォーム OpenXR', category: 'xr' },
  { id: 'thermal-battery', name: 'バッテリー・熱設計', commandLabel: 'バッテリー・熱設計', keywords: 'バッテリー 電費 熱 TDP スロットリング 駆動時間 消費電力 パススルー ワイヤレス ストリーミング Quest PICO Vision Pro', category: 'xr' },
  { id: 'world-lighting-budget', name: 'ライティング予算', keywords: 'VRChat World Lighting ライトマップ 照明 影 AudioLink GPU Quest PC', category: 'vrchat' },
  { id: 'physbone-budget', name: 'PhysBone 予算', keywords: 'VRChat アバター ボーン 揺れもの コライダー 衝突 最適化 Quest PC', category: 'vrchat' },
  { id: 'world-render-budget', name: '描画・Occlusion 予算', keywords: 'VRChat World DrawCall SetPass Batching Occlusion Culling Mirror GPU Quest PC', category: 'vrchat' },
  { id: 'vrchat-upload-preflight', name: 'VRChat 公開プリフライト', keywords: 'VRChat SDK3 Upload Publish Fallback Quest PC アバター ワールド 公開 チェックリスト', category: 'vrchat' },
  { id: 'udon-sync-budget', name: 'Udon 同期帯域', keywords: 'VRChat World UdonSharp UdonSynced Networking Manual Continuous 同期帯域 11KB/s 人数 スケーリング', category: 'vrchat' },
  { id: 'audiolink-postprocess-budget', name: 'AudioLink・PP 負荷', keywords: 'VRChat World AudioLink PostProcess Bloom AO DoF Quest フォールバック GPU VRAM', category: 'vrchat' },
  { id: 'vrchat-audio-budget', name: 'オーディオ・ボイス', keywords: 'VRChat World Avatar Audio Voice ONSP SpatialAudio Vorbis Streaming Quest RAM CPU 距離減衰', category: 'vrchat' },
  { id: 'vrchat-memory-budget', name: 'メモリ・DL容量', commandLabel: 'メモリ・DL容量予算', keywords: 'VRChat World Avatar VRAM AssetBundle テクスチャ BlendShape ライトマップ ダウンロード Quest PC', category: 'vrchat' },
  { id: 'vrchat-lod-shader-budget', name: 'LOD・Shader 予算', commandLabel: 'Shader Fallback ＆ LOD 予算', category: 'vrchat', keywords: 'VRChat LOD LODGroup Shader Fallback VRCFallback lilToon Poiyomi Quest GPU SetPass 三角形' },
  { id: 'vrchat-animator-audit', name: 'Animator・MA 監査', commandLabel: 'Animator ＆ Modular Avatar 構造監査', category: 'vrchat', keywords: 'VRChat Animator FX Write Defaults WD Modular Avatar MA Merge Animator Direct BlendTree 256bit 同期パラメータ' },
] as const

export const MODEL_AUDIT_CATEGORY = 'model-audit'
export const PROFILER_CATEGORY = 'profiler-log'
export const BENCHMARK_PANELS = [
  { id: PROFILER_CATEGORY, name: 'プロファイラ CSV 比較', category: 'audit' },
  { id: MODEL_AUDIT_CATEGORY, name: 'GLB / VRM 監査記録', category: 'audit' },
  { id: 'store-preflight', name: 'ストア審査プリフライト', keywords: 'APK 静的解析 Meta Horizon Store VRC SteamVR VRChat', category: 'audit' },
] as const

type CalculatorPanel = (typeof CALCULATOR_PANELS)[number] | (typeof BENCHMARK_PANELS)[number]
const allCalculatorPanels: readonly CalculatorPanel[] = [...CALCULATOR_PANELS, ...BENCHMARK_PANELS]
function panelSearchText(panel: CalculatorPanel) {
  return [
    panel.id,
    panel.name,
    'commandLabel' in panel ? panel.commandLabel : '',
    'keywords' in panel ? panel.keywords : '',
  ].join(' ').normalize('NFKC').toLowerCase()
}
export function filterCalculatorPanels(category: CalculatorCategory, query: string) {
  const terms = query.normalize('NFKC').toLowerCase().split(/\s+/).filter(Boolean)
  return allCalculatorPanels.filter((panel) => {
    if (category !== 'all' && panel.category !== category) return false
    if (!terms.length) return true
    const text = panelSearchText(panel)
    return terms.every((term) => text.includes(term))
  })
}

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
