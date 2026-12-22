import { describe, expect, it, vi } from 'vitest'
import { estimateTexture } from '../vrmAudit'
import {
  buildOptimizeCliCommand, optimizeGlbInBrowser, rebuildGlbWithImages, simulateAssetOptimization,
  type OptimizeOptions,
} from '../assetOptimizer'

const options: OptimizeOptions = { target: 'quest-standalone', maxTextureSize: 1024, format: 'astc-6x6' }
const texture = (width: number, height: number, mipmaps = true) =>
  ({ name: 'test', width, height, ...estimateTexture(width, height, mipmaps) })

describe('optimization estimates', () => {
  it('scales only oversized edges and retains per-texture mipmap policy', () => {
    const textureDetails = [texture(4096, 2048), texture(1, 4096), texture(1024, 512, false), texture(13, 12)]
    const sim = simulateAssetOptimization({ textureDetails }, options)
    expect(sim.textures.map(t => [t.width, t.height])).toEqual([[1024, 512], [1, 1024], [1024, 512], [13, 12]])
    const before = textureDetails.reduce((sum, t) => sum + t.rgba8Bytes, 0)
    const after = [texture(1024, 512), texture(1, 1024), ...textureDetails.slice(2)].reduce((sum, t) => sum + t.astc6x6Bytes, 0)
    expect(sim).toMatchObject({ beforeBytes: before, afterBytes: after, savedBytes: before - after, resizedCount: 2 })
    expect(sim.reductionPercent).toBeCloseTo(100 * (1 - after / before))
    expect(sim.actions.join(' ')).toContain('ASTC 6×6')
  })
  it('accounts for WebP decoding and avoids division by zero', () => {
    expect(simulateAssetOptimization({ textureDetails: [] }, options)).toMatchObject({
      beforeBytes: 0, afterBytes: 0, savedBytes: 0, reductionPercent: 0, actions: [], resizedCount: 0,
    })
    const sim = simulateAssetOptimization({ textureDetails: [texture(2048, 1024)] }, { ...options, format: 'webp' })
    expect(sim.afterBytes).toBe(estimateTexture(1024, 512).rgba8Bytes)
    expect(sim.reductionPercent).toBeCloseTo(75, 5)
  })
})

describe('CLI generation', () => {
  it('quotes shell substitutions, apostrophes and leading options and removes line breaks', () => {
    const command = buildOptimizeCliCommand("-a';$(id)\r\n`id` &.vrm", options)
    expect(command).toContain("resize './-a'\\'';$(id)__`id` &.vrm'")
    expect(command.split('\n')).toHaveLength(2)
    expect(command).not.toContain('\r')
    expect(command).toContain('--width 1024 --height 1024 &&')
    expect(command).toContain('npx @gltf-transform/cli etc1s')
  })
  it.each([['webp', 'webp'], ['bc7', 'uastc'], ['astc-4x4', 'uastc']] as const)('chains %s after resize', (format, encoder) => {
    expect(buildOptimizeCliCommand('モデル A.glb', { ...options, format }))
      .toContain(encoder + " './モデル A.resized.glb' './モデル A.optimized.glb'")
  })
  it('only resizes RGBA8', () => {
    expect(buildOptimizeCliCommand('a.glb', { ...options, format: 'rgba8' }))
      .toBe("npx @gltf-transform/cli resize './a.glb' './a.optimized.glb' --width 1024 --height 1024")
  })
})

const vertices = Uint8Array.of(0, 0, 128, 63, 0, 0, 0, 64, 0, 0, 64, 64)
const extensions = { VRM: { meta: { title: '試験' } }, VRMC_vrm: { specVersion: '1.0' } }
const align = (n: number) => Math.ceil(n / 4) * 4
function fixture(size = 7, vertexOffset = align(size)) {
  const length = align(size) + vertices.length + 3
  const json = new TextEncoder().encode(JSON.stringify({
    asset: { version: '2.0' }, buffers: [{ byteLength: length }], extensions,
    bufferViews: [
      { buffer: 0, byteOffset: vertexOffset, byteLength: vertices.length },
      { buffer: 0, byteLength: size },
      { buffer: 0, byteOffset: length - 3, byteLength: 3 },
    ],
    accessors: [{ bufferView: 0, componentType: 5126, count: 1, type: 'VEC3' }],
    images: [{ bufferView: 1, mimeType: 'image/png', name: '顔' }, { bufferView: 2, mimeType: 'image/ktx2' }],
    textures: [{ source: 0 }],
  }))
  const start = 28 + align(json.length)
  const data = new Uint8Array(start + align(length))
  const header = new DataView(data.buffer)
  const put = (offset: number, value: number) => header.setUint32(offset, value, true)
  put(0, 0x46546c67)
  put(4, 2)
  put(8, data.length)
  put(12, align(json.length))
  put(16, 0x4e4f534a)
  data.fill(32, 20, start - 8)
  data.set(json, 20)
  put(start - 8, align(length))
  put(start - 4, 0x004e4942)
  data.fill(42, start, start + size)
  data.set(vertices, start + align(size))
  data.set([5, 6, 7], start + length - 3)
  return data
}

function unpack(data: Uint8Array) {
  const header = new DataView(data.buffer, data.byteOffset, data.length)
  const get = (offset: number) => header.getUint32(offset, true)
  const start = 28 + get(12)
  expect(get(8)).toBe(data.length)
  expect(start % 4).toBe(0)
  expect(get(start - 4)).toBe(0x004e4942)
  expect(get(start - 8)).toBe(data.length - start)
  const doc = JSON.parse(new TextDecoder().decode(data.subarray(20, start - 8)))
  expect(align(doc.buffers[0].byteLength)).toBe(data.length - start)
  const view = (i: number) => {
    const { byteOffset = 0, byteLength } = doc.bufferViews[i]
    expect(byteOffset % 4).toBe(0)
    return data.slice(start + byteOffset, start + byteOffset + byteLength)
  }
  return { doc, view }
}

describe('GLB rebuilding', () => {
  it.each([3, 13])('replaces an image with %i bytes without changing other payloads', async size => {
    const input = new Uint8Array([1, ...fixture()]).subarray(1)
    const original = input.slice()
    const bytes = new Uint8Array(size).fill(9)
    const encode = vi.fn(() => ({ bytes, mimeType: 'image/webp' as const }))
    const output = await rebuildGlbWithImages(input, encode)
    expect(encode).toHaveBeenCalledExactlyOnceWith({
      name: '顔', bytes: new Uint8Array(7).fill(42), index: 0, mimeType: 'image/png',
    })
    expect(input).toEqual(original)
    const { doc, view } = unpack(output)
    expect(doc.extensions).toEqual(extensions)
    expect(doc.images[0].mimeType).toBe('image/webp')
    expect(doc.textures[0]).toEqual({ extensions: { EXT_texture_webp: { source: 0 } } })
    expect(doc.extensionsRequired).toContain('EXT_texture_webp')
    expect(doc.bufferViews[0].byteOffset).toBe(align(size))
    expect(doc.accessors[0].bufferView).toBe(0)
    expect(view(0)).toEqual(vertices)
    expect(view(1)).toEqual(bytes)
    expect(view(2)).toEqual(Uint8Array.of(5, 6, 7))
    const restored = await rebuildGlbWithImages(output, () => ({ bytes: new Uint8Array(7), mimeType: 'image/png' }))
    expect(unpack(restored).doc.textures[0].source).toBe(0)
  })
  it('rejects corrupt headers, lengths, overlaps and out-of-range views before conversion', async () => {
    const encode = vi.fn(() => null)
    for (const offset of [0, 4, 8, 12, 16, fixture().length - 32]) {
      const input = fixture()
      new DataView(input.buffer).setUint32(offset, 0xffffffff, true)
      await expect(rebuildGlbWithImages(input, encode)).rejects.toThrow(/GLB/)
    }
    await expect(rebuildGlbWithImages(fixture(7, 99), encode)).rejects.toThrow(/範囲外/)
    await expect(rebuildGlbWithImages(fixture(7, 4), encode)).rejects.toThrow(/重複/)
    expect(encode).not.toHaveBeenCalled()
  })
})

describe('browser optimization', () => {
  const browserOptions = { maxTextureSize: 1024, outputMime: 'image/webp', quality: 0.85 } as const

  it.each([512, 1024])('keeps original image bytes without a Canvas at width %i', async width => {
    const close = vi.fn()
    const createImageBitmap = vi.fn(async () => ({ width, height: 512, close }))
    const OffscreenCanvas = vi.fn()
    vi.stubGlobal('createImageBitmap', createImageBitmap)
    vi.stubGlobal('OffscreenCanvas', OffscreenCanvas)
    try {
      const input = fixture()
      const result = await optimizeGlbInBrowser(input, browserOptions)
      expect(createImageBitmap).toHaveBeenCalledExactlyOnceWith(expect.any(Blob), {
        colorSpaceConversion: 'none', imageOrientation: 'none',
      })
      expect(close).toHaveBeenCalledOnce()
      expect(OffscreenCanvas).not.toHaveBeenCalled()
      expect(result).toEqual({ bytes: input, beforeBytes: input.length, afterBytes: input.length })
    } finally { vi.unstubAllGlobals() }
  })

  it('retries decoding when the browser rejects the orientation option', async () => {
    const close = vi.fn()
    const createImageBitmap = vi.fn(async () => ({ width: 1024, height: 512, close }))
      .mockRejectedValueOnce(new TypeError('Unsupported imageOrientation'))
    vi.stubGlobal('createImageBitmap', createImageBitmap)
    try {
      const input = fixture()
      const result = await optimizeGlbInBrowser(input, browserOptions)
      expect(createImageBitmap).toHaveBeenCalledTimes(2)
      expect(createImageBitmap).toHaveBeenNthCalledWith(2, expect.any(Blob), { colorSpaceConversion: 'none' })
      expect(close).toHaveBeenCalledOnce()
      expect(result.bytes).toEqual(input)
    } finally { vi.unstubAllGlobals() }
  })

  it.each([3, 500, 800])('keeps the 4096-to-1024 resize with %i encoded bytes', async size => {
    const close = vi.fn(), drawImage = vi.fn()
    vi.stubGlobal('createImageBitmap', async () => ({ width: 4096, height: 2048, close }))
    vi.stubGlobal('OffscreenCanvas', class {
      getContext() { return { drawImage } }
      async convertToBlob() { return new Blob([new Uint8Array(size)], { type: 'image/webp' }) }
    })
    try {
      const input = fixture(512)
      const result = await optimizeGlbInBrowser(input, browserOptions)
      expect(close).toHaveBeenCalledOnce()
      expect(drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0, 1024, 512)
      expect(result.beforeBytes).toBe(input.length)
      expect(result.afterBytes).toBe(result.bytes.length)
      if (size >= 500) expect(result.afterBytes).toBeGreaterThan(result.beforeBytes)
      const { doc, view } = unpack(result.bytes)
      expect(doc.images[0].mimeType).toBe('image/webp')
      expect(view(1)).toEqual(new Uint8Array(size))
    } finally { vi.unstubAllGlobals() }
  })
})
