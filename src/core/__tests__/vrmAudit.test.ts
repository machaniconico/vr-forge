import { describe, expect, it, vi } from 'vitest'
import {
  Bone, BoxGeometry, BufferGeometry, Float32BufferAttribute, Group, Mesh, MeshStandardMaterial,
  Skeleton, SkinnedMesh, Texture, Uint16BufferAttribute,
} from 'three'
import { auditModel, inspectVrmExtensions, inspectGltfScene, type ModelStats } from '../vrmAudit'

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

it('rounds to full compressed blocks before adding mipmaps and totals unique textures', () => {
  const map = new Texture({ width: 12, height: 13 } as HTMLImageElement)
  map.name = 'base'
  const normalMap = new Texture({ width: 4, height: 4 } as HTMLImageElement)
  normalMap.generateMipmaps = false
  const stats = inspectGltfScene(new Mesh(new BoxGeometry(), new MeshStandardMaterial({ map, normalMap })), 0)
  expect(stats.textureDetails).toContainEqual({ name: 'base', width: 12, height: 13,
    rgba8Bytes: 832, bc7Bytes: 256, astc4x4Bytes: 256, astc6x6Bytes: 128 })
  expect(stats.textureTotals).toEqual({ rgba8Bytes: 896, bc7Bytes: 272, astc4x4Bytes: 272, astc6x6Bytes: 144 })
})

it('checks humanoid mappings and names, counts bone edges and deduplicates morphs', () => {
  const root = new Bone(), child = new Bone()
  root.name = 'Hips'
  child.name = 'left_upper_arm'
  root.add(child)
  for (let i = 0; i < 2; i++) {
    const mesh = new Mesh(new BoxGeometry())
    mesh.morphTargetDictionary = { smile: 0 }
    mesh.morphTargetInfluences = [0]
    root.add(mesh)
  }
  const stats = inspectGltfScene(root, 0, { nodes: [{}], extensions: {
    VRMC_vrm: { humanoid: { humanBones: { head: { node: 0 } } } },
  } })
  expect(stats.boneDetails).toMatchObject({ maxDepth: 1, coverage: 3 / 16, names: ['Hips', 'left_upper_arm'] })
  expect(stats.boneDetails?.missing).toContain('spine')
  expect(stats.blendShapeNames).toEqual(['smile'])
  expect(stats.blendShapes).toBe(2)
})

it.each([
  ['Mixamo', [
    'mixamorigHips', 'mixamorigSpine', 'mixamorigSpine1', 'mixamorigSpine2', 'mixamorigHead',
    'mixamorigLeftArm', 'mixamorigLeftForeArm', 'mixamorigLeftHand', 'mixamorigLeftUpLeg', 'mixamorigLeftLeg', 'mixamorigLeftFoot',
    'mixamorigRightArm', 'mixamorigRightForeArm', 'mixamorigRightHand', 'mixamorigRightUpLeg', 'mixamorigRightLeg', 'mixamorigRightFoot',
  ]],
  ['Blender .L/.R', [
    'hips', 'spine', 'chest', 'head',
    'upper_arm.L', 'forearm.L', 'hand.L', 'thigh.L', 'shin.L', 'foot.L',
    'upper_arm.R', 'forearm.R', 'hand.R', 'thigh.R', 'shin.R', 'foot.R',
  ]],
  ['Blender _L/_R', [
    'hips', 'spine', 'chest', 'head',
    'upper_arm_L', 'forearm_L', 'hand_L', 'thigh_L', 'shin_L', 'foot_L',
    'upper_arm_R', 'forearm_R', 'hand_R', 'thigh_R', 'shin_R', 'foot_R',
  ]],
] as const)('detects all required humanoid bones in a %s rig from names alone', (_, names) => {
  const root = new Group()
  for (const name of names) {
    const bone = new Bone()
    bone.name = name
    root.add(bone)
  }
  expect(inspectGltfScene(root, 0).boneDetails?.missing).toEqual([])
})

it.each([
  ['upper_armL', 'upper_arm.L', 'leftUpperArm'],
  ['upper_armR', 'upper_arm.R', 'rightUpperArm'],
])('detects Blender bone %s using its original name', (name, originalName, humanoidBone) => {
  const bone = new Bone()
  bone.name = name
  bone.userData = { name: originalName }
  const details = inspectGltfScene(bone, 0).boneDetails
  expect(details?.names).toEqual([originalName])
  expect(details?.missing).not.toContain(humanoidBone)
})

it.each(['mixamorig1:Spine1', 'mixamorig1:Spine2', 'mixamorig12Spine2'])('detects %s as chest', name => {
  const bone = new Bone()
  bone.name = name
  const details = inspectGltfScene(bone, 0).boneDetails
  expect(details?.missing).not.toContain('chest')
  expect(details?.missing).toContain('spine')
})

it('extracts VRM 0.x and 1.0 spring statistics without assuming nested arrays exist', () => {
  expect(inspectVrmExtensions({ extensions: { VRM: { secondaryAnimation: {
    boneGroups: [{ bones: [1, 2] }], colliderGroups: [{ colliders: [{}, {}] }],
  } } } })).toEqual({ version: '0.x', chains: 1, joints: 2, colliders: 2 })
  expect(inspectVrmExtensions({ extensions: { VRMC_springBone: {
    springs: [{ joints: [{}, {}] }, { joints: [{}] }], colliders: [{}],
  } } })).toEqual({ version: '1.0', chains: 2, joints: 3, colliders: 1 })
  expect(inspectVrmExtensions(null)).toEqual({ version: null, chains: 0, joints: 0, colliders: 0 })
})
