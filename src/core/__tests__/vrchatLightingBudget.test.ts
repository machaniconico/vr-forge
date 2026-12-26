import { describe, expect, it } from 'vitest'
import { buildUnityDeployFiles, unityEntry } from '../unityDirectDeploy'
import { buildUnityPackage, unityPackageStem } from '../unityPackage'
import {
  evaluateLightingBudget, generateLightingUnityBundle, LIGHTING_PRESETS, lightingRows, normalizeLightingInput,
  type LightingBudgetInput,
} from '../vrchatLightingBudget'

const base = normalizeLightingInput(LIGHTING_PRESETS[0])
const evaluate = (patch: Partial<LightingBudgetInput> = {}) => evaluateLightingBudget({ ...base, ...patch })

describe('VRChat lighting budgets', () => {
  it('uses platform-specific limits and leaves PC downloads uncapped', () => {
    expect(evaluate().status).toBe('ok')
    expect(evaluate().budget).toEqual({ hz: 72, lightmapMiB: 48, downloadMiB: 20, shadowLights: 1 })
    expect(evaluate().frameBudgetMs).toBeCloseTo(13.89)
    const pc = evaluate({ targetPlatform: 'pc', lightmapResolution: 4096, lightmapCount: 12 })
    expect(pc.budget).toEqual({ hz: 90, lightmapMiB: 256, downloadMiB: null, shadowLights: 3 })
    expect(pc.frameBudgetMs).toBeCloseTo(11.11)
    expect(pc.lightmapVramMiB).toBe(256)
    expect(pc.status).toBe('warn')
    expect(evaluate({ targetPlatform: 'pc', lightmapResolution: 4096, lightmapCount: 13 }).status).toBe('critical')
  })

  it('detects Quest download overflow separately from memory', () => {
    const report = evaluate({ lightmapResolution: 2048, lightmapCount: 10 })
    expect(report.lightmapVramMiB).toBeLessThan(48)
    expect(report.estimatedDownloadMiB).toBeGreaterThan(20)
    expect(report.status).toBe('critical')
    expect(report.recommendations[0]).toContain('ダウンロード')
    expect(evaluate({ lightmapResolution: 4096, compression: 'none' }).recommendations[0]).toContain('48 MiB')
  })

  it('counts both directional textures with mipmaps and platform format ratios', () => {
    expect(evaluate({ compression: 'none' }).lightmapVramMiB).toBeCloseTo(4 * 4 * 4 / 3)
    expect(evaluate({ targetPlatform: 'pc', compression: 'none' }).lightmapVramMiB).toBeCloseTo(4 * 8 * 4 / 3)
    expect(evaluate().lightmapVramMiB).toBeCloseTo(4 * 0.5 * 4 / 3)
    const directional = evaluate({ directionalMode: 'directional' })
    expect(directional.textureCount).toBe(8)
    expect(directional.lightmapVramMiB).toBe(evaluate().lightmapVramMiB * 2)
    expect(directional.estimatedDownloadMiB).toBe(evaluate().estimatedDownloadMiB * 2)
    expect(evaluate({ compression: 'high' }).lightmapVramMiB).toBeLessThan(evaluate().lightmapVramMiB)
  })

  it('accounts for six mipmapped faces per probe and one depth map per shadow', () => {
    const settings = { reflectionProbes: 3, reflectionProbeSize: 512, realtimeShadowLights: 1, shadowResolution: 1024 } as const
    const r = evaluate(settings)
    expect(r.reflectionProbeVramMiB).toBe(3 * 6 * 0.25 * 4 / 3)
    expect(evaluate({ ...settings, compression: 'none' }).reflectionProbeVramMiB).toBe(8 * r.reflectionProbeVramMiB)
    expect(r.shadowMapVramMiB).toBe(2)
    expect(r.totalVramMiB).toBeCloseTo(r.lightmapVramMiB + 8)
    expect(r.estimatedDrawCalls).toBe(14)
    expect(lightingRows(r)).toContainEqual(['推定追加ドローコール', '14 回'])
    expect(evaluate({ bakedLights: 128 }).estimatedDrawCalls).toBe(evaluate().estimatedDrawCalls)
  })

  it.each([['quest', 1], ['pc', 3]] as const)('enforces %s shadow limits inclusively', (targetPlatform, limit) => {
    const lights = { targetPlatform, realtimeLights: 4 }
    expect(evaluate({ ...lights, realtimeShadowLights: limit }).status).toBe('ok')
    expect(evaluate({ ...lights, realtimeShadowLights: limit + 1 }).status).toBe('critical')
  })

  it('accounts for receiver count only when enabled and penalizes Quest bloom more', () => {
    const active = { audioLinkEnabled: true, audioLinkReceivers: 32 }
    expect(evaluate({ audioLinkReceivers: 64 }).estimatedGpuMs).toBe(evaluate().estimatedGpuMs)
    expect(evaluate(active).gpu.audioLinkMs).toBeGreaterThan(evaluate({ audioLinkEnabled: true }).gpu.audioLinkMs)
    expect(evaluate(active).status).toBe('warn')
    const bloom = { postProcessingBloom: true }
    expect(evaluate(bloom).gpu.bloomMs).toBeGreaterThan(evaluate({ ...bloom, targetPlatform: 'pc' }).gpu.bloomMs)
    const heavy = evaluate({ ...active, ...bloom, realtimeShadowLights: 1, shadowResolution: 4096 })
    expect(heavy.status).toBe('critical')
    expect(heavy.recommendations[0]).toContain('フレーム予算')
  })

  it('normalizes nonfinite, fractional, negative and invalid imported values', () => {
    const input = normalizeLightingInput({
      ...base, lightmapCount: NaN, realtimeLights: -1, realtimeShadowLights: 10, reflectionProbes: Infinity,
      audioLinkReceivers: 90, bakedLights: 5.9, compression: 'bad', targetPlatform: 'mobile',
      reflectionProbeSize: 10, shadowResolution: -1, lightmapResolution: Infinity, directionalMode: 'unknown',
    } as unknown as LightingBudgetInput)
    expect(input).toEqual({ ...base, lightmapCount: 1, realtimeLights: 0, realtimeShadowLights: 8,
      reflectionProbes: 0, audioLinkReceivers: 64, bakedLights: 5 })
    expect(evaluate(input).estimatedGpuMs).toBeGreaterThan(0)
    expect(normalizeLightingInput({ ...base, lightmapCount: 40, bakedLights: 129, realtimeLights: 20, reflectionProbes: 17 }))
      .toMatchObject({ lightmapCount: 32, bakedLights: 128, realtimeLights: 16, reflectionProbes: 16 })
  })
})

describe('lighting Unity bundle', () => {
  it('generates distinct safe identifiers, matching menu paths and structured reports', () => {
    const names = ['夜の街', '朝の街', '123', '9"/../危険', '🔥', '']
    const scripts = names.map(worldName => {
      const input = { ...base, worldName }
      const report = evaluate(input)
      const [script, md, json] = generateLightingUnityBundle(input, report)
      const stem = unityPackageStem(worldName, 'WorldLighting')
      expect(script.filename).toBe(stem + '_LightingSetupEditor.cs')
      expect(script.content).toMatch(/public static class [A-Za-z_][A-Za-z0-9_]*_LightingSetupEditor/)
      expect(script.content).toContain('VRForge/Lighting/' + stem)
      expect(script.content).toContain('LightmapsMode.NonDirectional')
      expect(script.content).toContain('shadowLights > 1')
      expect(md.content).toContain('- [ ]')
      expect(JSON.parse(json.content)).toEqual({ input, report })
      return script.filename
    })
    expect(new Set(scripts).size).toBe(names.length)
  })

  it('places only the script under Editor for both package and direct deployment', () => {
    const input = LIGHTING_PRESETS[2]
    const files = generateLightingUnityBundle(input, evaluateLightingBudget(input))
    expect(files[0].content).toContain('LightmapsMode.CombinedDirectional')
    expect(files[0].content).toContain('maxAtlasSize = 4096')
    expect(files[0].content).toContain('QualitySettings.shadowResolution = ShadowResolution.High')
    expect(files[0].content).toContain('LightmapCompression.NormalQuality')
    expect(files[0].content).not.toContain('Quest')
    const rootFolder = 'Assets/VRForge/Lighting/PhotoWorld'
    const entries = files.map(({ filename, content }) => ({ relativePath: filename, content }))
    const pkg = buildUnityPackage(entries.map(unityEntry), { rootFolder })
    expect(pkg.manifest.map(m => m.assetPath)).toEqual(files.map((f, i) =>
      rootFolder + (i === 0 ? '/Editor/' : '/') + f.filename))
    expect(pkg.manifest[0].importer).toBe('MonoImporter')
    expect(buildUnityDeployFiles(entries, rootFolder)[0].relativePath).toBe(pkg.manifest[0].assetPath)
  })
})
