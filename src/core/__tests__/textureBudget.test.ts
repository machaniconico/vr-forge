import { describe, expect, it } from 'vitest'
import { buildCommands, COMMAND_GROUPS, filterCommands } from '../commands'
import {
  compareFormats, evaluateTextureBudget, generateTexturePipelineScript,
  TEXTURE_FORMATS, TEXTURE_PRESETS, VRAM_TARGETS, type TextureFormatId, type TextureSlot,
} from '../textureBudget'

const slot = (changes: Partial<TextureSlot> = {}): TextureSlot => ({
  id: 'texture', name: 'Texture', usage: 'albedo', width: 17, height: 19,
  format: 'astc-6x6', mipmaps: false, count: 1, ...changes,
})

describe('texture VRAM estimates', () => {
  const bytesByFormat: [TextureFormatId, number][] = [
    ['rgba8', 1292], ['rgba16f', 2584], ['bc7', 400], ['bc1', 200],
    ['etc2', 200], ['astc-4x4', 400], ['astc-6x6', 192], ['astc-8x8', 144],
  ]

  it.each(bytesByFormat)('calculates %s using complete blocks and rounds mips per texture', (format, expected) => {
    const withoutMips = evaluateTextureBudget([slot({ format, count: 3 })], 'quest-2')
    const withMips = evaluateTextureBudget([slot({ format, mipmaps: true, count: 3 })], 'quest-2')
    expect(withoutMips.slotResults[0].bytesPerTexture).toBe(expected)
    expect(withoutMips.totalBytes).toBe(expected * 3)
    expect(withMips.totalBytes).toBe(Math.ceil(expected * 4 / 3) * 3)
  })

  it('uses 16 bytes per ASTC 6×6 block, including at standard power-of-two sizes', () => {
    expect(TEXTURE_FORMATS['astc-6x6'].blockBytes).toBe(16)
    expect(TEXTURE_FORMATS['astc-6x6'].bpp).toBe(128 / 36)
    const result = evaluateTextureBudget([slot({ width: 256, height: 256, mipmaps: true, count: 2 })], 'quest-2')
    expect(result.slotResults[0].bytesPerTexture).toBe(39_446)
    expect(result.totalBytes).toBe(78_892)
  })

  it('compares all formats against RGBA8 with the same dimensions and mip settings', () => {
    const comparison = compareFormats(17, 19, true)
    expect(comparison).toHaveLength(8)
    expect(comparison.find(row => row.formatId === 'rgba8')).toEqual({ formatId: 'rgba8', bytes: 1723, reductionPercent: 0 })
    expect(comparison.find(row => row.formatId === 'astc-6x6')?.reductionPercent).toBeCloseTo(85.14)
    expect(comparison.find(row => row.formatId === 'rgba16f')?.reductionPercent).toBeLessThan(0)
  })

  it.each([[12, 'optimal'], [13, 'caution'], [16, 'caution'], [17, 'over']] as const)(
    'classifies %i × 16 MiB as %s on Quest 2',
    (count, status) => {
      const result = evaluateTextureBudget([slot({ width: 2048, height: 2048, format: 'rgba8', count })], 'quest-2', 120)
      expect(result.status).toBe(status)
      expect(result.totalMiB).toBe(count * 16)
      expect(result.budgetPercent).toBe(count / 16 * 100)
      expect(result.bandwidthGBps).toBe(count * 16 * 1024 ** 2 * 120 / 1e9)
      expect(result.advice.join(' ')).toMatch(/[ぁ-んァ-ン一-龯]/)
    },
  )

  it.each([NaN, Infinity, -Infinity, 0, -100])('handles invalid numeric inputs (%s)', value => {
    const result = evaluateTextureBudget([slot({ width: value, height: value, count: value })], 'quest-3', value)
    expect(result.slotResults[0]).toMatchObject({ width: 16, height: 16, count: 1 })
    expect(result.totalBytes).toBe(144)
    expect(result.hz).toBe(90)
    expect(compareFormats(value, value, false)[0].bytes).toBe(1024)
  })

  it('bounds finite oversized resolutions, truncates fractions and handles empty budgets', () => {
    const result = evaluateTextureBudget([slot({ width: Number.MAX_VALUE, height: 18.9, count: 2.7 })], 'pcvr')
    expect(result.slotResults[0]).toMatchObject({ width: 8192, height: 18, count: 2 })
    expect(evaluateTextureBudget([], 'pcvr')).toMatchObject({
      totalBytes: 0, budgetMiB: 2048, budgetPercent: 0, bandwidthGBps: 0, status: 'optimal', slotResults: [],
    })
    expect(VRAM_TARGETS['quest-3'].budgetMiB).toBe(512)
    expect(TEXTURE_PRESETS).toHaveLength(3)
  })
})

describe('texture pipeline exports', () => {
  const slots = [slot({ name: 'Albedo', mipmaps: true }), slot({ name: 'Normal', usage: 'normal', format: 'astc-4x4' }),
    slot({ name: '遠景"; echo bad', format: 'astc-8x8' }), slot({ name: 'Lightmap', usage: 'lightmap', format: 'rgba16f' })]

  it('exports KTX2 with UASTC and ETC1S, resizing and optional mipmaps', () => {
    const script = generateTexturePipelineScript('toktx', slots)
    expect(script).toMatchObject({ filename: 'texture_budget_toktx.sh', language: 'sh' })
    expect(script.content).toContain('toktx --t2 --encode etc1s --assign_oetf srgb --resize 17x19 --genmipmap "Albedo_1.ktx2" "Albedo_1.png"')
    expect(script.content).toContain('toktx --t2 --encode uastc --assign_oetf linear --resize 17x19 "Normal_2.ktx2"')
    expect(script.content).toContain('HDR slot')
  })

  it('exports astcenc block dimensions and appropriate input profiles', () => {
    const { content } = generateTexturePipelineScript('astcenc', slots)
    expect(content).toContain('astcenc -cs "Albedo_1.png" "Albedo_1.astc" 6x6 -medium')
    expect(content).toContain('astcenc -cl "Normal_2.png" "Normal_2.astc" 4x4 -medium -normal')
    expect(content).toContain('astcenc -cs "echo_bad_3.png" "echo_bad_3.astc" 8x8 -medium')
    expect(content).toContain(`# Skipped: ${TEXTURE_FORMATS.rgba16f.label} is not an ASTC format (use a format-native encoder).`)
    expect(content).not.toContain('; echo')
  })

  it('exports Basis Universal KTX2 with per-slot normal map and mip options', () => {
    const { content } = generateTexturePipelineScript('basisu', slots)
    expect(content).toContain('basisu -ktx2 -mipmap -file "Albedo_1.png" -output_file "Albedo_1.ktx2"')
    expect(content).toContain('basisu -ktx2 -uastc -normal_map -file "Normal_2.png"')
  })

  it('exports an Android AssetPostprocessor scoped to matching textures', () => {
    const script = generateTexturePipelineScript('unity-importer', slots)
    expect(script).toMatchObject({ filename: 'TextureBudgetImporter.cs', language: 'csharp' })
    for (const keyword of [
      'TextureBudgetImporter : AssetPostprocessor', 'OnPreprocessTexture', 'Assets/TextureBudget/',
      'GetPlatformTextureSettings("Android")', 'TextureImporterFormat.ASTC_6x6', 'TextureImporterFormat.ASTC_4x4',
      'TextureImporterFormat.ASTC_8x8', 'TextureImporterFormat.RGBAHalf', 'TextureImporterType.NormalMap',
      'importer.mipmapEnabled = false', 'settings.overridden = true', 'SetPlatformTextureSettings(settings)',
    ]) expect(script.content).toContain(keyword)
  })
})

it('opens the panel from command search without adding a 3D scene', () => {
  const commands = buildCommands({ native: false, oscListening: false })
  expect(filterCommands(commands, 'lab:texture-budget')[0]).toMatchObject({
    id: 'lab:texture-budget', group: COMMAND_GROUPS.action,
    run: { type: 'link', link: { targetTab: 'lab', presetParams: { panel: 'texture-budget' } } },
  })
  expect(commands.filter(command => command.group === COMMAND_GROUPS.scene)).toHaveLength(6)
})
it('preserves non-ASTC formats in pipeline exports', () => {
  const bc7 = [slot({ format: 'bc7' })]
  const unity = generateTexturePipelineScript('unity-importer', bc7).content
  expect(unity).toContain('GetPlatformTextureSettings("Standalone")')
  expect(unity).toContain('TextureImporterFormat.BC7')
  expect(unity).not.toContain('TextureImporterFormat.ASTC_')
  expect(generateTexturePipelineScript('unity-importer', [slot({ format: 'rgba16f' })]).content).toContain('TextureImporterFormat.RGBAHalf')
  const astc = generateTexturePipelineScript('astcenc', bc7).content
  expect(astc).not.toMatch(/^astcenc /m)
  expect(astc).toContain(`# Skipped: ${TEXTURE_FORMATS.bc7.label} is not an ASTC format (use a format-native encoder).`)
})
