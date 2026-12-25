import { expect, it, vi } from 'vitest'
import {
  ClampToEdgeWrapping, DataTexture, LinearSRGBColorSpace, Mesh, MeshMatcapMaterial, MeshStandardMaterial,
  MeshToonMaterial, NearestFilter, RepeatWrapping, SRGBColorSpace,
} from 'three'
import { encodePropToGlb, PROP_GLB_PRESETS } from '@/core/vrchatPropGlb'
import { materialTextures } from '@/core/vrmAudit'
import { applyModelWireframe, createMaterialTryOnModel, loadAuditModel } from './modelAuditScene'

function glb(json: string) {
  const encoder = new TextEncoder()
  const chunk = encoder.encode(json.padEnd(Math.ceil(json.length / 4) * 4))
  const data = new ArrayBuffer(20 + chunk.length)
  const header = new DataView(data)
  const bytes = new Uint8Array(data)
  bytes.set(encoder.encode('glTF'), 0)
  header.setUint32(4, 2, true)
  header.setUint32(8, data.byteLength, true)
  header.setUint32(12, chunk.length, true)
  bytes.set(encoder.encode('JSON'), 16)
  bytes.set(chunk, 20)
  return new File([data], 'model.glb')
}

it.each(['null', '1', 'true', '"webm"', '[]'])('rejects a non-object JSON root (%s) with a Japanese error', async json => {
  await expect(loadAuditModel(glb(json))).rejects.toThrow('GLB の JSON チャンクにはオブジェクトを指定してください。')
})

it.each([
  ['buffers', 1, 'オブジェクト'],
  ['buffers', [null], 'オブジェクト'],
  ['images', null, 'オブジェクト'],
  ['images', ['image.png'], 'オブジェクト'],
  ['extensionsRequired', 1, '文字列'],
  ['extensionsRequired', [{}], '文字列'],
  ['extensionsUsed', { length: 1 }, '文字列'],
  ['nodes', {}, 'オブジェクト'],
])('validates the %s array (%j)', async (field, value, entryType) => {
  const file = glb(JSON.stringify({ asset: { version: '2.0' }, [field]: value }))
  await expect(loadAuditModel(file)).rejects.toThrow(`GLB の ${field} は${entryType}の配列で指定してください。`)
})

it('reports malformed JSON and a malformed asset object in Japanese', async () => {
  await expect(loadAuditModel(glb('{'))).rejects.toThrow('GLB の JSON チャンクを読み取れませんでした。')
  await expect(loadAuditModel(glb('{"asset": null}'))).rejects.toThrow('GLB の asset.version は文字列で指定してください。')
})

const image = { name: 'Demo', width: 4, height: 2, seq: 1 }
const pixels = () => new Uint8Array(image.width * image.height * 4)

it.each(['pbr', 'matcap', 'toon-ramp', 'atlas'] as const)('previews and releases %s resources', kind => {
  const model = createMaterialTryOnModel(kind === 'pbr'
    ? { ...image, kind, albedo: pixels(), normal: pixels(), roughness: pixels() }
    : { ...image, kind, rgba: pixels() })
  expect(model.stats).toMatchObject({ meshes: 1, materials: 1, textures: kind === 'pbr' ? 3 : 1, maxTextureSize: 4 })
  expect(model.stats.triangles).toBeGreaterThan(0)
  const mesh = model.scene.children[0] as Mesh
  const material = mesh.material
  if (Array.isArray(material)) throw new Error('Expected a single material')
  const textures = materialTextures(material)
  for (const map of textures) {
    expect(map).toBeInstanceOf(DataTexture)
    expect(map.image).toMatchObject({ width: 4, height: 2 })
    const wrap = kind === 'pbr' ? RepeatWrapping : ClampToEdgeWrapping
    expect([map.wrapS, map.wrapT]).toEqual([wrap, wrap])
  }
  if (kind === 'pbr') {
    expect(material).toBeInstanceOf(MeshStandardMaterial)
    expect(material).toMatchObject({
      roughness: 1, metalness: 0.15,
      map: { colorSpace: SRGBColorSpace, flipY: true },
      normalMap: { colorSpace: LinearSRGBColorSpace, flipY: true },
      roughnessMap: { colorSpace: LinearSRGBColorSpace, flipY: true },
    })
  } else if (kind === 'atlas') {
    expect(mesh.geometry).toMatchObject({ type: 'BoxGeometry', parameters: { width: 1.1, height: 1.1, depth: 1.1 } })
    expect(material).toBeInstanceOf(MeshStandardMaterial)
    expect(material).toMatchObject({
      roughness: 0.72, metalness: 0.05,
      map: { name: 'Atlas', colorSpace: SRGBColorSpace, flipY: true, generateMipmaps: true },
    })
  } else if (kind === 'matcap') {
    expect(material).toBeInstanceOf(MeshMatcapMaterial)
    expect(material).toMatchObject({ matcap: { colorSpace: SRGBColorSpace, flipY: true } })
  } else {
    expect(material).toBeInstanceOf(MeshToonMaterial)
    expect(material).toMatchObject({ gradientMap: { colorSpace: SRGBColorSpace,
      minFilter: NearestFilter, magFilter: NearestFilter, generateMipmaps: false } })
  }
  const disposed = vi.fn()
  for (const resource of [mesh.geometry, material, ...textures]) resource.addEventListener('dispose', disposed)
  expect(() => model.release()).not.toThrow()
  expect(disposed).toHaveBeenCalledTimes(2 + textures.length)
  expect(model.preview.children).toHaveLength(0)
})

it('switches wireframe for single and array materials', () => {
  const model = createMaterialTryOnModel({ ...image, kind: 'matcap', rgba: pixels() })
  const mesh = model.scene.children[0] as Mesh
  const extra = [new MeshStandardMaterial(), new MeshToonMaterial()]
  model.scene.add(new Mesh(mesh.geometry, extra))
  for (const enabled of [true, false]) {
    applyModelWireframe(model, enabled)
    for (const material of [mesh.material, ...extra]) expect(material).toMatchObject({ wireframe: enabled })
  }
  model.release()
})

it('loads a Studio prop as a binary glTF audit file', async () => {
  const { glb, filename, stats } = encodePropToGlb(PROP_GLB_PRESETS[0])
  const model = await loadAuditModel(new File([new Uint8Array(glb)], filename, { type: 'model/gltf-binary' }))
  expect(model.stats.triangles).toBe(stats.triangleCount)
  model.release()
})
