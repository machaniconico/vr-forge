import { describe, expect, it } from 'vitest'
import { evaluateMrDesign, generateMrSetupCode, MR_LIMITS, MR_PRESETS, normalizeMrDesignInput } from '../mrDesign'
import type { MrDesignInput } from '../mrDesign'

const [stationary, roomscale, freeRoam] = MR_PRESETS
const scenePermission = 'com.oculus.permission.USE_SCENE'

describe('evaluateMrDesign', () => {
  it.each([
    { preset: stationary, width: 2, depth: 2, status: 'caution' },
    { preset: roomscale, width: 3.2, depth: 2.6, status: 'caution' },
    { preset: freeRoam, width: 4.5, depth: 4, status: 'safe' },
  ])('$preset.name has consistent estimates', ({ preset, width, depth, status }) => {
    const result = evaluateMrDesign(preset)
    expect(result.grossAreaM2).toBeCloseTo(width * depth)
    expect(result.usableAreaM2).toBeCloseTo(width * depth * (1 - preset.furnitureCoveragePct / 100))
    expect(result.armReachM).toBeCloseTo(preset.userHeightCm * 0.45 / 100)
    expect(result.recommendedGuardianMarginM).toBeGreaterThanOrEqual(0.45)
    expect(result.safeInnerWidthM).toBeLessThanOrEqual(width - 2 * result.recommendedGuardianMarginM)
    expect(result.safeInnerDepthM).toBeLessThanOrEqual(depth - 2 * result.recommendedGuardianMarginM)
    expect(result.status).toBe(status)
    expect(result.advice.length).toBeGreaterThan(0)
  })

  it('marks a 1.2 m square room unsafe and clamps a collapsed inner area to zero', () => {
    const narrow = { ...freeRoam, roomWidthM: 1.2, roomDepthM: 1.2 }
    expect(evaluateMrDesign(narrow)).toMatchObject({ safeInnerWidthM: 0, safeInnerDepthM: 0, status: 'unsafe' })
    expect(evaluateMrDesign({ ...freeRoam, roomWidthM: 1.2 }).status).toBe('unsafe')
  })

  it('adds GPU cost for environment depth and flags a budget below 4.5 ms', () => {
    const input = { ...freeRoam, targetHz: 120 } as const
    const off = evaluateMrDesign({ ...input, passthroughMode: 'off' })
    const color = evaluateMrDesign({ ...input, passthroughMode: 'color-passthrough' })
    const depth = evaluateMrDesign(input)
    expect(off.passthroughGpuMs).toBe(0)
    expect(color.passthroughGpuMs).toBe(1.4)
    expect(depth.passthroughGpuMs).toBe(2.8)
    expect(depth.remainingAppBudgetMs).toBeCloseTo(1000 / 120 - 2.8 - 1.2)
    expect(color.remainingAppBudgetMs - depth.remainingAppBudgetMs).toBeCloseTo(1.4)
    expect(color.status).toBe('caution')
    expect(depth.status).toBe('unsafe')
  })

  it('reduces bright UI contrast as room illuminance rises in passthrough', () => {
    const low = evaluateMrDesign({ ...freeRoam, roomLux: 50 })
    const high = evaluateMrDesign({ ...freeRoam, roomLux: 1000 })
    expect(high.uiContrastRatio).toBeLessThan(low.uiContrastRatio)
    expect(high.uiContrastRatio).toBeLessThan(3)
    expect(high.status).toBe('unsafe')
    expect(high.advice).toContainEqual(expect.stringContaining('不透明'))
  })

  it('clamps NaN, infinity, negative and above-limit values before calculations', () => {
    const input: MrDesignInput = {
      ...stationary, roomWidthM: NaN, roomDepthM: -5, furnitureCoveragePct: -1,
      userHeightCm: Infinity, roomLux: 2000, uiLuminanceNits: -Infinity, targetHz: NaN as MrDesignInput['targetHz'],
    }
    const normalized = normalizeMrDesignInput(input)
    expect(normalized).toMatchObject({
      roomWidthM: 1.2, roomDepthM: 1.2, furnitureCoveragePct: 0, userHeightCm: 140,
      roomLux: 1000, uiLuminanceNits: 50, targetHz: 72,
    })
    expect(evaluateMrDesign(input)).toEqual(evaluateMrDesign(normalized))
    expect(evaluateMrDesign(input).status).toBe('unsafe')
    for (const [key, [, max]] of Object.entries(MR_LIMITS)) {
      expect(normalizeMrDesignInput({ ...stationary, [key]: max + 1 })).toHaveProperty(key, max)
    }
    expect(normalizeMrDesignInput({ ...stationary, targetHz: Infinity as MrDesignInput['targetHz'] }).targetHz).toBe(72)
  })
})

describe('generateMrSetupCode', () => {
  it('enables Godot XR before checking blend mode and disables VSync', () => {
    const content = generateMrSetupCode('godot', MR_PRESETS[0]).content
    expect(content).toContain('VSYNC_DISABLED')
    expect(content).toContain('use_xr = true')
    expect(content).toContain('set_environment_blend_mode')
    expect(content.indexOf('use_xr = true')).toBeLessThan(content.indexOf('set_environment_blend_mode'))
  })

  it.each([
    ['unity', 'MrPassthroughSetup.cs', 'csharp', ['OVRManager', 'OVRPassthroughLayer', 'EnvironmentDepthManager'], scenePermission],
    ['unreal', 'DefaultEngine.MrPassthrough.snippet.ini', 'ini', ['OpenXR', 'bInsightPassthroughEnabled=True', 'HardOcclusions'], scenePermission],
    ['godot', 'mr_passthrough.gd', 'gdscript', ['XRInterface.XR_ENV_BLEND_MODE_ALPHA_BLEND', 'transparent_bg = true', 'OpenXRMetaEnvironmentDepth'], scenePermission],
    ['webxr', 'mr-session.ts', 'typescript', ['immersive-ar', 'depth-sensing', 'depthSensing', 'bounded-floor'], 'xr-spatial-tracking'],
  ] as const)('exports a depth setup for %s', (engine, filename, language, keywords, permission) => {
    const file = generateMrSetupCode(engine, freeRoam)
    expect(file).toMatchObject({ filename, language, permissions: [permission] })
    for (const keyword of keywords) expect(file.content).toContain(keyword)
    expect(file.content).toContain(permission)
    expect(file.content).toContain('90 Hz')
  })

  it.each([
    ['unity', 'isInsightPassthroughEnabled = false'],
    ['unreal', 'bInsightPassthroughEnabled=False'],
    ['godot', 'XR_ENV_BLEND_MODE_OPAQUE'],
    ['webxr', 'immersive-vr'],
  ] as const)('reflects off mode in %s without requesting scene data', (engine, keyword) => {
    const file = generateMrSetupCode(engine, { ...stationary, passthroughMode: 'off' })
    expect(file.content).toContain(keyword)
    expect(file.permissions).toEqual(engine === 'webxr' ? ['xr-spatial-tracking'] : [])
    expect(file.content).not.toContain(scenePermission)
  })

  it('keeps WebXR color mode usable without requiring depth sensing', () => {
    const file = generateMrSetupCode('webxr', stationary)
    expect(file.content).toContain('immersive-ar')
    expect(file.content).toContain('local-floor')
    expect(file.content).not.toContain('depth-sensing')
    expect(file.permissions).toEqual(['xr-spatial-tracking'])
  })
})
