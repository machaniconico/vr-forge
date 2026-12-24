import type { Engine } from './actionMap'
import type { GeneratedFile } from './generators'
import { clamp } from './spatialMath'

export interface MrDesignInput {
  roomWidthM: number
  roomDepthM: number
  furnitureCoveragePct: number
  userHeightCm: number
  playMode: 'stationary' | 'roomscale' | 'mr-freeroam'
  passthroughMode: 'off' | 'color-passthrough' | 'passthrough-depth'
  roomLux: number
  uiLuminanceNits: number
  targetHz: 72 | 90 | 120
}

export interface MrDesignResult {
  grossAreaM2: number
  usableAreaM2: number
  armReachM: number
  recommendedGuardianMarginM: number
  safeInnerWidthM: number
  safeInnerDepthM: number
  passthroughGpuMs: number
  remainingAppBudgetMs: number
  uiContrastRatio: number
  status: 'safe' | 'caution' | 'unsafe'
  advice: string[]
}

export const MR_LIMITS = {
  roomWidthM: [1.2, 8], roomDepthM: [1.2, 8], furnitureCoveragePct: [0, 60],
  userHeightCm: [140, 210], roomLux: [50, 1000], uiLuminanceNits: [50, 300],
} as const

export const MR_REFRESH_RATES = [72, 90, 120] as const

export const MR_PRESETS = [
  { id: 'one-room', name: 'ワンルーム MR', roomWidthM: 2, roomDepthM: 2, furnitureCoveragePct: 5,
    userHeightCm: 165, playMode: 'stationary', passthroughMode: 'color-passthrough',
    roomLux: 180, uiLuminanceNits: 140, targetHz: 72 },
  { id: 'living-room', name: 'リビング Roomscale', roomWidthM: 3.2, roomDepthM: 2.6, furnitureCoveragePct: 12,
    userHeightCm: 170, playMode: 'roomscale', passthroughMode: 'color-passthrough',
    roomLux: 250, uiLuminanceNits: 160, targetHz: 90 },
  { id: 'exhibition', name: '展示ブース Free-Roam', roomWidthM: 4.5, roomDepthM: 4, furnitureCoveragePct: 5,
    userHeightCm: 175, playMode: 'mr-freeroam', passthroughMode: 'passthrough-depth',
    roomLux: 400, uiLuminanceNits: 220, targetHz: 90 },
] as const satisfies readonly (MrDesignInput & { id: string; name: string })[]

const movementBufferM = { stationary: 0, roomscale: 0.05, 'mr-freeroam': 0.15 }
const reachFactor = { stationary: 0.6, roomscale: 0.75, 'mr-freeroam': 1 }
const cautionSideM = { stationary: 1.2, roomscale: 1.5, 'mr-freeroam': 2 }
const passthroughCostsMs = { off: 0, 'color-passthrough': 1.4, 'passthrough-depth': 2.8 }
const compositorReserveMs = 1.2
const scenePermission = 'com.oculus.permission.USE_SCENE'

export function normalizeMrDesignInput(input: MrDesignInput): MrDesignInput {
  function bounded(key: keyof typeof MR_LIMITS) {
    const [min, max] = MR_LIMITS[key]
    return Number.isFinite(input[key]) ? clamp(input[key], min, max) : min
  }
  const hz = Number.isFinite(input.targetHz) ? clamp(input.targetHz, 72, 120) : MR_REFRESH_RATES[0]
  return {
    roomWidthM: bounded('roomWidthM'), roomDepthM: bounded('roomDepthM'),
    furnitureCoveragePct: bounded('furnitureCoveragePct'), userHeightCm: bounded('userHeightCm'),
    playMode: Object.hasOwn(movementBufferM, input.playMode) ? input.playMode : 'stationary',
    passthroughMode: Object.hasOwn(passthroughCostsMs, input.passthroughMode) ? input.passthroughMode : 'off',
    roomLux: bounded('roomLux'), uiLuminanceNits: bounded('uiLuminanceNits'),
    targetHz: MR_REFRESH_RATES.reduce((nearest, rate) =>
      Math.abs(hz - rate) < Math.abs(hz - nearest) ? rate : nearest),
  }
}

export function evaluateMrDesign(input: MrDesignInput): MrDesignResult {
  const { roomWidthM, roomDepthM, furnitureCoveragePct, userHeightCm, playMode,
    passthroughMode, roomLux, uiLuminanceNits, targetHz } = normalizeMrDesignInput(input)
  const grossAreaM2 = roomWidthM * roomDepthM
  const clearFraction = 1 - furnitureCoveragePct / 100
  const usableAreaM2 = grossAreaM2 * clearFraction
  const armReachM = userHeightCm * 0.45 / 100
  const recommendedGuardianMarginM = Math.max(0.45, armReachM * reachFactor[playMode] + movementBufferM[playMode])
  // Model furniture as a band around a centered, proportionally scaled clear rectangle.
  const clearScale = Math.sqrt(clearFraction)
  const safeInnerWidthM = Math.max(0, roomWidthM * clearScale - 2 * recommendedGuardianMarginM)
  const safeInnerDepthM = Math.max(0, roomDepthM * clearScale - 2 * recommendedGuardianMarginM)
  const passthroughGpuMs = passthroughCostsMs[passthroughMode]
  const remainingAppBudgetMs = 1000 / targetHz - passthroughGpuMs - compositorReserveMs
  // Lambertian background with 25% reflectance, or an assumed 10 cd/m² virtual background.
  const backgroundNits = passthroughMode === 'off' ? 10 : roomLux * 0.25 / Math.PI
  const uiContrastRatio = Math.max(1, uiLuminanceNits / backgroundNits)
  const shortestSideM = Math.min(safeInnerWidthM, safeInnerDepthM)
  const freeRoamWithoutPassthrough = playMode === 'mr-freeroam' && passthroughMode === 'off'
  const unsafe = shortestSideM < 1 || remainingAppBudgetMs < 4.5 || uiContrastRatio < 3 || freeRoamWithoutPassthrough
  const caution = shortestSideM < cautionSideM[playMode] || remainingAppBudgetMs < 6 || uiContrastRatio < 4.5
  const status = unsafe ? 'unsafe' : caution ? 'caution' : 'safe'
  const advice = ['使用前に実際の家具・頭上の障害物を確認し、使用機器の手順で境界を設定してください。']
  if (shortestSideM < cautionSideM[playMode]) {
    advice.push('家具を移動して両方向の動線を確保してください。移動範囲を確保できない場合は定位置モードを再評価してください。')
  }
  if (playMode !== 'stationary') {
    advice.push('移動プレイでは、障害物のない実測寸法が機器の推奨を満たすことを確認してください。Meta Quest の Roomscale は 2 × 2 m が目安です。')
  }
  if (playMode === 'stationary' && shortestSideM < 2 * armReachM) {
    advice.push('定位置では中央でコントローラーを持って腕を伸ばし、全方向で家具や壁までの距離を確認してください。')
  }
  if (freeRoamWithoutPassthrough) {
    advice.push('Free-Roam ではパススルーを有効にし、移動前に表示とトラッキングの状態を確認してください。')
  }
  if (remainingAppBudgetMs < 6) {
    advice.push('目標リフレッシュレートを下げるか、深度が不要な場面をカラーパススルーに切り替え、実機で GPU 時間を測定してください。')
  }
  if (uiContrastRatio < 4.5) {
    advice.push('文字の背後に不透明な暗色パネルを敷き、実際の照明で読みやすさを確認してください。')
  }
  return {
    grossAreaM2, usableAreaM2, armReachM, recommendedGuardianMarginM, safeInnerWidthM, safeInnerDepthM,
    passthroughGpuMs, remainingAppBudgetMs, uiContrastRatio, status, advice,
  }
}

export function generateMrSetupCode(engine: Engine, input: MrDesignInput): GeneratedFile & { permissions: string[] } {
  const settings = normalizeMrDesignInput(input)
  const { recommendedGuardianMarginM, safeInnerWidthM, safeInnerDepthM, remainingAppBudgetMs } = evaluateMrDesign(settings)
  const { playMode, passthroughMode, targetHz } = settings
  const passthrough = passthroughMode !== 'off'
  const depth = passthroughMode === 'passthrough-depth'
  const notes = [
    `設計値: ${playMode} / ${passthroughMode} / ${targetHz} Hz / GPU ${remainingAppBudgetMs.toFixed(2)} ms`,
    `安全領域の概算: ${safeInnerWidthM.toFixed(2)} × ${safeInnerDepthM.toFixed(2)} m、片側マージン ${recommendedGuardianMarginM.toFixed(2)} m`,
    '使用機器の境界設定と実際の障害物を確認してください。',
  ]
  const header = (prefix: string) => notes.map(note => prefix + ' ' + note).join('\n')
  const depthPermissions = depth ? [scenePermission] : []
  switch (engine) {
    case 'unity': return {
      filename: 'MrPassthroughSetup.cs', language: 'csharp', permissions: depthPermissions,
      content: `${header('//')}
// Meta XR Core SDK と OpenXR を設定し、OVRCameraRig のあるシーンに追加します。
${passthrough ? '// Passthrough Support を有効にし、レイヤーを Reconstructed に設定します。\n// XR カメラを透明な単色でクリアし、Skybox を外します。\n' : ''}${depth ? `// Meta Quest: Occlusion を有効にし、Vulkan と Multiview を選択します。
// OVRManager で Scene Support を Required にし、起動時に Scene 権限 (${scenePermission}) を要求します。
// 遮蔽対象に EnvironmentDepth/OcclusionLit などの対応シェーダーを設定します。
using Meta.XR.EnvironmentDepth;
` : ''}using UnityEngine;

public sealed class MrPassthroughSetup : MonoBehaviour
{
    [SerializeField] private OVRManager manager;
    [SerializeField] private OVRPassthroughLayer layer;
${depth ? '    [SerializeField] private EnvironmentDepthManager depthManager;\n' : ''}
    private void Start()
    {
        if (manager == null || layer == null)
        {
            Debug.LogError("Assign OVRManager and OVRPassthroughLayer in the Inspector.");
            return;
        }

        manager.isInsightPassthroughEnabled = ${passthrough};
        layer.overlayType = OVROverlay.OverlayType.Underlay;
        layer.hidden = ${!passthrough};
${depth ? `
        if (depthManager != null)
        {
            depthManager.OcclusionShadersMode = OcclusionShadersMode.HardOcclusion;
            depthManager.enabled = EnvironmentDepthManager.IsSupported;
        }
` : ''}    }
}
`,
    }
    case 'unreal': return {
      filename: 'DefaultEngine.MrPassthrough.snippet.ini', language: 'ini', permissions: depthPermissions,
      content: `${header(';')}
; Meta XR Plugin を有効にし、XR API に Epic Native OpenXR を選択します。
; 以下を Config/DefaultEngine.ini の該当セクションへマージします。
${passthrough ? `; UE 5.5+。背景を透明にし、BeginPlay で Initialize Persistent Passthrough を呼びます。
; C++ では UOculusXRPassthroughSubsystem::InitializePersistentPassthrough を使用します。
; レイヤーは Reconstructed / Underlay に設定します。
${depth ? `; Scene Support を有効にし、${scenePermission} を実行時に要求します。
; 承認後に SetXROcclusionsMode を HardOcclusions に設定します。
` : ''}[/Script/Engine.RendererSettings]
r.PostProcessing.PropagateAlpha=True

` : ''}[/Script/OculusXRHMD.OculusXRHMDRuntimeSettings]
XrApi=NativeOpenXR
bInsightPassthroughEnabled=${passthrough ? 'True' : 'False'}
${depth ? 'bSceneSupportEnabled=True\n' : ''}`,
    }
    case 'godot': return {
      filename: 'mr_passthrough.gd', language: 'gdscript', permissions: depthPermissions,
      content: `${header('#')}
# Godot 4.3+。Project Settings で OpenXR を有効にし、XR シーンのルートに追加します。
${passthrough ? '# WorldEnvironment の背景色を透明に設定します。Quest では OpenXR Vendors を設定します。\n' : ''}${depth ? `# 対応する OpenXR Vendors を導入し、Meta の Environment Depth 拡張を有効にします。
# XRCamera3D に OpenXRMetaEnvironmentDepth を追加し、${scenePermission} を許可します。
` : ''}extends Node

func _ready() -> void:
    var xr := XRServer.find_interface("OpenXR")
    if xr == null or not xr.is_initialized():
        push_warning("OpenXR is unavailable.")
        return

    DisplayServer.window_set_vsync_mode(DisplayServer.VSYNC_DISABLED)
    var viewport := get_viewport()
    viewport.use_xr = true
    var mode := XRInterface.${passthrough ? 'XR_ENV_BLEND_MODE_ALPHA_BLEND' : 'XR_ENV_BLEND_MODE_OPAQUE'}
    if mode not in xr.get_supported_environment_blend_modes() or not xr.set_environment_blend_mode(mode):
        push_warning("The requested OpenXR blend mode is unavailable.")
        viewport.transparent_bg = false
        return

    viewport.transparent_bg = ${passthrough}
`,
    }
    case 'webxr': return {
      filename: 'mr-session.ts', language: 'typescript', permissions: ['xr-spatial-tracking'],
      content: `${header('//')}
// npm install --save-dev @types/webxr
// HTTPS (または localhost) から配信し、ボタンのクリックから呼び出します。
// Permissions-Policy: xr-spatial-tracking=(self)
${depth ? '// 深度が必須のため、非対応環境では起動に失敗します。対応端末で描画ループに深度処理を追加します。\n' : ''}
export async function startXrSession(gl: WebGLRenderingContext | WebGL2RenderingContext) {
  const xr = navigator.xr;
  if (!xr) throw new Error("WebXR is unavailable");

  const options = {
    requiredFeatures: ["${playMode === 'stationary' ? 'local-floor' : 'bounded-floor'}"${depth ? ', "depth-sensing"' : ''}],
${depth ? `    depthSensing: {
      usagePreference: ["gpu-optimized" as const],
      dataFormatPreference: ["float32" as const, "luminance-alpha" as const],
    },
` : ''}  };
  const session = await xr.requestSession("${passthrough ? 'immersive-ar' : 'immersive-vr'}", options);

  try {
    await gl.makeXRCompatible();
    session.updateRenderState({ baseLayer: new XRWebGLLayer(session, gl, { alpha: ${passthrough} }) });
    const space = await session.requestReferenceSpace("${playMode === 'stationary' ? 'local-floor' : 'bounded-floor'}");
    return { session, space };
  } catch (error) {
    await session.end().catch(() => {});
    throw error;
  }
}
`,
    }
  }
}
