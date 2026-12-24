import { safeName } from './safeName'
import { clamp } from './spatialMath'

export const TEXTURE_FORMATS = {
  rgba8: { label: 'RGBA8', bpp: 32, blockWidth: 1, blockHeight: 1, blockBytes: 4, description: '非圧縮' },
  rgba16f: { label: 'RGBA16F', bpp: 64, blockWidth: 1, blockHeight: 1, blockBytes: 8, description: 'HDR / Lightmap' },
  bc7: { label: 'BC7', bpp: 8, blockWidth: 4, blockHeight: 4, blockBytes: 16, description: 'PCVR 高品質' },
  bc1: { label: 'BC1', bpp: 4, blockWidth: 4, blockHeight: 4, blockBytes: 8, description: 'PCVR 不透明' },
  etc2: { label: 'ETC2 RGB', bpp: 4, blockWidth: 4, blockHeight: 4, blockBytes: 8, description: 'Android 不透明' },
  'astc-4x4': { label: 'ASTC 4×4', bpp: 8, blockWidth: 4, blockHeight: 4, blockBytes: 16, description: 'Quest 高品質 / Normal' },
  'astc-6x6': { label: 'ASTC 6×6', bpp: 128 / 36, blockWidth: 6, blockHeight: 6, blockBytes: 16, description: 'Quest 標準' },
  'astc-8x8': { label: 'ASTC 8×8', bpp: 2, blockWidth: 8, blockHeight: 8, blockBytes: 16, description: 'Quest 軽量 / 遠景' },
} as const

export type TextureFormatId = keyof typeof TEXTURE_FORMATS
const formatIds = Object.keys(TEXTURE_FORMATS) as TextureFormatId[]

export interface TextureSlot {
  id: string
  name: string
  usage: 'albedo' | 'normal' | 'orm' | 'lightmap' | 'ui'
  width: number
  height: number
  format: TextureFormatId
  mipmaps: boolean
  count: number
}

export const VRAM_TARGETS = {
  'quest-2': { name: 'Quest 2', budgetMiB: 256, hz: 72 },
  'quest-3': { name: 'Quest 3', budgetMiB: 512, hz: 90 },
  pcvr: { name: 'PCVR', budgetMiB: 2048, hz: 90 },
} as const

export type VramTargetId = keyof typeof VRAM_TARGETS
export type TextureBudgetStatus = 'optimal' | 'caution' | 'over'

function presetSlot(name: string, usage: TextureSlot['usage'], size: number, format: TextureFormatId, count: number): TextureSlot {
  return { id: name, name, usage, width: size, height: size, format, mipmaps: usage !== 'ui', count }
}

export const TEXTURE_PRESETS: readonly { id: string; name: string; targetId: VramTargetId; slots: readonly TextureSlot[] }[] = [
  { id: 'quest-avatar', name: 'Quest アバター標準', targetId: 'quest-2', slots: [
    presetSlot('Avatar Albedo', 'albedo', 1024, 'astc-6x6', 4),
    presetSlot('Avatar Normal', 'normal', 1024, 'astc-4x4', 4),
    presetSlot('Avatar ORM', 'orm', 512, 'astc-8x8', 4),
  ] },
  { id: 'quest-world', name: 'Quest ワールド（Lightmap 込み）', targetId: 'quest-3', slots: [
    presetSlot('World Albedo', 'albedo', 2048, 'astc-6x6', 24),
    presetSlot('World Normal', 'normal', 1024, 'astc-4x4', 16),
    presetSlot('World ORM', 'orm', 1024, 'astc-8x8', 16),
    presetSlot('World Lightmap', 'lightmap', 2048, 'rgba16f', 8),
  ] },
  { id: 'pcvr-prop', name: 'PCVR 高精細プロップ', targetId: 'pcvr', slots: [
    presetSlot('Prop Albedo', 'albedo', 4096, 'bc7', 4),
    presetSlot('Prop Normal', 'normal', 4096, 'bc7', 4),
    presetSlot('Prop ORM', 'orm', 2048, 'bc1', 4),
    presetSlot('Prop UI', 'ui', 1024, 'rgba8', 2),
  ] },
]

function integerInRange(value: number, min: number, max: number) {
  return Number.isFinite(value) ? clamp(Math.trunc(value), min, max) : min
}

function normalizeSlot(slot: TextureSlot): TextureSlot {
  return {
    ...slot,
    width: integerInRange(slot.width, 16, 8192),
    height: integerInRange(slot.height, 16, 8192),
    count: integerInRange(slot.count, 1, Number.MAX_SAFE_INTEGER),
  }
}

function textureBytes(width: number, height: number, formatId: TextureFormatId, mipmaps: boolean) {
  const { blockWidth, blockHeight, blockBytes } = TEXTURE_FORMATS[formatId]
  const baseBytes = Math.ceil(width / blockWidth) * Math.ceil(height / blockHeight) * blockBytes
  // Match vrmAudit. Round the 4/3 mip estimate once per texture before multiplying by count.
  return mipmaps ? Math.ceil(baseBytes * 4 / 3) : baseBytes
}

export function compareFormats(width: number, height: number, mipmaps: boolean) {
  const w = integerInRange(width, 16, 8192)
  const h = integerInRange(height, 16, 8192)
  const baseline = textureBytes(w, h, 'rgba8', mipmaps)
  return formatIds.map(formatId => {
    const bytes = textureBytes(w, h, formatId, mipmaps)
    return { formatId, bytes, reductionPercent: 100 * (baseline - bytes) / baseline }
  })
}

export function evaluateTextureBudget(slots: TextureSlot[], targetId: VramTargetId, targetHz?: number) {
  const target = VRAM_TARGETS[targetId]
  const hz = targetHz !== undefined && Number.isFinite(targetHz) && targetHz > 0 ? clamp(targetHz, 1, 1000) : target.hz
  const slotResults = slots.map(raw => {
    const slot = normalizeSlot(raw)
    const bytesPerTexture = textureBytes(slot.width, slot.height, slot.format, slot.mipmaps)
    return { ...slot, bytesPerTexture, totalBytes: bytesPerTexture * slot.count }
  })
  const totalBytes = slotResults.reduce((sum, slot) => sum + slot.totalBytes, 0)
  const totalMiB = totalBytes / 1024 ** 2
  const budgetPercent = 100 * totalMiB / target.budgetMiB
  const status: TextureBudgetStatus = budgetPercent > 100 ? 'over' : budgetPercent >= 80 ? 'caution' : 'optimal'

  const advice: string[] = []
  if (!slotResults.length) advice.push('スロットを追加すると VRAM 使用量を見積もれます。')
  else if (status === 'over') advice.push('VRAM 予算を超えています。容量が大きいスロットから解像度を下げるか、圧縮形式を変更してください。')
  else if (status === 'caution') advice.push('予算の 80% 以上を使用しています。追加アセットや実機での余裕を確保してください。')
  else advice.push('テクスチャは予算内です。実機ではレンダーターゲットやメッシュのメモリも確認してください。')

  if (targetId !== 'pcvr' && slotResults.some(slot => slot.format === 'bc1' || slot.format === 'bc7'))
    advice.push('Quest 向けの BC1 / BC7 は ASTC に切り替え、実機で確認してください。')
  if (targetId === 'pcvr' && slotResults.some(slot => slot.format.startsWith('astc-') || slot.format === 'etc2'))
    advice.push('PCVR 向けには BC7、アルファが不要な素材には BC1 を検討してください。')
  if (slotResults.some(slot => slot.usage === 'normal' && TEXTURE_FORMATS[slot.format].bpp < 8))
    advice.push('Normal のブロックノイズが目立つ場合は、Quest では ASTC 4×4、PCVR では BC7 を試してください。')
  if (slotResults.some(slot => slot.usage !== 'ui' && !slot.mipmaps))
    advice.push('遠くに映る 3D テクスチャでは Mipmap を有効にし、ちらつきと帯域を実機で確認してください。')

  // Reference workload: read the estimated resident texture set once each frame.
  const bandwidthGBps = totalBytes * hz / 1e9
  return { slotResults, totalBytes, totalMiB, budgetMiB: target.budgetMiB, budgetPercent, hz, bandwidthGBps, status, advice }
}

export type TexturePipelineTool = 'toktx' | 'astcenc' | 'basisu' | 'unity-importer'

const isLinear = (usage: TextureSlot['usage']) => usage === 'normal' || usage === 'orm' || usage === 'lightmap'
const astcBlock = (slot: TextureSlot) => slot.format.startsWith('astc-')
  ? slot.format.slice('astc-'.length)
  : slot.usage === 'normal' || slot.usage === 'ui' ? '4x4' : '6x6'

export function generateTexturePipelineScript(tool: TexturePipelineTool, slots: TextureSlot[]) {
  const inputs = slots.map((raw, index) => ({ slot: normalizeSlot(raw), name: safeName(raw.name) + '_' + (index + 1) }))
  if (tool === 'unity-importer') {
    const className = safeName('TextureBudgetImporter')
    const cases = inputs.map(({ slot, name }) => {
      const size = 2 ** Math.ceil(Math.log2(Math.max(32, slot.width, slot.height)))
      const format = { bc7: 'BC7', bc1: 'DXT1', etc2: 'ETC2_RGB4', rgba8: 'RGBA32', rgba16f: 'RGBAHalf', 'astc-4x4': 'ASTC_4x4', 'astc-6x6': 'ASTC_6x6', 'astc-8x8': 'ASTC_8x8' }[slot.format]
      const platform = slot.format === 'bc7' || slot.format === 'bc1' ? 'Standalone' : 'Android'
      return [
        `            case "${name}": { // ${slot.width} x ${slot.height}, ${slot.count} texture(s)`,
        `                importer.textureType = TextureImporterType.${slot.usage === 'normal' ? 'NormalMap' : 'Default'};`,
        `                importer.sRGBTexture = ${!isLinear(slot.usage)};`,
        `                importer.mipmapEnabled = ${slot.mipmaps};`,
        `                var settings = importer.GetPlatformTextureSettings("${platform}");`,
        `                settings.overridden = true;\n                settings.maxTextureSize = ${size};\n                settings.format = TextureImporterFormat.${format};`,
        '                importer.SetPlatformTextureSettings(settings);',
        '                break; }',
      ].join('\n')
    })
    return { filename: className + '.cs', language: 'csharp', content: [
      '// Save under Assets/Editor. Import source textures under Assets/TextureBudget/.',
      '// Match filenames below. For multiple textures, duplicate the case with each filename.',
      '// Match source dimensions before import. maxTextureSize is an upper limit.',
      'using System.IO;',
      'using UnityEditor;',
      '',
      `public sealed class ${className} : AssetPostprocessor`,
      '{',
      '    private void OnPreprocessTexture()',
      '    {',
      '        if (!assetPath.StartsWith("Assets/TextureBudget/", System.StringComparison.Ordinal)) return;',
      '        var importer = (TextureImporter)assetImporter;',
      '        switch (Path.GetFileNameWithoutExtension(assetPath))',
      '        {',
      ...cases,
      '            default: return;',
      '        }',
      '    }',
      '}',
      '',
    ].join('\n') }
  }

  const content = [
    '#!/bin/sh',
    'set -eu',
    '# Place one representative source file per slot beside this script and run it from that directory.',
    '# For multiple textures in a slot, repeat the command with separate input and output names.',
    ...(tool === 'astcenc' ? ['# Match source dimensions first. A raw .astc file contains only the base level.']
      : ['# KTX2/Basis is a delivery format. Runtime transcode target determines GPU VRAM.']),
  ]
  for (const { slot, name } of inputs) {
    const linear = isLinear(slot.usage)
    const size = `${slot.width}x${slot.height}`
    const highQuality = slot.usage !== 'albedo' || TEXTURE_FORMATS[slot.format].bpp >= 8
    content.push('', `# ${name}: ${size}, ${slot.count} texture(s), ${TEXTURE_FORMATS[slot.format].label}`)
    if (tool === 'astcenc' && !slot.format.startsWith('astc-')) {
      content.push(`# Skipped: ${TEXTURE_FORMATS[slot.format].label} is not an ASTC format (use a format-native encoder).`)
    } else if (tool !== 'astcenc' && slot.format === 'rgba16f') {
      content.push('# HDR slot: use an HDR-capable pipeline (e.g. astcenc or Unity importer).')
    } else if (tool === 'toktx') {
      const codec = highQuality ? 'uastc' : 'etc1s'
      const mip = slot.mipmaps ? ' --genmipmap' : ''
      content.push(`toktx --t2 --encode ${codec} --assign_oetf ${linear ? 'linear' : 'srgb'} --resize ${size}${mip} "${name}.ktx2" "${name}.png"`)
    } else if (tool === 'astcenc') {
      const hdr = slot.format === 'rgba16f'
      const mode = hdr ? '-cH' : linear ? '-cl' : '-cs'
      const normal = slot.usage === 'normal' && !hdr ? ' -normal' : ''
      content.push(`astcenc ${mode} "${name}.${hdr ? 'exr' : 'png'}" "${name}.astc" ${astcBlock(slot)} -medium${normal}`)
    } else {
      const codec = highQuality ? ' -uastc' : ''
      const color = slot.usage === 'normal' ? ' -normal_map' : linear ? ' -linear' : ''
      const mip = slot.mipmaps ? ' -mipmap' : ''
      content.push(`# Prepare ${name}.png at ${size}.`)
      content.push(`basisu -ktx2${codec}${color}${mip} -file "${name}.png" -output_file "${name}.ktx2"`)
    }
  }
  return { filename: safeName('texture-budget-' + tool) + '.sh', language: 'sh', content: content.concat('').join('\n') }
}
