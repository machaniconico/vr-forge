import { estimateTexture, type ModelStats } from './vrmAudit'
import { readGlbJson } from './glb'

export const OPTIMIZE_TARGETS = {
  'quest-standalone': { label: 'Quest Standalone', maxTextureSize: 1024, format: 'astc-6x6', vramMB: 32 },
  'vrchat-mobile': { label: 'VRChat Android / Quest', maxTextureSize: 512, format: 'astc-6x6', vramMB: 16 },
  'pcvr-high': { label: 'PCVR', maxTextureSize: 2048, format: 'bc7', vramMB: 64 },
} as const

export type OptimizeTargetId = keyof typeof OPTIMIZE_TARGETS
export const textureFormats = {
  rgba8: 'RGBA8', bc7: 'BC7', 'astc-4x4': 'ASTC 4×4', 'astc-6x6': 'ASTC 6×6', webp: 'WebP',
}
export interface OptimizeOptions {
  target: OptimizeTargetId
  maxTextureSize: 512 | 1024 | 2048
  format: keyof typeof textureFormats
}

function fit(width: number, height: number, limit: number) {
  const scale = Math.min(1, limit / Math.max(width, height))
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) }
}

export function simulateAssetOptimization(audit: Pick<ModelStats, 'textureDetails'>, options: OptimizeOptions) {
  const { format, maxTextureSize } = options
  const key = ({ rgba8: 'rgba8Bytes', webp: 'rgba8Bytes', bc7: 'bc7Bytes',
    'astc-4x4': 'astc4x4Bytes', 'astc-6x6': 'astc6x6Bytes' } as const)[format]
  const groups = new Map<string, number>()
  let beforeBytes = 0, afterBytes = 0, resizedCount = 0
  const textures = (audit.textureDetails ?? []).map(({ name, width, height, rgba8Bytes }) => {
    const size = fit(width, height, maxTextureSize)
    const mipmaps = rgba8Bytes > width * height * 4
    const bytes = estimateTexture(size.width, size.height, mipmaps)[key]
    if (size.width !== width || size.height !== height) {
      resizedCount++
      const label = width + ' × ' + height
      groups.set(label, (groups.get(label) ?? 0) + 1)
    }
    beforeBytes += rgba8Bytes
    afterBytes += bytes
    return { name, ...size, beforeBytes: rgba8Bytes, afterBytes: bytes }
  })
  const actions = Array.from(groups, ([size, count]) =>
    `${size} px の画像 ${count} 枚を長辺 ${maxTextureSize} px に縮小`)
  if (textures.length && format !== 'rgba8') actions.push(format === 'webp' ?
    'WebP に変換（展開後は RGBA8 換算）' : '端末向けに ' + textureFormats[format] + ' 圧縮を適用')
  const savedBytes = beforeBytes - afterBytes
  return { textures, actions, beforeBytes, afterBytes, savedBytes, resizedCount,
    reductionPercent: beforeBytes ? savedBytes * 100 / beforeBytes : 0,
    budgetBytes: OPTIMIZE_TARGETS[options.target].vramMB * 1024 ** 2 }
}

export function buildOptimizeCliCommand(fileName: string, { format, maxTextureSize }: OptimizeOptions) {
  // POSIX single quotes keep substitutions literal. Prefix paths to avoid option injection.
  const name = fileName.replace(/[\x00-\x1f\x7f/\\\u2028\u2029]/g, '_')
  const quote = (path: string) => "'./" + path.replaceAll("'", "'\\''") + "'"
  const stem = name.replace(/\.(glb|vrm)$/i, '')
  const output = quote(stem + '.optimized.glb')
  const encoder = format === 'rgba8' ? null : format === 'webp' ? 'webp' : format === 'astc-6x6' ? 'etc1s' : 'uastc'
  const resized = encoder ? quote(stem + '.resized.glb') : output
  const cli = 'npx @gltf-transform/cli '
  const resize = `${cli}resize ${quote(name)} ${resized} --width ${maxTextureSize} --height ${maxTextureSize}`
  return encoder ? resize + ' &&\n' + cli + encoder + ' ' + resized + ' ' + output : resize
}

type ImageMime = 'image/png' | 'image/jpeg' | 'image/webp'
interface EmbeddedImage {
  bytes: Uint8Array<ArrayBuffer>
  mimeType: ImageMime
  index: number
  name?: string
}
type Replacement = Uint8Array | { bytes: Uint8Array; mimeType: ImageMime } | null
type Range = { buffer: number; byteOffset?: number; byteLength: number }
interface GlbDocument {
  asset: { version: string }
  buffers: { byteLength: number; uri?: string }[]
  bufferViews?: (Range & { extensions?: { EXT_meshopt_compression?: Range } })[]
  images?: { bufferView?: number; mimeType?: string; name?: string }[]
  textures?: { source?: number; extensions?: { EXT_texture_webp?: { source: number } } }[]
  extensionsUsed?: string[]
  extensionsRequired?: string[]
}

const aligned = (n: number) => Math.ceil(n / 4) * 4
const supported = (mime?: string): mime is ImageMime =>
  mime === 'image/png' || mime === 'image/jpeg' || mime === 'image/webp'

function parseBinary(input: Uint8Array) {
  const { metadata, header, binHeader } = readGlbJson(input)
  const doc = metadata as GlbDocument
  if (doc?.asset?.version !== '2.0' || !Array.isArray(doc.buffers) || !doc.buffers[0] ||
    doc.buffers[0].uri !== undefined || !Array.isArray(doc.bufferViews ?? []) ||
    !Array.isArray(doc.images ?? []) || !Array.isArray(doc.textures ?? [])) {
    throw new Error('GLB のメタデータが無効です。')
  }
  const start = binHeader + 8
  const length = doc.buffers[0].byteLength
  if (start > input.length || header.getUint32(binHeader + 4, true) !== 0x004e4942 ||
    !Number.isSafeInteger(length) || length < 0 || header.getUint32(binHeader, true) !== aligned(length) ||
    start + aligned(length) > input.length) throw new Error('GLB の BIN チャンク長または形式が無効です。')
  const tail = start + aligned(length)
  for (let offset = tail; offset < input.length;) {
    if (offset + 8 > input.length) throw new Error('GLB の追加チャンクが不完全です。')
    offset += 8 + header.getUint32(offset, true)
    if (offset % 4 || offset > input.length) throw new Error('GLB の追加チャンク長が無効です。')
  }
  const views = doc.bufferViews ?? []
  // Meshopt payloads also use absolute offsets, independent of the fallback view.
  const ranges = views.flatMap(view => {
    const compressed = view?.extensions?.EXT_meshopt_compression
    return compressed ? [view, compressed] : [view]
  })
  for (const view of ranges) {
    const offset = view?.byteOffset === undefined ? 0 : view.byteOffset
    if (!view || !Number.isSafeInteger(view.buffer) || !doc.buffers[view.buffer] ||
      !Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(view.byteLength) ||
      view.byteLength <= 0 || offset + view.byteLength > doc.buffers[view.buffer].byteLength) {
      throw new Error('GLB の bufferView がバッファの範囲外です。')
    }
  }
  for (const image of doc.images ?? []) {
    if (!image || (image.bufferView !== undefined && (!Number.isSafeInteger(image.bufferView) || !views[image.bufferView]))) {
      throw new Error('GLB の画像の bufferView が無効です。')
    }
  }
  return { doc, views, ranges: ranges.filter(view => view.buffer === 0),
    bin: input.subarray(start, start + length), tail: input.subarray(tail) }
}

function updateTextureSources(doc: GlbDocument, changed: Set<number>) {
  for (const texture of doc.textures ?? []) {
    const webp = texture.extensions?.EXT_texture_webp
    if (webp && changed.has(webp.source) && doc.images?.[webp.source].mimeType !== 'image/webp') {
      texture.source ??= webp.source
      delete texture.extensions?.EXT_texture_webp
      if (!Object.keys(texture.extensions ?? {}).length) delete texture.extensions
    }
    const index = texture.source
    if (index === undefined || !changed.has(index) || doc.images?.[index].mimeType !== 'image/webp') continue
    texture.extensions ??= {}
    texture.extensions.EXT_texture_webp ??= { source: index }
    delete texture.source
    for (const field of ['extensionsUsed', 'extensionsRequired'] as const) {
      const names = doc[field] ??= []
      if (!names.includes('EXT_texture_webp')) names.push('EXT_texture_webp')
    }
  }
  if (!doc.textures?.some(texture => texture.extensions?.EXT_texture_webp)) {
    for (const field of ['extensionsUsed', 'extensionsRequired'] as const) {
      if (doc[field]?.includes('EXT_texture_webp')) {
        doc[field] = doc[field].filter(name => name !== 'EXT_texture_webp')
        if (!doc[field].length) delete doc[field]
      }
    }
  }
}

export async function rebuildGlbWithImages(input: Uint8Array,
  reencodeImage: (image: EmbeddedImage) => Replacement | Promise<Replacement>) {
  const { doc, views, ranges, bin, tail } = parseBinary(input)
  const images = doc.images ?? []
  const replacements = new Map<Range, Uint8Array>()
  const changed = new Set<number>()
  const byView = new Map<number, number[]>()
  for (const [index, image] of images.entries()) {
    if (image.bufferView === undefined) continue
    const indices = byView.get(image.bufferView) ?? []
    indices.push(index)
    byView.set(image.bufferView, indices)
  }
  ranges.sort((a, b) => (a.byteOffset ?? 0) - (b.byteOffset ?? 0))
  const imageViews = new Set(Array.from(byView.keys(), id => views[id]))
  let previousEnd = 0
  for (const [i, view] of ranges.entries()) {
    const start = view.byteOffset ?? 0, end = start + view.byteLength
    const next = ranges[i + 1]
    if (imageViews.has(view) && (start < previousEnd || (next && (next.byteOffset ?? 0) < end))) {
      throw new Error('画像と別の bufferView が重複しています。')
    }
    previousEnd = Math.max(previousEnd, end)
  }
  for (const [id, indices] of byView) {
    const view = views[id], index = indices[0]
    const { mimeType, name } = images[index]
    if (view.buffer !== 0 || !supported(mimeType) || indices.some(i => images[i].mimeType !== mimeType)) continue
    const start = view.byteOffset ?? 0, end = start + view.byteLength
    const result = await reencodeImage({ bytes: new Uint8Array(bin.subarray(start, end)), mimeType, index, name })
    if (!result) continue
    const replacement = result instanceof Uint8Array ? { bytes: result, mimeType } : result
    if (!replacement.bytes.length || !supported(replacement.mimeType)) throw new Error('変換後の画像が無効です。')
    replacements.set(view, replacement.bytes)
    for (const i of indices) {
      images[i].mimeType = replacement.mimeType
      changed.add(i)
    }
  }
  if (!changed.size) return new Uint8Array(input)
  updateTextureSources(doc, changed)

  // Walk physical order, preserving unreferenced bytes and overlapping non-image views.
  const parts: Uint8Array[] = []
  let cursor = 0, length = 0
  function append(bytes: Uint8Array) {
    parts.push(bytes)
    length += bytes.length
  }
  for (const view of ranges) {
    const start = view.byteOffset ?? 0, end = start + view.byteLength
    if (start > cursor) {
      const gap = bin.subarray(cursor, start)
      if (start !== aligned(cursor) || gap.some(Boolean)) append(gap)
    }
    if (start >= cursor) append(new Uint8Array(aligned(length) - length))
    view.byteOffset = length + Math.min(0, start - cursor)
    const replacement = replacements.get(view)
    if (replacement) {
      append(replacement)
      view.byteLength = replacement.length
    } else if (end > cursor) append(bin.subarray(Math.max(cursor, start), end))
    cursor = Math.max(cursor, end)
  }
  const trailing = bin.subarray(cursor)
  if (bin.length !== aligned(cursor) || trailing.some(Boolean)) append(trailing)
  doc.buffers[0].byteLength = length
  const json = new TextEncoder().encode(JSON.stringify(doc))
  const binHeader = 20 + aligned(json.length)
  const output = new Uint8Array(binHeader + 8 + aligned(length) + tail.length)
  const header = new DataView(output.buffer)
  output.set(input.subarray(0, 20))
  header.setUint32(8, output.length, true)
  header.setUint32(12, aligned(json.length), true)
  output.set(json, 20)
  output.fill(32, 20 + json.length, binHeader)
  header.setUint32(binHeader, aligned(length), true)
  header.setUint32(binHeader + 4, 0x004e4942, true)
  let offset = binHeader + 8
  for (const part of parts) {
    output.set(part, offset)
    offset += part.length
  }
  output.set(tail, output.length - tail.length)
  return output
}

interface BrowserOptions {
  maxTextureSize: OptimizeOptions['maxTextureSize']
  outputMime: 'image/webp' | 'image/png'
  quality: number
}

async function decodeBitmap(source: Blob) {
  try {
    return await createImageBitmap(source, { colorSpaceConversion: 'none', imageOrientation: 'none' })
  } catch (error) {
    // Older implementations can reject the orientation option as an invalid enum value.
    if (!(error instanceof TypeError)) throw error
    return createImageBitmap(source, { colorSpaceConversion: 'none' })
  }
}

async function encodeBitmap(bitmap: ImageBitmap, width: number, height: number, { outputMime, quality }: BrowserOptions) {
  const canvas = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(width, height)
    : Object.assign(document.createElement('canvas'), { width, height })
  const context = canvas.getContext('2d')
  if (!context) throw new Error('画像変換用の Canvas を作成できません。')
  context.imageSmoothingQuality = 'high'
  context.drawImage(bitmap, 0, 0, width, height)
  if ('convertToBlob' in canvas) return canvas.convertToBlob({ type: outputMime, quality })
  return new Promise<Blob>((resolve, reject) => canvas.toBlob(blob => {
    if (blob) resolve(blob)
    else reject(new Error('画像を変換できませんでした。'))
  }, outputMime, quality))
}

export async function optimizeGlbInBrowser(input: Uint8Array, options: BrowserOptions) {
  const bytes = await rebuildGlbWithImages(input, async ({ bytes, mimeType }) => {
    const bitmap = await decodeBitmap(new Blob([bytes], { type: mimeType }))
    try {
      const { width, height } = fit(bitmap.width, bitmap.height, options.maxTextureSize)
      // A Canvas round trip can alter RGB data under alpha, including packed masks.
      if (width === bitmap.width && height === bitmap.height) return null
      const blob = await encodeBitmap(bitmap, width, height, options)
      if (!supported(blob.type)) throw new Error('ブラウザが対応していない画像形式です。')
      return { bytes: new Uint8Array(await blob.arrayBuffer()), mimeType: blob.type }
    } finally { bitmap.close() }
  })
  return { bytes, beforeBytes: input.length, afterBytes: bytes.length }
}
