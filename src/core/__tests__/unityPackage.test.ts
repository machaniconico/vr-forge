import { gunzipSync, strFromU8, strToU8 } from 'fflate'
import { expect, it } from 'vitest'
import {
  buildUnityMeta, buildUnityPackage, deterministicUnityGuid, encodeTarArchive, normalizeUnityAssetPath,
  unityPackageStem,
} from '../unityPackage'
import { AVATAR_GIMMICK_PRESETS, generateAvatarGimmickBundle } from '../vrchatAvatarGimmick'

function unpack(tar: Uint8Array) {
  const files = new Map<string, Uint8Array>()
  let offset = 0
  while (offset < tar.length - 1024) {
    const header = tar.slice(offset, offset + 512)
    const field = (start: number, length: number) => strFromU8(header.subarray(start, start + length)).split('\0')[0]
    expect(field(257, 6)).toBe('ustar')
    expect(header[262]).toBe(0)
    expect(field(263, 2)).toBe('00')
    expect(field(156, 1)).toBe('0')
    expect(field(136, 12)).toBe('00000000000')
    const checksum = parseInt(field(148, 8), 8)
    header.fill(32, 148, 156)
    expect(header.reduce((sum, b) => sum + b, 0)).toBe(checksum)
    const prefix = field(345, 155)
    const path = (prefix ? prefix + '/' : '') + field(0, 100)
    expect(files.has(path)).toBe(false)
    expect(field(124, 12)).toMatch(/^[0-7]{11}$/)
    const length = parseInt(field(124, 12), 8)
    offset += 512
    const end = offset + length
    files.set(path, tar.slice(offset, end))
    offset += Math.ceil(length / 512) * 512
    expect(tar.subarray(end, offset).every(b => !b)).toBe(true)
  }
  expect(tar.length - offset).toBe(1024)
  expect(tar.subarray(offset).every(b => !b)).toBe(true)
  return files
}

it('round-trips deterministic gzip, Unity triples, UTF-8 lengths and unmodified binary views', () => {
  const binary = Uint8Array.from({ length: 515 }, (_, i) => i).subarray(1, 514)
  const entries = [
    { relativePath: '小物.glb', content: binary },
    { relativePath: 'Editor/Setup.cs', content: '// 設定' },
  ]
  const options = { rootFolder: 'Assets/VRForge/Props' }
  const result = buildUnityPackage(entries, options)
  expect(result.bytes).toEqual(buildUnityPackage(entries, options).bytes)
  expect(result.bytes.slice(4, 8)).toEqual(new Uint8Array(4))
  const tar = gunzipSync(result.bytes)
  expect(tar.length).toBe(result.uncompressedBytes)
  const files = unpack(tar)
  expect(files.size).toBe(6)
  expect(result.manifest).toHaveLength(2)
  result.manifest.forEach(({ guid, assetPath, byteLength, importer }, i) => {
    const { relativePath, content } = entries[i]
    const bytes = typeof content === 'string' ? strToU8(content) : content
    expect(assetPath).toBe(options.rootFolder + '/' + relativePath)
    expect(guid).toBe(deterministicUnityGuid(assetPath))
    expect(byteLength).toBe(bytes.length)
    expect(importer).toBe(i ? 'MonoImporter' : 'DefaultImporter')
    expect(files.get(guid + '/pathname')).toEqual(strToU8(assetPath))
    expect(files.get(guid + '/asset')).toEqual(bytes)
    expect(strFromU8(files.get(guid + '/asset.meta')!)).toContain(`fileFormatVersion: 2\nguid: ${guid}\n${importer}:\n`)
  })
})

it('encodes empty and exact-block files and splits long UTF-8 ustar paths on a slash', () => {
  const path = '素材'.repeat(20) + '/name'
  const files = unpack(encodeTarArchive([
    { path, bytes: new Uint8Array(512) }, { path: 'empty', bytes: new Uint8Array() },
  ]))
  expect(files.get(path)).toHaveLength(512)
  expect(files.get('empty')).toHaveLength(0)
  expect(() => encodeTarArchive([{ path: 'a'.repeat(101), bytes: new Uint8Array() }])).toThrow()
})

it('canonicalizes roots and hashes normalized paths with nonzero lowercase GUIDs', () => {
  const path = 'Assets/VRForge/雪.png'
  expect(normalizeUnityAssetPath('雪.png', 'VRForge')).toBe(path)
  expect(normalizeUnityAssetPath('Assets\\VRForge\\雪.png', 'Assets/Other')).toBe(path)
  expect(normalizeUnityAssetPath('雪.png', 'Assets\\VRForge')).toBe(path)
  const guid = deterministicUnityGuid(path)
  expect(guid).toBe('67623db8f2ef98ce4e07fbe3980c6654')
  expect(guid).toMatch(/^[a-f0-9]{32}$/)
  expect(guid).not.toBe('0'.repeat(32))
  expect(guid).toBe(deterministicUnityGuid('VRForge\\雪.png'))
  expect(guid).not.toBe(deterministicUnityGuid('VRForge/雨.png'))
})

it.each([
  ['帽子', '眼鏡', 'ForgeXR'],
  ['肌 MatCap', '金属 MatCap', 'MatCap'],
] as const)('gives %s and %s distinct stems, asset paths and GUIDs', (first, second, base) => {
  const stems = [first, second].map(name => {
    const stem = unityPackageStem(' ' + name + ' ')
    expect(stem).toMatch(new RegExp('^' + base + '_[a-f0-9]{6}$'))
    expect(stem).toBe(unityPackageStem(name))
    return stem
  })
  expect(new Set(stems).size).toBe(2)
  const manifest = stems.flatMap(stem => buildUnityPackage([
    { relativePath: stem + '.png', content: '' },
    { relativePath: 'README.md', content: '' },
  ], { rootFolder: 'Assets/VRForge/' + stem }).manifest)
  expect(new Set(manifest.map(item => item.assetPath.toLowerCase())).size).toBe(manifest.length)
  expect(new Set(manifest.map(item => item.guid)).size).toBe(manifest.length)
})

it.each([
  ['C++', 'C#'],
  ['!!!', '???'],
  ['a'.repeat(48) + '1', 'a'.repeat(48) + '2'],
  ['帽/子', '帽\\子'],
])('distinguishes lossy display names %s and %s', (first, second) => {
  const stems = [unityPackageStem(first), unityPackageStem(second)]
  for (const stem of stems) expect(stem).toMatch(/_[a-f0-9]{6}$/)
  expect(stems[0]).not.toBe(stems[1])
})

it('distinguishes names that differ by a hyphen removed or replaced during sanitization', () => {
  expect(unityPackageStem('C-')).not.toBe(unityPackageStem('C'))
  expect(unityPackageStem('a-b')).not.toBe(unityPackageStem('a_b'))
})

it('keeps 48-character names distinct within the 47-character avatar class stem cap', () => {
  const prefix = 'a'.repeat(47)
  const first = unityPackageStem(prefix + '1')
  const second = unityPackageStem(prefix + '2')
  expect(first).not.toBe(second)
  expect(first.length).toBeLessThanOrEqual(47)
  expect(second.length).toBeLessThanOrEqual(47)
})

it('preserves clean ASCII stems and sanitizes the fallback for blank names', () => {
  expect(unityPackageStem('CyberMatCap')).toBe('CyberMatCap')
  expect(unityPackageStem('Nova Avatar')).toBe('NovaAvatar')
  expect(unityPackageStem('')).toBe('ForgeXR')
  expect(unityPackageStem('   ', 'toon-ramp')).toBe('toon_ramp')
})

it('retains the complete suffix in avatar C# names even with a long sanitized base', () => {
  const name = 'a'.repeat(39) + ' MatCap 肌'
  const stem = unityPackageStem(name)
  expect(stem).toMatch(/^[A-Za-z0-9_]{1,48}$/)
  expect(stem).toBe('a'.repeat(39) + 'M_01ae96')
  const script = generateAvatarGimmickBundle({ ...AVATAR_GIMMICK_PRESETS[0], avatarName: stem })
    .find(file => file.language === 'csharp')
  expect(script?.filename).toBe(stem + '_SetupEditor.cs')
  expect(script?.content).toContain('public static class ' + stem + '_SetupEditor')
})

it('can hash display names containing characters disallowed in Unity paths', () => {
  const stem = unityPackageStem('帽子: 春')
  expect(stem).toMatch(/^ForgeXR_[a-f0-9]{6}$/)
  expect(stem).not.toBe(unityPackageStem('帽子: 夏'))
})

it('rejects traversal, controls, invalid Windows names and empty segments including in roots', () => {
  for (const path of ['', '/a', 'a/', 'Assets/', 'a//b', '.', '..', './a', 'x/../b', '..\\a', 'x./a',
    'a /b', 'a.', 'a ', 'a\0b', 'a\nb', 'a\tb', 'a\u007fb', 'C:\\file', ...Array.from(':*?"<>|', c => 'a' + c)]) {
    expect(() => normalizeUnityAssetPath(path), path).toThrow()
    expect(() => normalizeUnityAssetPath('ok.txt', path), path).toThrow()
  }
})

it('rejects empty packages and case-insensitive collisions after normalization', () => {
  expect(() => buildUnityPackage([])).toThrow()
  expect(() => buildUnityPackage([
    { relativePath: 'Logo.PNG', content: '' }, { relativePath: 'Assets\\UI\\logo.png', content: '' },
  ], { rootFolder: 'UI' })).toThrow()
})

it.each(['CON.png', 'prn', 'AuX.tar.gz', 'NuL.txt/folder', 'COM1', 'com9.png', 'LPT1/folder', 'lpt9.txt'])(
  'rejects the Windows device name in %s',
  path => {
    expect(() => buildUnityPackage([{ relativePath: 'Assets/VRForge/' + path, content: '' }])).toThrow()
    expect(() => normalizeUnityAssetPath('image.png', 'VRForge/' + path)).toThrow()
  },
)

it('rejects case-insensitive file and folder prefix collisions in either entry order', () => {
  const entries = [
    { relativePath: 'Assets/VRForge/x', content: '' },
    { relativePath: 'X/y.png', content: '' },
  ]
  const options = { rootFolder: 'Assets/VRForge' }
  expect(() => buildUnityPackage(entries, options)).toThrow()
  expect(() => buildUnityPackage([...entries].reverse(), options)).toThrow()
  expect(buildUnityPackage([
    entries[1], { relativePath: 'x/z.png', content: '' }, { relativePath: 'x.png', content: '' },
  ], options).manifest).toHaveLength(3)
})

const guid = deterministicUnityGuid('image.png')
it.each([
  ['albedo', 'png', 0, 1, 0, 0, 1],
  ['normal', 'JPG', 1, 0, 0, 0, 1],
  ['linear-mask', 'jpeg', 0, 0, 0, 0, 1],
  ['icon', 'png', 0, 1, 1, 1, 0],
  ['matcap', 'tga', 0, 1, 0, 1, 1],
  ['toon-ramp', 'png', 0, 1, 0, 1, 0],
] as const)('writes %s texture settings and Android ASTC 6x6', (role, ext, type, srgb, alpha, wrap, mip) => {
  const { yaml, importer } = buildUnityMeta(guid, 'image.' + ext, role)
  expect(importer).toBe('TextureImporter')
  expect(yaml).toContain(`  textureType: ${type}\n`)
  expect(yaml).toContain(`  alphaIsTransparency: ${alpha}\n`)
  expect(yaml).not.toMatch(/^  (?:mipmapEnabled|wrapMode):/m)
  expect(yaml).toContain(`  mipmaps:\n    enableMipMap: ${mip}\n    sRGBTexture: ${srgb}\n`)
  for (const axis of 'UVW') expect(yaml).toContain(`    wrap${axis}: ${wrap}\n`)
  expect(yaml).toMatch(/buildTarget: Android\n[^-]*textureFormat: 50\n[^-]*overridden: 1/)
})

it.each(['cs', 'shader', 'glb', 'json', 'md', 'txt', 'other'])('selects the importer for .%s', ext => {
  const importer = ext === 'cs' ? 'MonoImporter' : ext === 'shader' ? 'ShaderImporter' : 'DefaultImporter'
  const meta = buildUnityMeta(guid, 'asset.' + ext)
  expect(meta.importer).toBe(importer)
  expect(meta.yaml).toContain(`fileFormatVersion: 2\nguid: ${guid}\n${importer}:\n  externalObjects: {}`)
})
