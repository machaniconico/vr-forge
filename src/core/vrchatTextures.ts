import { zlibSync } from 'fflate'
import { clamp } from './spatialMath'
import { safeName } from './safeName'

export interface RgbaImage { width: number; height: number; rgba: Uint8ClampedArray }
type Size = 256 | 512
type World = {
  kind: 'world-pbr'; size: Size | 1024
  pattern: 'cyber-tile' | 'wood-planks' | 'tatami-grid' | 'neon-panel' | 'concrete-panel'
  primaryHex: string; secondaryHex: string; accentHex: string; repeat: number; roughnessBase: number
}
export type WorldPbrPattern = World['pattern']
type Icon = {
  kind: 'expression-icon'; size: Size
  emblem: 'toggle' | 'outfit' | 'light' | 'audio' | 'wings' | 'camera' | 'sparkle' | 'lock'
  frame: 'circle' | 'rounded' | 'hex'; bgHex: string; fgHex: string; accentHex: string
}
export type VrchatTextureInput = { name?: string } & (World | Icon | {
  kind: 'matcap'; size: Size | 1024; style: 'metallic' | 'ceramic' | 'toon-rim' | 'hologram'
  baseHex: string; rimHex: string; specularPower: number; ambient: number
} | {
  kind: 'toon-ramp'; size: Size; shadowHex: string; midHex: string; litHex: string; steps: number; softness: number
} | {
  kind: 'emission-mask'; size: Size; pattern: 'circuit' | 'hex-grid' | 'scanline' | 'pulse-ring'
  fgHex: string; bgHex: string; density: number; thickness: number
})
export type VrchatTextureKind = VrchatTextureInput['kind']

export const rgbHex = (rgb: number) => '#' + rgb.toString(16).padStart(6, '0')

export const VRCHAT_TEXTURE_PRESETS = [
  { name: 'Arctic Steel', kind: 'matcap', size: 512, style: 'metallic', baseHex: rgbHex(0x7091bd), rimHex: rgbHex(0xbcffff), specularPower: 48, ambient: 0.22 },
  { name: 'Peach Skin', kind: 'toon-ramp', size: 256, shadowHex: rgbHex(0x925577), midHex: rgbHex(0xf3ad9b), litHex: rgbHex(0xfff4df), steps: 3, softness: 0.24 },
  { name: 'Wardrobe', kind: 'expression-icon', size: 256, emblem: 'outfit', frame: 'rounded', bgHex: rgbHex(0x222445), fgHex: rgbHex(0xffffff), accentHex: rgbHex(0xef96d4) },
  { name: 'AudioLink Traces', kind: 'emission-mask', size: 512, pattern: 'circuit', fgHex: rgbHex(0xffffff), bgHex: rgbHex(0x000000), density: 6, thickness: 0.12 },
  { name: 'Night Platform', kind: 'world-pbr', size: 512, pattern: 'neon-panel', primaryHex: rgbHex(0x343949), secondaryHex: rgbHex(0x121322), accentHex: rgbHex(0x46fdf1), repeat: 4, roughnessBase: 0.42 },
] satisfies VrchatTextureInput[]

type RGB = [number, number, number]
const validHex = (s: unknown) => typeof s === 'string' && (/^#?[\da-f]{6}$/i.test(s) || /^#?[\da-f]{3}$/i.test(s))
export function parseHexColor(hex: string, fallback: RGB = [0, 0, 0]): RGB {
  if (!validHex(hex)) return fallback
  const digits = hex.replace('#', '')
  const n = parseInt(digits.length === 3 ? digits.replace(/./g, '$&$&') : digits, 16)
  return [n >> 16, (n >> 8) & 255, n & 255]
}

function bounded(n: number, lo: number, hi: number) {
  return Number.isFinite(n) ? clamp(n, lo, hi) : lo
}
export function normalizeTextureInput(input: VrchatTextureInput): VrchatTextureInput {
  const t = { ...input }
  for (const [key, value] of Object.entries(t)) {
    if (key.endsWith('Hex') && !validHex(value)) Object.assign(t, { [key]: rgbHex(0x000000) })
  }
  if (t.size !== 512 && !(t.size === 1024 && (t.kind === 'matcap' || t.kind === 'world-pbr'))) t.size = 256
  switch (t.kind) {
    case 'matcap':
      t.specularPower = bounded(t.specularPower, 4, 128)
      t.ambient = bounded(t.ambient, 0, 0.6)
      break
    case 'toon-ramp':
      t.steps = Math.round(bounded(t.steps, 2, 6))
      t.softness = bounded(t.softness, 0, 1)
      break
    case 'emission-mask':
      t.density = Math.round(bounded(t.density, 2, 16))
      t.thickness = bounded(t.thickness, 0.05, 0.5)
      break
    case 'world-pbr':
      t.repeat = Math.round(bounded(t.repeat, 2, 12))
      t.roughnessBase = bounded(t.roughnessBase, 0.1, 0.95)
  }
  return t
}

const tau = 2 * Math.PI
const fract = (n: number) => n - Math.floor(n)
const unit = (n: number) => clamp(n, 0, 1)
const mix = (a: RGB, b: RGB, t: number): RGB => [
  a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t,
]
const white: RGB = [255, 255, 255]
function image(width: number, height = width): RgbaImage {
  return { width, height, rgba: new Uint8ClampedArray(width * height * 4) }
}
function put(img: RgbaImage, i: number, color: RGB, opacity = 1) {
  img.rgba.set(color, i * 4)
  img.rgba[i * 4 + 3] = opacity * 255
}

// Signed distances in a [-1,1] square, with negative values inside the shape.
function emblemDistance(emblem: Icon['emblem'], x: number, y: number) {
  const u = Math.abs(x)
  const box = (w: number, h: number, cy = 0) => Math.max(u - w, Math.abs(y - cy) - h)
  const disc = (r: number, cy = 0) => Math.hypot(x, y - cy) - r
  switch (emblem) {
    case 'toggle':
      return Math.min(Math.abs(Math.hypot(Math.max(0, u - 0.24), y) - 0.26) - 0.045, Math.hypot(x - 0.24, y) - 0.16)
    case 'outfit':
      return Math.max(Math.min(box(0.31, 0.42), Math.abs(y + 0.57 - u * 0.76) - 0.15),
        u - 0.56, -0.42 - y, -disc(0.16, -0.42))
    case 'light':
      return Math.min(disc(0.32, -0.12), box(0.15, 0.1, 0.19), box(0.12, 0.05, 0.41))
    case 'audio':
      return Math.max(Math.abs(u - Math.round(u / 0.22) * 0.22) - 0.064, u - 0.51, Math.abs(y) - 0.5 + u * 0.8)
    case 'wings':
      return Math.max(0.035 - u, u - 0.59, -y - u * 0.9 + 0.09, y + u * 0.62 - 0.46 + 0.12 * fract(u * 6))
    case 'camera':
      return Math.min(Math.max(Math.min(box(0.5, 0.31, 0.04), box(0.2, 0.1, -0.31)), -disc(0.23, 0.04)), disc(0.14, 0.04))
    case 'sparkle':
      return Math.min(0.4 * (Math.sqrt(u) + Math.sqrt(Math.abs(y)) - 0.75), Math.abs(x - 0.36) + Math.abs(y + 0.34) - 0.13)
    case 'lock':
      return Math.min(Math.max(box(0.36, 0.25, 0.18), -disc(0.08, 0.18)), Math.max(y, Math.abs(Math.hypot(x, Math.min(y + 0.2, 0)) - 0.23) - 0.06))
  }
}
// A regular hexagon with horizontal top and bottom edges.
const flatHex = (x: number, y: number) => Math.max(Math.abs(y), Math.abs(x) * Math.sqrt(3) / 2 + Math.abs(y) / 2)

function render(t: Exclude<VrchatTextureInput, World>) {
  const n = t.size
  const img = image(n, t.kind === 'toon-ramp' ? n / 8 : n)
  const coverage = (d: number) => unit(0.5 - d * n / 2)
  if (t.kind === 'toon-ramp') {
    const shadow = parseHexColor(t.shadowHex), mid = parseHexColor(t.midHex), lit = parseHexColor(t.litHex)
    const shade = (v: number) => v < 0.5 ? mix(shadow, mid, 2 * v) : mix(mid, lit, 2 * v - 1)
    for (let x = 0; x < n; x++) {
      const v = x / (n - 1) * (t.steps - 1)
      const f = t.softness ? unit((fract(v) - 0.5) / t.softness + 0.5) : Math.round(fract(v))
      put(img, x, shade((Math.floor(v) + f) / (t.steps - 1)))
    }
    for (let y = 1; y < img.height; y++) img.rgba.copyWithin(y * n * 4, 0, n * 4)
    return img
  }
  const bg = parseHexColor(t.kind === 'matcap' ? t.baseHex : t.bgHex)
  const fg = parseHexColor(t.kind === 'matcap' ? t.rimHex : t.fgHex)
  const accent = t.kind === 'expression-icon' ? parseHexColor(t.accentHex) : white
  for (let i = 0; i < n * n; i++) {
    const x = ((i % n) + 0.5) * 2 / n - 1, y = (Math.floor(i / n) + 0.5) * 2 / n - 1
    const r = Math.hypot(x, y)
    if (t.kind === 'matcap') {
      const z = Math.sqrt(Math.max(0, 1 - r * r))
      const light = unit(0.72 * z - 0.4 * x - 0.56 * y)
      const spec = light ** t.specularPower
      const rim = (1 - z) ** 2
      let diffuse = light, edge = rim
      switch (t.style) {
        case 'metallic': diffuse = 0.5 + 0.42 * Math.sin(9 * y * z + 2 * x); break
        case 'ceramic': diffuse = 0.3 + 0.7 * light; edge *= 0.4; break
        case 'toon-rim': diffuse = light > 0.48 ? 0.95 : 0.4; edge = z < 0.38 ? 1 : 0; break
        case 'hologram': edge = unit(rim + 0.45 + 0.4 * Math.sin(15 * z + 6 * x)); break
      }
      const body = mix([0, 0, 0], bg, t.ambient + (1 - t.ambient) * diffuse)
      put(img, i, mix(mix(body, fg, edge), white, spec), coverage(r - 1))
    } else if (t.kind === 'expression-icon') {
      const d = t.frame === 'circle' ? r - 0.94 : t.frame === 'hex' ? flatHex(x, y) - 0.83 :
        Math.hypot(Math.max(0, Math.abs(x) - 0.66), Math.max(0, Math.abs(y) - 0.66)) - 0.26
      const frame = mix(accent, bg, coverage(d + 0.07))
      put(img, i, mix(frame, fg, coverage(emblemDistance(t.emblem, x, y))), coverage(d))
    } else {
      const a = x * t.density / 2, b = y * t.density / 2
      const u = fract(a) - 0.5, v = fract(b) - 0.5
      let distance: number
      switch (t.pattern) {
        case 'scanline': distance = Math.abs(v); break
        case 'pulse-ring': distance = Math.abs(fract(r * t.density / 2) - 0.5); break
        case 'circuit':
          distance = Math.min(Math.abs(v - clamp(u * 1.5, -0.25, 0.25)), Math.hypot(u, v) - 0.07, 0.5 - Math.abs(u))
          break
        case 'hex-grid': {
          const h = a / Math.sqrt(3)
          distance = 0.5 - Math.min(flatHex((fract(h) - 0.5) * Math.sqrt(3), v),
            flatHex((fract(h + 0.5) - 0.5) * Math.sqrt(3), fract(b + 0.5) - 0.5))
        }
      }
      put(img, i, mix(bg, fg, unit(0.5 + (t.thickness / 2 - distance) * n / t.density)))
    }
  }
  return img
}

export function generateWorldPbrSet(input: World & { name?: string }) {
  const t = normalizeTextureInput(input)
  if (t.kind !== 'world-pbr') throw new TypeError('Expected world-pbr')
  const n = t.size, period = n - 1
  const albedo = image(n), normal = image(n), roughness = image(n)
  const heights = new Float32Array(n * n)
  const primary = parseHexColor(t.primaryHex), secondary = parseHexColor(t.secondaryHex), accent = parseHexColor(t.accentHex)
  // Sample a closed interval. Integer frequencies keep the detail periodic too.
  for (let i = 0; i < heights.length; i++) {
    const x = (i % n) % period / period * t.repeat
    const y = Math.floor(i / n) % period / period * t.repeat
    const u = Math.abs(fract(x) - 0.5), v = Math.abs(fract(y) - 0.5)
    let edge = 0.5 - Math.max(u, v)
    let grain = Math.sin(tau * (3 * x + y)) * Math.cos(tau * (5 * y - x))
    let stripe = 0
    switch (t.pattern) {
      case 'wood-planks': {
        // Fit a whole number of staggered planks into each row.
        const length = t.repeat / Math.ceil(t.repeat / 2)
        const along = fract(x / length + Math.floor(y) * 0.5)
        edge = Math.min(0.5 - v, length * Math.min(along, 1 - along))
        grain = Math.sin(18 * tau * y + 2 * grain)
        stripe = 0.12 * (1 + grain)
        break
      }
      case 'tatami-grid':
        grain = Math.sin(14 * tau * (u > v ? y : x))
        stripe = unit((0.09 - edge) * 50)
        break
      case 'cyber-tile':
        edge = Math.min(edge, Math.abs(u + v - 0.77))
        stripe = unit((0.06 - Math.hypot(u - 0.34, v - 0.34)) * 80)
        break
      case 'neon-panel': stripe = unit((0.03 - Math.abs(edge - 0.09)) * 80); break
      case 'concrete-panel':
        grain *= Math.sin(tau * (13 * x + 17 * y))
        stripe = unit((0.04 - Math.hypot(u - 0.39, v - 0.39)) * 60)
    }
    const face = unit(edge * 24)
    heights[i] = face * (0.7 + 0.06 * grain - 0.17 * stripe)
    put(albedo, i, mix(mix(secondary, primary, face * (0.82 + 0.16 * grain)), accent, stripe))
    const gray = 255 * unit(t.roughnessBase + grain * 0.08 + (1 - face) * 0.15 - stripe * 0.15)
    put(roughness, i, [gray, gray, gray])
  }
  const sample = (x: number, y: number) => heights[((y + period) % period) * n + (x + period) % period]
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const dx = sample(x - 1, y) - sample(x + 1, y)
      const dy = sample(x, y + 1) - sample(x, y - 1)
      const scale = 127.5 / Math.hypot(dx, dy, 1)
      put(normal, y * n + x, [127.5 + dx * scale, 127.5 + dy * scale, 127.5 + scale])
    }
  }
  return { albedo, normal, roughness }
}

export function generateVrchatTexture(input: VrchatTextureInput) {
  const t = normalizeTextureInput(input)
  const img = t.kind === 'world-pbr' ? generateWorldPbrSet(t).albedo : render(t)
  return { ...img, filename: safeName(t.name || t.kind) + (t.kind === 'world-pbr' ? '_albedo' : '') + '.png' }
}

const crcTable = Uint32Array.from({ length: 256 }, (_, i) => {
  for (let bit = 0; bit < 8; bit++) i = (i >>> 1) ^ (i & 1 ? 0xedb88320 : 0)
  return i
})
export function encodeRgbaToPng(width: number, height: number, rgba: Uint8ClampedArray | Uint8Array): Uint8Array {
  if (![width, height].every(v => Number.isInteger(v) && v > 0 && v <= 0x7fffffff) || rgba.length !== width * height * 4)
    throw new RangeError('Invalid RGBA dimensions')
  const stride = width * 4
  const rows = new Uint8Array(rgba.length + height)
  for (let y = 0; y < height; y++) {
    // Each zero-initialized leading byte selects PNG filter None.
    rows.set(rgba.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1)
  }
  const header = new Uint8Array(13)
  const dimensions = new DataView(header.buffer)
  dimensions.setUint32(0, width)
  dimensions.setUint32(4, height)
  header.set([8, 6], 8)
  const compressed = zlibSync(rows)
  const png = new Uint8Array(8 + 3 * 12 + header.length + compressed.length)
  png.set([137, 80, 78, 71, 13, 10, 26, 10])
  const view = new DataView(png.buffer)
  let offset = 8
  function chunk(type: string, data: Uint8Array) {
    view.setUint32(offset, data.length)
    const start = offset + 4
    for (let i = 0; i < 4; i++) png[start + i] = type.charCodeAt(i)
    png.set(data, start + 4)
    const end = start + 4 + data.length
    let crc = 0xffffffff
    for (let i = start; i < end; i++) crc = crcTable[(crc ^ png[i]) & 255] ^ (crc >>> 8)
    view.setUint32(end, crc ^ 0xffffffff)
    offset = end + 4
  }
  chunk('IHDR', header)
  chunk('IDAT', compressed)
  chunk('IEND', new Uint8Array())
  return png
}

export function pngToDataUrl(png: Uint8Array): string {
  let url = 'data:image/png;base64,'
  // Multiple of three so only the last block needs base64 padding.
  const block = 3 * 8192
  for (let i = 0; i < png.length; i += block) url += btoa(String.fromCharCode(...png.subarray(i, i + block)))
  return url
}
