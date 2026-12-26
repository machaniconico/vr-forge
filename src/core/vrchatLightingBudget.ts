import type { GeneratedFile } from './generators'
import { TEXTURE_FORMATS } from './textureBudget'
import { unityPackageStem } from './unityPackage'

export const ATLAS_SIZES = [512, 1024, 2048, 4096] as const
export const PROBE_SIZES = [128, 256, 512] as const
export const COMPRESSION = ['none', 'low', 'normal', 'high'] as const
export interface LightingBudgetInput {
  worldName: string
  targetPlatform: 'quest' | 'pc'
  lightmapResolution: typeof ATLAS_SIZES[number]
  lightmapCount: number
  directionalMode: 'non-directional' | 'directional'
  compression: typeof COMPRESSION[number]
  bakedLights: number
  realtimeLights: number
  realtimeShadowLights: number
  shadowResolution: typeof ATLAS_SIZES[number]
  reflectionProbes: number
  reflectionProbeSize: typeof PROBE_SIZES[number]
  audioLinkEnabled: boolean
  audioLinkReceivers: number
  postProcessingBloom: boolean
}

const room: LightingBudgetInput = {
  worldName: 'MyRoom', targetPlatform: 'quest', lightmapResolution: 1024, lightmapCount: 4,
  directionalMode: 'non-directional', compression: 'normal', bakedLights: 8, realtimeLights: 1,
  realtimeShadowLights: 0, shadowResolution: 512, reflectionProbes: 1, reflectionProbeSize: 128,
  audioLinkEnabled: false, audioLinkReceivers: 0, postProcessingBloom: false,
}
export const LIGHTING_PRESETS: readonly (LightingBudgetInput & { id: string; name: string })[] = [
  { ...room, id: 'room', name: 'Quest 軽量マイルーム 72Hz' },
  { ...room, id: 'event', name: 'Quest イベント会場・AudioLink', worldName: 'EventHall',
    lightmapResolution: 2048, lightmapCount: 8, bakedLights: 32, realtimeLights: 4,
    realtimeShadowLights: 1, shadowResolution: 1024, reflectionProbes: 4,
    audioLinkEnabled: true, audioLinkReceivers: 32 },
  { ...room, id: 'photo', name: 'PC 高精細フォトワールド', worldName: 'PhotoWorld', targetPlatform: 'pc',
    lightmapResolution: 4096, directionalMode: 'directional', bakedLights: 64, realtimeLights: 6,
    realtimeShadowLights: 2, shadowResolution: 2048, reflectionProbes: 8, reflectionProbeSize: 512,
    postProcessingBloom: true },
]

export const COUNT_LIMITS = {
  lightmapCount: [1, 32], bakedLights: [0, 128], realtimeLights: [0, 16],
  realtimeShadowLights: [0, 8], reflectionProbes: [0, 16], audioLinkReceivers: [0, 64],
} as const

export function normalizeLightingInput(v: LightingBudgetInput): LightingBudgetInput {
  function count(key: keyof typeof COUNT_LIMITS) {
    const [min, max] = COUNT_LIMITS[key]
    return Number.isFinite(v[key]) ? Math.max(min, Math.min(max, Math.trunc(v[key]))) : min
  }
  return {
    worldName: typeof v.worldName === 'string' ? v.worldName : '',
    targetPlatform: v.targetPlatform === 'pc' ? 'pc' : 'quest',
    lightmapResolution: ATLAS_SIZES.includes(v.lightmapResolution) ? v.lightmapResolution : 1024,
    lightmapCount: count('lightmapCount'),
    directionalMode: v.directionalMode === 'directional' ? 'directional' : 'non-directional',
    compression: COMPRESSION.includes(v.compression) ? v.compression : 'normal',
    bakedLights: count('bakedLights'), realtimeLights: count('realtimeLights'),
    realtimeShadowLights: count('realtimeShadowLights'),
    shadowResolution: ATLAS_SIZES.includes(v.shadowResolution) ? v.shadowResolution : 512,
    reflectionProbes: count('reflectionProbes'),
    reflectionProbeSize: PROBE_SIZES.includes(v.reflectionProbeSize) ? v.reflectionProbeSize : 128,
    audioLinkEnabled: v.audioLinkEnabled === true, audioLinkReceivers: count('audioLinkReceivers'),
    postProcessingBloom: v.postProcessingBloom === true,
  }
}

const budgets = {
  quest: { hz: 72, lightmapMiB: 48, downloadMiB: 20, shadowLights: 1 },
  pc: { hz: 90, lightmapMiB: 256, downloadMiB: null, shadowLights: 3 },
}
// Compression strength models a format choice, independent of Unity's encoder quality.
const formats = {
  quest: { none: TEXTURE_FORMATS.rgba8, low: TEXTURE_FORMATS['astc-4x4'],
    normal: TEXTURE_FORMATS.etc2, high: TEXTURE_FORMATS['astc-8x8'] },
  pc: { none: TEXTURE_FORMATS.rgba16f, low: { label: 'BC6H', bpp: 8 },
    normal: { label: 'BC6H', bpp: 8 }, high: { label: 'dLDR / BC1', bpp: TEXTURE_FORMATS.bc1.bpp } },
}
export const lightingStatus = { ok: '適合', warn: '注意', critical: '予算超過' }
export const drawAssumption = '追加描画はリアルタイム光源ごとに受光物 8 個、影ごとに投影物 6 個、Bloom に 2 パスを仮定。'

export function evaluateLightingBudget(input: LightingBudgetInput) {
  const v = normalizeLightingInput(input)
  const quest = v.targetPlatform === 'quest'
  const budget = budgets[v.targetPlatform]
  const frameBudgetMs = 1000 / budget.hz
  const format = formats[v.targetPlatform][v.compression]
  const textureCount = v.lightmapCount * (v.directionalMode === 'directional' ? 2 : 1)
  const mib = 1024 ** 2
  const lightmapVramMiB = textureCount * v.lightmapResolution ** 2 * format.bpp / 8 * 4 / 3 / mib
  const downloadRatio = v.compression === 'none' ? 0.35 : 0.8
  const estimatedDownloadMiB = lightmapVramMiB * downloadRatio
  const probeBytes = v.compression === 'none' ? 8 : 1
  const reflectionProbeVramMiB = v.reflectionProbes * 6 * v.reflectionProbeSize ** 2 * probeBytes * 4 / 3 / mib
  const shadowMapVramMiB = v.realtimeShadowLights * v.shadowResolution ** 2 * 2 / mib
  const totalVramMiB = lightmapVramMiB + reflectionProbeVramMiB + shadowMapVramMiB

  // Shadow lights are a subset. Preserve their cost even for inconsistent imported counts.
  const realtime = Math.max(v.realtimeLights, v.realtimeShadowLights)
  const estimatedDrawCalls = realtime * 8 + v.realtimeShadowLights * 6 + (v.postProcessingBloom ? 2 : 0)
  // Planning coefficients in ms, not hardware measurements. Baked lights have no per-light pass.
  const gpu = {
    realtimeMs: realtime * (quest ? 0.65 : 0.22),
    shadowMs: v.realtimeShadowLights * (0.4 + (v.shadowResolution / 1024) ** 2) * (quest ? 1 : 0.25),
    reflectionMs: v.reflectionProbes * (quest ? 0.12 : 0.04),
    audioLinkMs: v.audioLinkEnabled ? (0.25 + v.audioLinkReceivers * 0.08) * (quest ? 1 : 0.35) : 0,
    bloomMs: v.postProcessingBloom ? (quest ? 2.5 : 0.45) : 0,
  }
  const estimatedGpuMs = Object.values(gpu).reduce((sum, ms) => sum + ms, 0)
  const recommendations: string[] = []
  const platform = quest ? 'Quest' : 'PC'
  if (lightmapVramMiB > budget.lightmapMiB)
    recommendations.push(`${platform} の ${budget.lightmapMiB} MiB 以内に収めるため、アトラスの解像度か枚数を下げて再ベイクしてください。`)
  if (budget.downloadMiB && estimatedDownloadMiB > budget.downloadMiB)
    recommendations.push('Quest のダウンロード目標 20 MiB を超えています。不要な UV 領域を詰め、枚数を減らしてください。')
  if (v.realtimeShadowLights > budget.shadowLights)
    recommendations.push(`${platform} の影付きライトは ${budget.shadowLights} 灯以下に絞り、固定光源をベイクしてください。`)
  if (estimatedGpuMs > frameBudgetMs)
    recommendations.push('照明だけでフレーム予算を超えています。影の解像度を下げ、リアルタイム光源の範囲を絞ってください。')
  const over = recommendations.length > 0
  if (v.realtimeShadowLights > v.realtimeLights) recommendations.push('影付きライトを含めてリアルタイム灯数を入力してください。現在は影付き灯数で試算しています。')
  if (quest && v.postProcessingBloom) recommendations.push('Quest では Bloom を無効にし、発光表現をテクスチャに焼き込んでください。')
  if (estimatedGpuMs >= frameBudgetMs * 0.5)
    recommendations.push('照明がフレーム予算の半分以上です。光源の重なりを減らし、アバター描画の余力を確保してください。')
  if (v.audioLinkEnabled && v.audioLinkReceivers > (quest ? 16 : 48))
    recommendations.push('AudioLink の受信対象を主要な演出に限定し、遠景の反応を止めてください。')
  if (lightmapVramMiB >= budget.lightmapMiB * 0.8 || (budget.downloadMiB && estimatedDownloadMiB >= budget.downloadMiB * 0.8))
    recommendations.push(v.directionalMode === 'directional' ? '非指向性に切り替えるとライトマップ容量を半減できます。' : '背景の Scale In Lightmap を下げ、容量に余裕を持たせてください。')
  const status: keyof typeof lightingStatus = over ? 'critical' : recommendations.length ? 'warn' : 'ok'
  recommendations.push('実機で GPU 時間を計測し、Frame Debugger で追加描画を確認してください。')
  return { budget, frameBudgetMs, format: format.label, textureCount, lightmapVramMiB, downloadRatio,
    estimatedDownloadMiB, reflectionProbeVramMiB, shadowMapVramMiB, totalVramMiB, estimatedDrawCalls,
    gpu, estimatedGpuMs, status, recommendations }
}

export type LightingReport = ReturnType<typeof evaluateLightingBudget>

export function lightingRows(r: LightingReport) {
  const ms = (n: number) => n.toFixed(2) + ' ms'
  return [
    [`ライトマップ（${r.format}）`, `${r.textureCount} 枚`],
    ['推定ダウンロード', r.estimatedDownloadMiB.toFixed(2) + (r.budget.downloadMiB ? ' / ' + r.budget.downloadMiB : '') + ' MiB'],
    ['反射プローブ', r.reflectionProbeVramMiB.toFixed(2) + ' MiB'],
    ['シャドウマップ', r.shadowMapVramMiB.toFixed(2) + ' MiB'],
    ['推定追加ドローコール', String(r.estimatedDrawCalls)],
    ['リアルタイム光源', ms(r.gpu.realtimeMs)], ['影の描画', ms(r.gpu.shadowMs)],
    ['反射', ms(r.gpu.reflectionMs)], ['AudioLink', ms(r.gpu.audioLinkMs)], ['Bloom', ms(r.gpu.bloomMs)],
    ['照明以外に使える時間', ms(r.frameBudgetMs - r.estimatedGpuMs)],
  ]
}

export function generateLightingUnityBundle(input: LightingBudgetInput, report: LightingReport): GeneratedFile[] {
  const v = normalizeLightingInput(input)
  const stem = unityPackageStem(v.worldName, 'WorldLighting')
  const mode = v.directionalMode === 'directional' ? 'CombinedDirectional' : 'NonDirectional'
  const quality = { none: 'None', low: 'HighQuality', normal: 'NormalQuality', high: 'LowQuality' }[v.compression]
  const shadows = { 512: 'Low', 1024: 'Medium', 2048: 'High', 4096: 'VeryHigh' }[v.shadowResolution]
  const script = `#if UNITY_EDITOR
using UnityEditor;
using UnityEngine;

public static class ${stem}_LightingSetupEditor
{
    [MenuItem("VRForge/Lighting/${stem}/Apply")]
    public static void Apply()
    {
        if (EditorApplication.isPlayingOrWillChangePlaymode || Lightmapping.isRunning)
        {
            Debug.LogWarning("再生とベイクを停止してください。");
            return;
        }
        const int maxAtlasSize = ${v.lightmapResolution};
        const LightmapsMode lightmapsMode = LightmapsMode.${mode};
#if UNITY_2022_2_OR_NEWER
        if (!Lightmapping.TryGetLightingSettings(out var settings))
        {
            settings = new LightingSettings();
            AssetDatabase.CreateAsset(settings, AssetDatabase.GenerateUniqueAssetPath("Assets/${stem}.lighting"));
            Lightmapping.lightingSettings = settings;
        }
        Undo.RecordObject(settings, "VRForge Lighting");
        settings.lightmapMaxSize = maxAtlasSize;
        settings.directionalityMode = lightmapsMode;
        settings.lightmapCompression = LightmapCompression.${quality};
        EditorUtility.SetDirty(settings);
#else
        LightmapEditorSettings.maxAtlasSize = maxAtlasSize;
        LightmapSettings.lightmapsMode = lightmapsMode;
        LightmapEditorSettings.textureCompression = ${v.compression !== 'none'};
#endif
        QualitySettings.shadowResolution = ShadowResolution.${shadows};${v.targetPlatform === 'quest' ? `
        int shadowLights = 0;
        foreach (var light in Object.FindObjectsOfType<Light>())
            if (light.isActiveAndEnabled && light.lightmapBakeType != LightmapBakeType.Baked && light.shadows != LightShadows.None)
                shadowLights++;
        if (shadowLights > 1 || ${v.realtimeShadowLights} > 1)
            Debug.LogWarning("Quest のリアルタイム影は 1 灯以下を推奨します。");` : ''}
        Debug.Log("照明設定を適用しました。シーンを保存して再ベイクしてください。");
    }
}
#endif
`
  const r = report
  const name = v.worldName.trim().replace(/\s+/g, ' ').replace(/[\\`*_[\]<>]/g, '\\$&') || stem
  const markdown = `# ${name} のライティング予算

${v.targetPlatform === 'quest' ? 'Quest' : 'PC'} / ${r.budget.hz} Hz / ${lightingStatus[r.status]}

- アトラス ${v.lightmapResolution} px × ${v.lightmapCount} 枚（${mode}、圧縮 ${v.compression}）
- ベイク ${v.bakedLights} 灯、リアルタイム ${v.realtimeLights} 灯、影 ${v.realtimeShadowLights} / ${r.budget.shadowLights} 灯（${v.shadowResolution} px）
- 反射プローブ ${v.reflectionProbes} 個（${v.reflectionProbeSize} px）、AudioLink ${v.audioLinkEnabled ? v.audioLinkReceivers + ' 受信' : '無効'}、Bloom ${v.postProcessingBloom ? '有効' : '無効'}
- ライトマップ VRAM ${r.lightmapVramMiB.toFixed(2)} / ${r.budget.lightmapMiB} MiB
- 合計ライティング VRAM ${r.totalVramMiB.toFixed(2)} MiB
- 推定 GPU 負荷 ${r.estimatedGpuMs.toFixed(2)} / ${r.frameBudgetMs.toFixed(2)} ms

| 内訳 | 推定値 |
| --- | ---: |
${lightingRows(r).map(([label, value]) => `| ${label} | ${value} |`).join('\n')}

ミップ込みで 4/3 倍、配信容量はライトマップの ${r.downloadRatio * 100}% と仮定。影は 1 灯につき深度 16 bit の 1 面。GPU 負荷は照明分のみの概算です。${drawAssumption}

## 確認リスト

${r.recommendations.map(tip => '- [ ] ' + tip).join('\n')}
- [ ] Editor フォルダーのスクリプトを VRForge/Lighting/${stem}/Apply から実行し、再ベイクする。
- [ ] 圧縮強度を Unity の品質に換算しているため、ビルド後の形式と影の実解像度を確認する。
`
  return [
    { filename: stem + '_LightingSetupEditor.cs', language: 'csharp', content: script },
    { filename: stem + '_LightingBudget.md', language: 'markdown', content: markdown },
    { filename: stem + '_LightingBudget.json', language: 'json', content: JSON.stringify({ input: v, report }, null, 2) },
  ]
}
