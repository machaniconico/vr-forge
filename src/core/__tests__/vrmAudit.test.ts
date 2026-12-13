import { describe, expect, it, vi } from 'vitest'
import {
  Bone, BoxGeometry, BufferGeometry, Float32BufferAttribute, Group, Mesh, MeshStandardMaterial,
  Skeleton, SkinnedMesh, Texture, Uint16BufferAttribute,
} from 'three'
import { auditModel, inspectGltfScene, type ModelStats } from '../vrmAudit'

const baseline: ModelStats = {
  triangles: 7500, meshes: 1, skinnedMeshes: 1, materials: 1, textures: 0,
  maxTextureSize: 0, bones: 75, blendShapes: 0, fileSizeBytes: 0, heightMeters: 2.5,
}

describe('VRChat model audit', () => {
  it('uses inclusive platform thresholds and the worst metric', () => {
    expect(auditModel(baseline).quest.rank).toBe('Excellent')
    const result = auditModel({ ...baseline, triangles: 20001, bones: 91 })
    expect(result.pc.rank).toBe('Good')
    expect(result.quest.rank).toBe('Very Poor')
    expect(result.quest.bottlenecks).toEqual([expect.objectContaining({ label: '三角形', advice: expect.any(String) })])
    expect(auditModel({ ...baseline, triangles: 70000 }).pc.rank).toBe('Good')
    expect(auditModel({ ...baseline, triangles: 70001 }).pc.rank).toBe('Very Poor')
  })

  it('evaluates material slots and known bounds while reporting unavailable texture memory', () => {
    const result = auditModel({ ...baseline, materialSlots: 4, widthMeters: 5.1, blendShapes: 15 })
    expect(result.quest.items.find(item => item.label === 'マテリアルスロット')?.rank).toBe('Poor')
    expect(result.quest.bottlenecks[0]?.label).toBe('幅 m')
    expect(result.quest.items.some(item => item.label.includes('メモリ'))).toBe(false)
    expect(result.advice).toHaveLength(1)
  })

  it('counts indexed and non-indexed geometry, shared materials, texture slots and world-space height', () => {
    const scene = new Group()
    const map = new Texture({ width: 64, height: 128 } as HTMLImageElement)
    const material = new MeshStandardMaterial({ map, normalMap: map })
    const box = new Mesh(new BoxGeometry(1, 2, 1), material)
    box.scale.y = 2
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3))
    geometry.morphAttributes.position = [geometry.attributes.position.clone()]
    const triangle = new Mesh(geometry, material)
    scene.add(box, triangle)
    expect(inspectGltfScene(scene, 123)).toMatchObject({
      triangles: 13, meshes: 2, skinnedMeshes: 0, materials: 1, materialSlots: 2, textures: 1,
      maxTextureSize: 128, bones: 0, blendShapes: 1, fileSizeBytes: 123, heightMeters: 4,
    })
  })

  it('counts skeleton joints once and tolerates unloaded texture images', () => {
    const scene = new Group()
    const joint = new Bone()
    const material = new MeshStandardMaterial({ map: new Texture() })
    const geometry = new BoxGeometry()
    const count = geometry.attributes.position.count
    geometry.setAttribute('skinIndex', new Uint16BufferAttribute(new Uint16Array(count * 4), 4))
    const weights = new Float32Array(count * 4)
    for (let i = 0; i < count; i++) weights[i * 4] = 1
    geometry.setAttribute('skinWeight', new Float32BufferAttribute(weights, 4))
    const mesh = new SkinnedMesh(geometry, material)
    mesh.add(joint)
    mesh.bind(new Skeleton([joint]))
    scene.add(mesh)
    expect(inspectGltfScene(scene, 0)).toMatchObject({
      skinnedMeshes: 1, bones: 1, textures: 1, textureMemoryBytes: undefined, maxTextureSize: 0,
    })
  })
})

function triangleGlb(uri?: string) {
  const data = JSON.stringify({
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }], meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    buffers: [{ byteLength: 36, uri }], bufferViews: [{ buffer: 0, byteLength: 36 }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [1, 1, 0] }],
  })
  const jsonSize = Math.ceil(data.length / 4) * 4
  const binary = new Uint8Array(28 + jsonSize + 36)
  const header = new DataView(binary.buffer)
  new TextEncoder().encodeInto('glTF', binary)
  header.setUint32(4, 2, true)
  header.setUint32(8, binary.byteLength, true)
  header.setUint32(12, jsonSize, true)
  header.setUint32(16, 0x4e4f534a, true)
  binary.fill(32, 20, 20 + jsonSize)
  binary.set(new TextEncoder().encode(data), 20)
  header.setUint32(20 + jsonSize, 36, true)
  header.setUint32(24 + jsonSize, 0x004e4942, true)
  const positions = [0, 0, 0, 1, 0, 0, 0, 1, 0]
  positions.forEach((position, i) => header.setFloat32(28 + jsonSize + i * 4, position, true))
  return binary
}

describe('audit model loading', () => {
  it('generates a humanoid skeleton within the Quest Excellent thresholds', async () => {
    const { createAuditSample } = await import('@/features/lab/modelAuditScene')
    vi.stubGlobal('document', { documentElement: {} })
    vi.stubGlobal('getComputedStyle', () => ({ getPropertyValue: () => 'rgb(255, 138, 61)' }))
    try {
      const model = createAuditSample()
      try {
        expect(model.stats).toMatchObject({ meshes: 1, skinnedMeshes: 1, materials: 1, bones: 13 })
        expect(model.stats.heightMeters).toBeGreaterThan(1.6)
        expect(auditModel(model.stats).quest.rank).toBe('Excellent')
      } finally { model.release() }
    } finally { vi.unstubAllGlobals() }
  })

  it.each(['glb', 'vrm'])('loads a binary %s, scales the preview, and disposes its geometry and material', async ext => {
    const { loadAuditModel } = await import('@/features/lab/modelAuditScene')
    const file = new File([triangleGlb()], 'triangle.' + ext)
    const model = await loadAuditModel(file)
    const mesh = model.scene.children[0] as Mesh
    const disposed: string[] = []
    mesh.geometry.addEventListener('dispose', () => disposed.push('geometry'))
    const material = mesh.material as MeshStandardMaterial
    material.addEventListener('dispose', () => disposed.push('material'))
    expect(model.stats).toMatchObject({ triangles: 1, heightMeters: 1, fileSizeBytes: file.size })
    expect(model.preview.scale.x).toBeCloseTo(Math.SQRT2)
    const parent = new Group()
    parent.add(model.preview)
    model.release()
    expect(parent.children).toHaveLength(0)
    expect(disposed.sort()).toEqual(['geometry', 'material'])
  })

  it('rejects invalid GLB containers, external dependencies and files larger than 100 MB', async () => {
    const { loadAuditModel } = await import('@/features/lab/modelAuditScene')
    await expect(loadAuditModel(new File(['invalid'], 'bad.vrm'))).rejects.toThrow('ヘッダー')
    await expect(loadAuditModel(new File([triangleGlb('mesh.bin')], 'external.glb'))).rejects.toThrow('埋め込んで')
    const file = new File([], 'large.glb')
    Object.defineProperty(file, 'size', { value: 100_000_001 })
    await expect(loadAuditModel(file)).rejects.toThrow('100 MB')
  })
})
