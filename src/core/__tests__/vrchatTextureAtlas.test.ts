import { describe, expect, it } from 'vitest'
import { buildUnityPackage, unityPackageStem } from '../unityPackage'
import {
  ATLAS_PRESETS, generateAtlasUnityBundle, normalizeAtlasInput, packTextureAtlas,
  type AtlasPackInput, type AtlasSlotInput,
} from '../vrchatTextureAtlas'

const base: AtlasPackInput = { atlasName: '小物', atlasSize: 512, padding: 4, grid: '2x2', slots: [] }
function custom(id: string, pixels: number[], width = 1): AtlasSlotInput {
  const image = { width, height: pixels.length / (4 * width), rgba: Uint8ClampedArray.from(pixels) }
  return { id, name: id, source: { kind: 'custom', image } }
}
const solid = custom('blue', [0, 0, 255, 255])
const gradient = custom('gradient', [
  0, 0, 0, 0, 255, 0, 0, 0,
  0, 255, 0, 0, 255, 255, 0, 255,
], 2)
type Result = ReturnType<typeof packTextureAtlas>
function pixel({ image }: Result, x: number, y: number) {
  const index = (y * image.width + x) * 4
  return Array.from(image.rgba.subarray(index, index + 4))
}

describe('atlas packing', () => {
  it('normalizes invalid settings, pads, trims and leaves inputs untouched', () => {
    const input = { ...base, atlasName: '  ', grid: 'bad', atlasSize: 1, padding: -1, slots: [solid] }
    const normalized = normalizeAtlasInput(input as AtlasPackInput)
    expect(normalized).toMatchObject({ atlasName: 'TextureAtlas', grid: '2x2', atlasSize: 1024, padding: 4 })
    expect(normalized.slots.map(s => s.source.kind)).toEqual(['custom', 'empty', 'empty', 'empty'])
    expect(input.slots).toHaveLength(1)
    expect(normalizeAtlasInput({ ...base, slots: Array(20).fill(solid) }).slots).toHaveLength(4)
    expect(normalizeAtlasInput({ ...base, grid: '4x4' }).slots).toHaveLength(16)
  })

  it('keeps malformed sources transparent and reports a minimum of one draw call', () => {
    const result = packTextureAtlas({ ...base, slots: [
      { ...solid, source: { kind: 'preset', presetIndex: -1 } }, custom('bad', [1, 2, 3]), custom('zero', []),
    ] })
    expect(result.image.rgba.every(v => v === 0)).toBe(true)
    expect(result.stats).toMatchObject({ activeSlots: 0, totalSlots: 4, drawCallBefore: 1, drawCallAfter: 1, drawCallReduction: 0 })
    expect(result.entries).toHaveLength(4)
  })

  it('bilinearly interpolates premultiplied colors at pixel centers and encodes deterministic PNGs', () => {
    const input = { ...base, padding: 0 as const, slots: [gradient] }
    const result = packTextureAtlas(input)
    expect(pixel(result, 127, 128)).toEqual([255, 255, 0, 64])
    expect(pixel(result, 255, 255)).toEqual([255, 255, 0, 255])
    expect(pixel(result, 256, 255)).toEqual([0, 0, 0, 0])
    expect(Array.from(result.png.slice(0, 8))).toEqual([137, 80, 78, 71, 13, 10, 26, 10])
    expect(result.png).toEqual(packTextureAtlas(input).png)
  })

  it('averages every pixel in a 4:1 reduction', () => {
    const stripes = custom('stripes', Array.from({ length: 1024 }, (_, x) => {
      const value = x % 4 === 0 ? 255 : 0
      return [value, value, value, 255]
    }).flat(), 1024)
    const result = packTextureAtlas({ ...base, padding: 0, slots: [stripes] })
    for (let x = 0; x < 256; x++) expect(pixel(result, x, 0)).toEqual([64, 64, 64, 255])
  })

  it('keeps white edges bright when interpolating against transparent black', () => {
    const edge = custom('edge', [0, 0, 0, 0, 255, 255, 255, 255], 2)
    const result = packTextureAtlas({ ...base, padding: 0, slots: [edge] })
    expect(pixel(result, 127, 0)).toEqual([255, 255, 255, 127])
    expect(pixel(result, 128, 0)).toEqual([255, 255, 255, 128])
  })

  it('weights fractional overlaps by alpha when reducing a 384px column', () => {
    const column = custom('column', [0, 0, 0, 0, 255, 255, 255, 255, ...Array(382 * 4).fill(0)])
    const result = packTextureAtlas({ ...base, padding: 0, slots: [column] })
    expect(pixel(result, 0, 0)).toEqual([255, 255, 255, 85])
    expect(pixel(result, 0, 1)).toEqual([255, 255, 255, 85])
    expect(pixel(result, 0, 2)).toEqual([0, 0, 0, 0])
  })

  it('downsamples a non-square source and clamps a single-pixel axis', () => {
    const stripes = custom('stripes', Array.from({ length: 512 }, (_, i) => [i % 2 * 200, 0, 20, 255]).flat(), 512)
    const result = packTextureAtlas({ ...base, padding: 0, slots: [stripes] })
    expect(pixel(result, 10, 255)).toEqual([100, 0, 20, 255])
  })

  it.each([2, 4, 8] as const)('extrudes all borders and corners through %i pixels without touching neighbors', padding => {
    const result = packTextureAtlas({ ...base, padding, slots: [gradient, solid, solid] })
    const last = 255 - padding
    for (const x of [0, padding - 1, 128, last + 1, 255]) {
      for (const y of [0, padding - 1, 128, last + 1, 255]) {
        const clamp = (n: number) => Math.max(padding, Math.min(last, n))
        expect(pixel(result, x, y)).toEqual(pixel(result, clamp(x), clamp(y)))
      }
    }
    expect(pixel(result, 255, 255)).toEqual([255, 255, 0, 255])
    expect(pixel(result, 256, 255)).toEqual([0, 0, 255, 255])
    expect(pixel(result, 255, 256)).toEqual([0, 0, 255, 255])
    expect(pixel(result, 256, 256)).toEqual([0, 0, 0, 0])
  })

  it('maps inner pixel bounds to bottom-left Unity UVs even for empty slots', () => {
    const result = packTextureAtlas(base)
    expect(result.entries[0].px).toEqual({ x: 4, y: 4, width: 248, height: 248 })
    expect(result.entries[0].uv).toEqual({
      uMin: 4 / 512, uMax: 252 / 512, vMin: 260 / 512, vMax: 508 / 512,
      offsetX: 4 / 512, offsetY: 260 / 512, scaleX: 248 / 512, scaleY: 248 / 512,
    })
    expect(result.entries[3].uv).toMatchObject({ offsetX: 260 / 512, offsetY: 4 / 512 })
  })

  it('packs 16 row-major cells and estimates BC7 and ASTC with mipmaps', () => {
    const slots = Array.from({ length: 16 }, (_, i) => custom(String(i), [i, 1, 2, 255]))
    const result = packTextureAtlas({ ...base, grid: '4x4', atlasSize: 1024, padding: 0, slots })
    result.entries.forEach(({ px, uv }, i) => {
      expect(pixel(result, i % 4 * 256, Math.floor(i / 4) * 256)).toEqual([i, 1, 2, 255])
      expect(uv.offsetY).toBe(0.75 - px.y / 1024)
    })
    expect(result.entries[15].uv).toMatchObject({ offsetX: 0.75, offsetY: 0, scaleX: 0.25, scaleY: 0.25 })
    expect(result.stats).toMatchObject({ activeSlots: 16, totalSlots: 16, drawCallBefore: 16, drawCallAfter: 1, drawCallReduction: 15 })
    expect(result.stats.estimatedPcVramMiB).toBeCloseTo(4 / 3)
    expect(result.stats.estimatedQuestVramMiB).toBeCloseTo(16 / 27)
  })

  it('renders preset images in both grids', () => {
    expect(ATLAS_PRESETS.map(p => p.grid)).toEqual(['2x2', '2x2', '4x4'])
    for (const preset of ATLAS_PRESETS) {
      const result = packTextureAtlas({ ...preset, atlasSize: 512 })
      expect(result.stats.activeSlots).toBe(4)
      expect(result.image.rgba.some(v => v > 0)).toBe(true)
    }
  })
})

describe('Unity atlas export', () => {
  const result = packTextureAtlas({ ...base, slots: [solid] })
  it('disambiguates Unicode names and emits safe identifiers and structured metadata only', () => {
    const names = ['小物', '衣装', '123 Atlas', '🔥', '9"/../危険']
    const filenames = names.map(atlasName => {
      const [json, script, guide] = generateAtlasUnityBundle({ ...result, atlasName })
      const stem = unityPackageStem(atlasName, 'TextureAtlas')
      expect(json.filename).toBe(stem + '_AtlasUvMap.json')
      expect(JSON.parse(json.content)).toMatchObject({ atlasName, unityUvOrigin: 'bottom-left', entries: result.entries, stats: result.stats })
      expect(json.content).not.toContain('rgba')
      expect(script.content).toMatch(/public static class [A-Za-z_][A-Za-z0-9_]*_AtlasSetupEditor/)
      expect(script.content).toContain('VRForge/Atlas/' + stem)
      expect(script.content).toContain('TextureImporterFormat.ASTC_6x6')
      expect(script.content).toContain('importer.maxTextureSize = 512')
      expect(script.content).toContain('mipmapEnabled = true')
      expect(script.content).toContain('material.mainTexture')
      expect(script.content.match(/new Rect\(/g)).toHaveLength(4)
      expect(guide.content).toContain('Offset X')
      expect(guide.content).toContain('Quest')
      return json.filename
    })
    expect(new Set(filenames).size).toBe(names.length)
  })

  it('packages the exact PNG path used by the editor script', () => {
    const files = generateAtlasUnityBundle(result)
    const stem = unityPackageStem(result.atlasName, 'TextureAtlas')
    const rootFolder = 'Assets/VRForge/Atlas/' + stem
    const pkg = buildUnityPackage([
      { relativePath: JSON.parse(files[0].content).png, content: result.png },
      ...files.map(({ filename, content }) => ({ relativePath: (filename.endsWith('.cs') ? 'Editor/' : '') + filename, content })),
    ], { rootFolder })
    expect(pkg.manifest).toHaveLength(4)
    const png = pkg.manifest.find(m => m.importer === 'TextureImporter')!
    expect(files[1].content).toContain('"' + png.assetPath + '"')
    expect(pkg.manifest).toContainEqual(expect.objectContaining({
      assetPath: rootFolder + '/Editor/' + stem + '_AtlasSetupEditor.cs', importer: 'MonoImporter',
    }))
  })
})
