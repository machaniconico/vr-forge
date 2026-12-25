import { gzipSync, strToU8 } from 'fflate'
import { safeName } from './safeName'

export type UnityTextureRole = 'albedo' | 'normal' | 'linear-mask' | 'icon' | 'matcap' | 'toon-ramp'
export type UnityPackageEntry = {
  relativePath: string
  content: string | Uint8Array
  textureRole?: UnityTextureRole
}
export type UnityPackageManifestItem = {
  assetPath: string
  guid: string
  importer: 'TextureImporter' | 'MonoImporter' | 'ShaderImporter' | 'DefaultImporter'
  byteLength: number
}
export type UnityPackageResult = {
  bytes: Uint8Array
  manifest: UnityPackageManifestItem[]
  uncompressedBytes: number
}

function validatePath(path: string) {
  if (path.split('/').some(part => !part || /[. ]$|[\p{Cc}\p{Cs}:*?"<>|\\]/u.test(part)
    || /^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9]) *(?:\.|$)/i.test(part))) {
    throw new Error('無効なパスです: ' + path)
  }
}

export function normalizeUnityAssetPath(relativePath: string, rootFolder = 'Assets'): string {
  const path = relativePath.replaceAll('\\', '/')
  const root = rootFolder.replaceAll('\\', '/')
  const base = root === 'Assets' || root.startsWith('Assets/') ? root : 'Assets/' + root
  const assetPath = path.startsWith('Assets/') ? path : base + '/' + path
  validatePath(assetPath)
  return assetPath
}

function fnv1a128Hex(input: string): string {
  let hash = 144066263297769815596495629667062367629n
  for (const byte of strToU8(input)) {
    hash = BigInt.asUintN(128, (hash ^ BigInt(byte)) * 309485009821345068724781371n)
  }
  return (hash || 1n).toString(16).padStart(32, '0')
}

export function deterministicUnityGuid(assetPath: string): string {
  return fnv1a128Hex(normalizeUnityAssetPath(assetPath))
}

export function unityPackageStem(rawName: string, fallback = 'ForgeXR'): string {
  const trimmed = rawName.trim()
  const compact = trimmed.replace(/\s+/g, '')
  const base = safeName(compact || fallback)
  if (!trimmed || (compact === base && base.length <= 47)) return base

  // The low bits reflect changes to the final byte, even after a long common prefix.
  const suffix = fnv1a128Hex(trimmed).slice(-6)
  // The avatar generator caps its class stem at 47 characters.
  return base.slice(0, 40).replace(/_$/, '') + '_' + suffix
}

export function buildUnityMeta(guid: string, assetPath: string, textureRole: UnityTextureRole = 'albedo'): {
  yaml: string
  importer: UnityPackageManifestItem['importer']
} {
  if (!/^[a-f0-9]{32}$/.test(guid)) throw new Error('Unity GUID が無効です')
  let importer: UnityPackageManifestItem['importer'] = 'DefaultImporter'
  let settings = ''
  if (/\.(png|jpe?g|tga)$/i.test(assetPath)) {
    importer = 'TextureImporter'
    const normal = textureRole === 'normal'
    const icon = textureRole === 'icon'
    const clamp = Number(icon || textureRole === 'matcap' || textureRole === 'toon-ramp')
    const mipmaps = Number(!icon && textureRole !== 'toon-ramp')
    settings = `  serializedVersion: 12
  textureType: ${Number(normal)}
  textureShape: 1
  mipmaps:
    enableMipMap: ${mipmaps}
    sRGBTexture: ${Number(!normal && textureRole !== 'linear-mask')}
  alphaIsTransparency: ${Number(icon)}
  maxTextureSize: 2048
  textureSettings:
    serializedVersion: 2
    filterMode: 1
    aniso: 1
    mipBias: 0
    wrapU: ${clamp}
    wrapV: ${clamp}
    wrapW: ${clamp}
  platformSettings:
  - serializedVersion: 3
    buildTarget: DefaultTexturePlatform
    maxTextureSize: 2048
    textureFormat: -1
    textureCompression: 1
    overridden: 0
  - serializedVersion: 3
    buildTarget: Android
    maxTextureSize: 2048
    textureFormat: 50
    textureCompression: 1
    compressionQuality: 50
    overridden: 1
`
  } else if (/\.cs$/i.test(assetPath)) {
    importer = 'MonoImporter'
    settings = `  serializedVersion: 2
  defaultReferences: []
  executionOrder: 0
  icon: {instanceID: 0}
`
  } else if (/\.shader$/i.test(assetPath)) {
    importer = 'ShaderImporter'
    settings = `  defaultTextures: []
  nonModifiableTextures: []
`
  }
  return {
    importer,
    yaml: `fileFormatVersion: 2
guid: ${guid}
${importer}:
  externalObjects: {}
${settings}  userData:
  assetBundleName:
  assetBundleVariant:
`,
  }
}

const block = 512
const padded = (length: number) => Math.ceil(length / block) * block

export function encodeTarArchive(entries: readonly { path: string; bytes: Uint8Array }[]): Uint8Array {
  const tar = new Uint8Array(entries.reduce((size, entry) => size + block + padded(entry.bytes.length), 2 * block))
  let offset = 0
  for (const { path, bytes } of entries) {
    validatePath(path)
    const header = tar.subarray(offset, offset + block)
    let name = strToU8(path)
    if (name.length > 100) {
      // ustar permits a directory prefix of up to 155 bytes.
      const split = name.lastIndexOf(47, 155) // slash
      if (split < 1 || name.length - split - 1 > 100) throw new Error('tar パスが長すぎます')
      header.set(name.subarray(0, split), 345)
      name = name.subarray(split + 1)
    }
    header.set(name)
    header.set(strToU8('0000644\0' + '0000000\0' + '0000000\0'), 100)
    header.set(strToU8(bytes.length.toString(8).padStart(11, '0') + '\0'), 124)
    header.set(strToU8('00000000000\0'), 136)
    header.fill(32, 148, 156)
    header[156] = 48 // regular file
    header.set(strToU8('ustar\0' + '00'), 257)
    const checksum = header.reduce((sum, byte) => sum + byte, 0)
    header.set(strToU8(checksum.toString(8).padStart(6, '0') + '\0 '), 148)
    tar.set(bytes, offset + block)
    offset += block + padded(bytes.length)
  }
  return tar
}

export function buildUnityPackage(entries: readonly UnityPackageEntry[], options?: { rootFolder?: string }): UnityPackageResult {
  if (!entries.length) throw new Error('パッケージに素材がありません')
  const assetPaths = new Set<string>()
  const folderPaths = new Set<string>()
  const files: { path: string; bytes: Uint8Array }[] = []
  const manifest = entries.map(({ relativePath, content, textureRole }) => {
    const assetPath = normalizeUnityAssetPath(relativePath, options?.rootFolder)
    const key = assetPath.toLowerCase()
    if (assetPaths.has(key)) throw new Error('素材パスが重複しています: ' + assetPath)
    if (folderPaths.has(key)) throw new Error('素材パスとフォルダーが競合しています: ' + assetPath)
    for (let slash = key.lastIndexOf('/'); slash !== -1; slash = key.lastIndexOf('/', slash - 1)) {
      const folder = key.slice(0, slash)
      if (assetPaths.has(folder)) throw new Error('素材パスとフォルダーが競合しています: ' + assetPath)
      folderPaths.add(folder)
    }
    assetPaths.add(key)
    const guid = deterministicUnityGuid(assetPath)
    const { yaml, importer } = buildUnityMeta(guid, assetPath, textureRole)
    const bytes = typeof content === 'string' ? strToU8(content) : content
    files.push(
      { path: guid + '/pathname', bytes: strToU8(assetPath) },
      { path: guid + '/asset', bytes },
      { path: guid + '/asset.meta', bytes: strToU8(yaml) },
    )
    return { assetPath, guid, importer, byteLength: bytes.length }
  })
  const tar = encodeTarArchive(files)
  return { bytes: gzipSync(tar, { level: 6, mtime: 0 }), manifest, uncompressedBytes: tar.length }
}
