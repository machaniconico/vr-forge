import { crc32, inflateSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { zipBundle } from '../../lib/tauriBridge'
import { encodeRgbaToPng, generateVrchatTexture, generateWorldPbrSet, normalizeTextureInput,
  parseHexColor, pngToDataUrl, VRCHAT_TEXTURE_PRESETS, type VrchatTextureInput } from '../vrchatTextures'

const [metal, ramp, icon, mask, world] = VRCHAT_TEXTURE_PRESETS
describe('PNG', () => {
  it('writes big endian dimensions, valid chunk CRCs and unfiltered RGBA scanlines', () => {
    const rgba = Uint8ClampedArray.from({ length: 4 * 257 * 3 }, (_, i) => i % 256)
    const png = encodeRgbaToPng(257, 3, rgba)
    const bytes = Buffer.from(png)
    expect([...bytes.subarray(0, 8)]).toEqual([137,80,78,71,13,10,26,10])
    let start = 8
    for (const type of ['IHDR', 'IDAT', 'IEND']) {
      const length = bytes.readUInt32BE(start)
      expect(bytes.toString('ascii', start + 4, start + 8)).toBe(type)
      const end = start + 8 + length
      expect(bytes.readUInt32BE(end)).toBe(crc32(bytes.subarray(start + 4, end)))
      const data = bytes.subarray(start + 8, end)
      if (type === 'IHDR') expect([...data]).toEqual([0,0,1,1,0,0,0,3,8,6,0,0,0])
      if (type === 'IDAT') {
        const rows = inflateSync(data)
        expect(rows.length).toBe(3 * 1029)
        for (let y = 0; y < 3; y++) {
          expect(rows[y * 1029]).toBe(0)
          expect(rows.subarray(y * 1029 + 1, (y + 1) * 1029)).toEqual(Buffer.from(rgba.subarray(y * 1028, (y + 1) * 1028)))
        }
      }
      if (type === 'IEND') expect(length).toBe(0)
      start = end + 4
    }
    expect(start).toBe(bytes.length)
    expect(pngToDataUrl(png)).toMatch(/^data:image\/png;base64,iVBORw0KGgo/)
    const large = new Uint8Array(100001).fill(255)
    expect(pngToDataUrl(large)).toBe('data:image/png;base64,' + Buffer.from(large).toString('base64'))
  })
  it('rejects mismatched buffers and nonpositive dimensions', () => {
    for (const width of [0, -1, NaN, 1.5, 1]) expect(() => encodeRgbaToPng(width, 1, new Uint8Array())).toThrow(RangeError)
  })
})

it('sanitizes invalid colors and nonfinite values without mutating the input', () => {
  expect(parseHexColor('#AbC')).toEqual([170,187,204])
  expect(parseHexColor('00ff11')).toEqual([0,255,17])
  expect(parseHexColor('#ffxx00')).toEqual([0,0,0])
  if (metal.kind !== 'matcap' || mask.kind !== 'emission-mask') throw Error()
  const input = { ...metal, ambient: NaN, specularPower: Infinity, rimHex: '#xyz' }
  expect(normalizeTextureInput(input)).toMatchObject({ ambient: 0, specularPower: 4, rimHex: '#000000' })
  expect(input.ambient).toBeNaN()
  expect(normalizeTextureInput({ ...mask, density: 30, thickness: -1 })).toMatchObject({ density: 16, thickness: 0.05 })
})

function digest(input: VrchatTextureInput) {
  const { width, height, rgba, filename } = generateVrchatTexture(input)
  expect(width).toBe(input.size)
  expect(height).toBe(input.kind === 'toon-ramp' ? width / 8 : width)
  expect(rgba).toBeInstanceOf(Uint8ClampedArray)
  expect(rgba.length).toBe(width * height * 4)
  expect(filename).toMatch(/^[a-zA-Z0-9_]{1,60}\.png$/)
  expect(rgba.some((v, i) => i % 4 === 0 && v !== rgba[0])).toBe(true)
  return crc32(new Uint8Array(rgba.buffer))
}
it('renders distinct MatCaps, SDF emblems, frames and emission patterns', () => {
  if (metal.kind !== 'matcap' || icon.kind !== 'expression-icon' || mask.kind !== 'emission-mask') throw Error()
  const styles = ['metallic','ceramic','toon-rim','hologram'] as const
  const symbols = ['toggle','outfit','light','audio','wings','camera','sparkle','lock'] as const
  const frames = ['circle','rounded','hex'] as const
  const patterns = ['circuit','hex-grid','scanline','pulse-ring'] as const
  expect(new Set(styles.map(style => digest({ ...metal, style, size: 256 }))).size).toBe(4)
  expect(new Set(symbols.map(emblem => digest({ ...icon, emblem }))).size).toBe(8)
  expect(new Set(frames.map(frame => digest({ ...icon, frame }))).size).toBe(3)
  expect(new Set(patterns.map(pattern => digest({ ...mask, pattern, size: 256 }))).size).toBe(4)
  expect(generateVrchatTexture(icon).rgba[3]).toBe(0)
})
it('renders exactly the requested number of hard bands and interpolates soft ramps', () => {
  if (ramp.kind !== 'toon-ramp') throw Error()
  digest(ramp)
  const bands = (softness: number) => new Set(new Uint32Array(generateVrchatTexture({ ...ramp, size: 512, steps: 6, softness }).rgba.buffer))
  expect(bands(0).size).toBe(6)
  expect(bands(1).size).toBeGreaterThan(6)
})
for (const pattern of ['cyber-tile','wood-planks','tatami-grid','neon-panel','concrete-panel'] as const) {
  it('wraps both axes of all three maps for ' + pattern, () => {
    if (world.kind !== 'world-pbr') throw Error()
    const input = { ...world, pattern, repeat: 5, size: 256 } as const
    const set = generateWorldPbrSet(input)
    expect(digest(input)).toBe(crc32(new Uint8Array(set.albedo.rgba.buffer)))
    for (const { width, height, rgba } of Object.values(set)) {
      const pixels = new Uint32Array(rgba.buffer)
      expect(new Set(pixels).size).toBeGreaterThan(8)
      expect(width).toBe(256)
      expect(height).toBe(width)
      for (let i = 0; i < width; i++) {
        expect(pixels[i]).toBe(pixels[pixels.length - width + i])
        expect(pixels[i * width]).toBe(pixels[i * width + width - 1])
      }
    }
  })
}

it('packages all three 1024px concrete-panel PBR maps within the Desktop ZIP limit', () => {
  if (world.kind !== 'world-pbr') throw Error()
  const maps = generateWorldPbrSet({ ...world, pattern: 'concrete-panel', repeat: 10, size: 1024 })
  const zip = zipBundle(Object.entries(maps).map(([map, { width, height, rgba }]) => ({
    relativePath: 'ConcretePanel_' + map + '.png',
    content: encodeRgbaToPng(width, height, rgba),
  })))

  expect([...zip.subarray(0, 4)]).toEqual([0x50, 0x4b, 0x03, 0x04])
  expect(zip.length).toBeLessThanOrEqual(16 * 1024 * 1024)
})
