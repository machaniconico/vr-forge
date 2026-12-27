import { describe, expect, it } from 'vitest'
import { quoteCSharp } from '../csharp'
import {
  VRCHAT_MEMORY_LIMITS, VRCHAT_MEMORY_PRESETS, evaluateVrchatMemoryBudget,
  formatMemoryReduction, generateVrchatMemoryBundle, normalizeVrchatMemoryInput,
} from '../vrchatMemoryBudget'

const base = normalizeVrchatMemoryInput(null)

describe('VRChat memory budget', () => {
  it('normalizes missing and malformed values without coercing objects to strings', () => {
    const uncoercible = { toString() { throw new Error('coerced') } }
    for (const raw of [undefined, false, NaN, Infinity, Symbol('input'), [], uncoercible]) {
      expect(normalizeVrchatMemoryInput(raw)).toEqual(base)
    }
    expect(normalizeVrchatMemoryInput({
      id: uncoercible, label: 42, assetName: uncoercible, kind: 'other', target: false,
      textures: {
        count4k: -1, count2k: NaN, count1k: Infinity, count512: 2.8, useMipmaps: 'false',
        pcFormat: uncoercible, questFormat: null,
      },
      mesh: { triangles: -Infinity, blendShapeCount: '12', compression: 1 },
      audioMb: -0.5, lightmaps: { count: null, size: '2048' }, optimize: { downscale4kTo2k: 'true' },
    })).toEqual({ ...base, textures: { ...base.textures, count512: 2 } })
    expect(normalizeVrchatMemoryInput({ assetName: '  Stage  ', audioMb: 1.25 })).toMatchObject({
      assetName: 'Stage', audioMb: 1.25,
    })
  })

  it('calculates platform block sizes, mip overhead and a separate RGBA32 reference', () => {
    const textures = { ...base.textures, count4k: 1, count512: 1, useMipmaps: false } as const
    const { before } = evaluateVrchatMemoryBudget({ ...base, textures })
    expect(before.pc.textureVramMb).toBe(16.25)
    expect(before.quest.textureVramMb).toBe((683 ** 2 + 86 ** 2) * 16 / 1024 ** 2)
    expect(before.pc.uncompressedTextureVramMb).toBe(65)
    expect(before.quest.uncompressedTextureVramMb).toBe(65)
    const mip = evaluateVrchatMemoryBudget({
      ...base, textures: { ...base.textures, count512: 1, pcFormat: 'DXT5', questFormat: 'RGBA32' },
    }).before
    expect(mip.pc.textureVramMb).toBe(349552 / 1024 ** 2)
    expect(mip.quest.textureVramMb).toBe(1398100 / 1024 ** 2)
    expect(mip.quest.textureVramMb).toBe(mip.quest.uncompressedTextureVramMb)
  })

  it('ignores avatar lightmaps and keeps RAM separate from texture and lightmap VRAM', () => {
    const input = {
      ...base, textures: { ...base.textures, count1k: 1 },
      mesh: { triangles: 1024, blendShapeCount: 10, compression: 'Off' },
      audioMb: 12, lightmaps: { count: 3, size: 2048 },
    }
    const avatar = evaluateVrchatMemoryBudget(input)
    const world = evaluateVrchatMemoryBudget({ ...input, kind: 'world' })
    for (const platform of ['pc', 'quest'] as const) {
      expect(avatar.before[platform].lightmapVramMb).toBe(0)
      expect(avatar.after[platform].lightmapVramMb).toBe(0)
      expect(avatar.before[platform].totalVramMb).toBe(avatar.before[platform].textureVramMb)
      const result = world.before[platform]
      expect(result.meshRamMb).toBe(100 / 1024)
      expect(result.audioRamMb).toBe(12)
      expect(result.totalVramMb).toBe(result.textureVramMb + result.lightmapVramMb)
      expect(result.estimatedDownloadMb).toBeCloseTo(result.totalVramMb * 0.85 + result.meshRamMb * 0.75 + 12 * 0.35)
    }
    expect(world.before.pc.lightmapVramMb).toBeGreaterThan(world.before.quest.lightmapVramMb)
  })

  it('applies each optimization to the After inputs and retains the Before settings', () => {
    const input = VRCHAT_MEMORY_PRESETS[0]
    const report = evaluateVrchatMemoryBudget(input)
    expect(report.input).toEqual(input)
    expect(report.optimized.textures).toMatchObject({ count4k: 0, count2k: 2, count1k: 10, questFormat: 'ASTC_6x6' })
    expect(report.optimized.mesh).toMatchObject({ blendShapeCount: 20, compression: 'Medium' })
    for (const platform of ['pc', 'quest'] as const) {
      expect(report.after[platform].textureVramMb).toBeLessThan(report.before[platform].textureVramMb)
      expect(report.after[platform].meshRamMb).toBeLessThan(report.before[platform].meshRamMb)
      expect(report.after[platform].estimatedDownloadMb).toBeLessThan(report.before[platform].estimatedDownloadMb)
      expect(report.after[platform].audioRamMb).toBe(report.before[platform].audioRamMb)
    }
    const meshOnly = evaluateVrchatMemoryBudget({
      ...input, optimize: { ...base.optimize, enableMeshCompression: true },
    })
    expect(meshOnly.after.pc.meshRamMb).toBe(meshOnly.before.pc.meshRamMb)
    expect(meshOnly.after.pc.estimatedDownloadMb).toBeLessThan(meshOnly.before.pc.estimatedDownloadMb)
    expect(evaluateVrchatMemoryBudget({ ...input, mesh: { ...input.mesh, compression: 'High' } })
      .optimized.mesh.compression).toBe('High')
  })

  it('shows reductions, increases and rounded zero with a single correct sign', () => {
    const report = evaluateVrchatMemoryBudget({
      ...base, textures: { ...base.textures, count1k: 1, questFormat: 'ASTC_8x8' },
      optimize: { ...base.optimize, compressQuestAstc6x6: true },
    })
    const saved = report.reductions.quest.find(row => row.key === 'textureVramMb')!.saved
    expect(formatMemoryReduction(saved)).toMatch(/^\+\d/)
    expect(formatMemoryReduction(2.34)).toBe('-2.34')
    expect(formatMemoryReduction(-2.34)).toBe('+2.34')
    for (const value of [0, -0, 0.0001, -0.0001, NaN, Infinity]) expect(formatMemoryReduction(value)).toBe('0')
  })

  it('compares warning and limit boundaries independently and filters inactive target diagnostics', () => {
    const textures = { ...base.textures, useMipmaps: false, count1k: 25, pcFormat: 'DXT5', questFormat: 'ASTC_4x4' }
    const report = evaluateVrchatMemoryBudget({ ...base, textures })
    expect(report.after.quest).toMatchObject({ totalVramMb: 25, vramStatus: 'warn', downloadStatus: 'over' })
    expect(report.after.pc.status).toBe('ok')
    expect(report.status).toBe('over')
    const pc = evaluateVrchatMemoryBudget({ ...base, textures, target: 'pc' })
    expect(pc.comparisons.map(({ platform }) => platform)).toEqual(['pc'])
    expect(pc.warnings).toEqual([])
    expect(pc.after.quest.status).toBe('over')
    expect(pc.status).toBe('ok')

    const exactLimit = evaluateVrchatMemoryBudget({
      ...base, textures: { ...textures, count1k: 40 },
    })
    expect(exactLimit.after.quest.vramStatus).toBe('warn')
    expect(evaluateVrchatMemoryBudget({ ...base, textures: { ...textures, count1k: 41 } })
      .after.quest.vramStatus).toBe('over')
    expect(VRCHAT_MEMORY_LIMITS.world.quest).toEqual({ vramWarn: 110, vramLimit: 160, dlWarn: 70, dlLimit: 100 })
  })

  it.each([
    { count512: 18, triangles: 10240, audioMb: 8, estimatedDownloadMb: 7, downloadStatus: 'warn' },
    { count512: 20, triangles: 118784, audioMb: 4, estimatedDownloadMb: 10, downloadStatus: 'warn' },
    { count512: 20, triangles: 118784, audioMb: 4 + 0.01 / 0.35, estimatedDownloadMb: 10.01, downloadStatus: 'over' },
  ])('grades a $estimatedDownloadMb MB Quest avatar download as $downloadStatus', ({
    count512, triangles, audioMb, estimatedDownloadMb, downloadStatus,
  }) => {
    const report = evaluateVrchatMemoryBudget({
      ...base, kind: 'avatar', target: 'quest',
      textures: { ...base.textures, count512, useMipmaps: false, questFormat: 'ASTC_4x4' },
      mesh: { triangles, blendShapeCount: 1, compression: 'Low' },
      audioMb,
    })
    const expected = { estimatedDownloadMb, downloadStatus, status: downloadStatus }
    expect(report.before.quest).toMatchObject(expected)
    expect(report.after.quest).toMatchObject(expected)
    expect(report.status).toBe(downloadStatus)
  })

  it('keeps estimates finite for exceptionally large inputs', () => {
    const report = evaluateVrchatMemoryBudget({
      ...base, textures: { count4k: Number.MAX_VALUE, count2k: Number.MAX_VALUE },
      mesh: { triangles: Number.MAX_VALUE, blendShapeCount: Number.MAX_VALUE },
      audioMb: Number.MAX_VALUE,
    })
    expect(report.reductions.pc.every(row => Number.isFinite(row.before) && Number.isFinite(row.saved))).toBe(true)
  })
})

describe('VRChat memory exports', () => {
  it('writes a safe Editor script, target comparisons, and structured JSON', () => {
    const assetName = 'Audit"\\\n<name>\u2028next'
    const report = evaluateVrchatMemoryBudget({ ...VRCHAT_MEMORY_PRESETS[0], assetName })
    const [script, markdown, json] = generateVrchatMemoryBundle(report)
    expect([script.filename, markdown.filename, json.filename]).toEqual([
      'Editor/VRForgeMemoryAudit_Audit_name_next.cs',
      'VRForgeMemoryReport_Audit_name_next.md',
      'VRForgeMemoryReport_Audit_name_next.json',
    ])
    expect(script.content).toMatch(/^#if UNITY_EDITOR[\s\S]*#endif\n$/)
    expect(script.content).toContain('AssetName = ' + quoteCSharp(assetName) + ';')
    expect(script.content).toContain('importer.GetPlatformTextureSettings("Standalone")')
    expect(script.content).toContain('importer.GetPlatformTextureSettings("Android")')
    expect(script.content).toContain('platformSettings.overridden ? platformSettings : importer.GetDefaultPlatformTextureSettings()')
    expect(script.content).toContain('settings.maxTextureSize')
    expect(script.content).toContain('importer.GetAutomaticFormat(platform)')
    expect(script.content).toContain('importer.meshCompression')
    expect(script.content).toMatch(/CheckBudget\("PC After", [^;]+, 150, 200\)/)
    expect(script.content).toMatch(/CheckBudget\("Quest After", [^;]+, 40, 10\)/)
    expect(markdown.content).toContain('&lt;name&gt; next')
    for (const heading of ['Before / After 比較', '### PC', '### Quest', '## 警告', '## 改善アクション']) {
      expect(markdown.content).toContain(heading)
    }
    expect(JSON.parse(json.content)).toMatchObject({ input: report.input, before: report.before, after: report.after })
  })

  it.each([
    { target: 'pc', platform: 'Standalone', excluded: 'Android', label: 'PC', other: 'Quest' },
    { target: 'quest', platform: 'Android', excluded: 'Standalone', label: 'Quest', other: 'PC' },
  ])('emits only the selected $target audit and Markdown comparison', ({ target, platform, excluded, label, other }) => {
    const [script, markdown] = generateVrchatMemoryBundle(evaluateVrchatMemoryBudget({ ...base, target }))
    expect(script.content).toContain('GetPlatformTextureSettings("' + platform + '")')
    expect(script.content).not.toContain('GetPlatformTextureSettings("' + excluded + '")')
    expect(script.content).toContain('CheckBudget("' + label + ' After"')
    expect(script.content).not.toContain('CheckBudget("' + other + ' After"')
    expect(markdown.content).toContain('### ' + label)
    expect(markdown.content).not.toContain('### ' + other)
  })
})
