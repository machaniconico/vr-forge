import type { LabPreviewAsset } from '@/store/useAppStore'
import { readGlbJson } from '@/core/glb'
import {
  Bone, Box3, BoxGeometry, BufferGeometry, CapsuleGeometry, Color, Float32BufferAttribute, Group, LoadingManager, MeshStandardMaterial,
  Skeleton, SkinnedMesh, Sphere, SphereGeometry, Uint16BufferAttribute, Vector3,
  ClampToEdgeWrapping, DataTexture, LinearSRGBColorSpace, Mesh, MeshMatcapMaterial, MeshToonMaterial,
  LinearFilter, LinearMipmapLinearFilter, NearestFilter, RepeatWrapping, SRGBColorSpace,
  type ColorSpace, type Material, type Object3D, type Texture,
} from 'three'
import { inspectGltfScene, materialTextures, type ModelStats } from '@/core/vrmAudit'
import { MODEL_AUDIT_CATEGORY } from '@/data/catalog'
import { read, stage, type LabScene } from './scenes/types'

export const modelAuditScene: LabScene = {
  id: MODEL_AUDIT_CATEGORY,
  name: 'GLB / VRM 監査',
  controls: () => [],
  create() {
    const scene = stage(-1.15)
    // Imported models are owned by the audit panel and detached before stage disposal.
    const preview = new Group()
    preview.name = 'audit-preview'
    scene.add(preview)
    return { scene, eye: new Vector3(3, 1.2, 4), target: new Vector3(), readings: [],
      dispose: () => preview.clear() }
  },
}

export interface AuditedModel {
  name: string
  scene: Object3D
  preview: Group
  stats: ModelStats
  bytes?: Uint8Array
  file?: File
  sample: boolean
  materialPreview?: boolean
  release: () => void
}

function releaseModels(scenes: readonly Object3D[]) {
  const geometries = new Set<BufferGeometry>(), materials = new Set<Material>(), textures = new Set<Texture>()
  const skeletons = new Set<Skeleton>(), images = new Set<ImageBitmap>()
  for (const scene of scenes) scene.traverse(object => {
    const mesh = object as Mesh
    if (mesh.geometry?.isBufferGeometry) geometries.add(mesh.geometry)
    for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      if (material) materials.add(material)
    }
    if (mesh instanceof SkinnedMesh && mesh.skeleton) skeletons.add(mesh.skeleton)
    if ('isInstancedMesh' in mesh && mesh.isInstancedMesh) (mesh as import('three').InstancedMesh).dispose()
  })
  for (const material of materials) {
    materialTextures(material).forEach(texture => textures.add(texture))
    material.dispose()
  }
  for (const texture of textures) {
    if (typeof ImageBitmap !== 'undefined' && texture.image instanceof ImageBitmap) images.add(texture.image)
    texture.dispose()
  }
  for (const image of images) image.close()
  for (const geometry of geometries) geometry.dispose()
  for (const skeleton of skeletons) skeleton.dispose()
}

function prepare(scene: Object3D, scenes: readonly Object3D[], name: string, file?: File, metadata?: unknown): AuditedModel {
  try {
    const stats = inspectGltfScene(scene, file?.size ?? 0, metadata)
    const bounds = new Box3().setFromObject(scene)
    const sphere = bounds.getBoundingSphere(new Sphere())
    if (!stats.triangles || !Number.isFinite(sphere.radius) || sphere.radius <= 0) {
      throw new Error('表示できる三角形メッシュがありません。')
    }
    const preview = new Group()
    const centered = new Group()
    centered.position.copy(sphere.center).negate()
    centered.add(scene)
    preview.add(centered)
    preview.scale.setScalar(1 / sphere.radius)
    return { name, scene, preview, stats, file, sample: !file, release: () => {
      preview.removeFromParent()
      releaseModels(scenes)
      preview.clear()
    } }
  } catch (error) {
    releaseModels(scenes)
    throw error
  }
}

export function createMaterialTryOnModel(asset: Exclude<LabPreviewAsset, { kind: 'glb' }>): AuditedModel {
  function texture(name: string, data: Uint8Array, colorSpace: ColorSpace = SRGBColorSpace) {
    const map = new DataTexture(data, asset.width, asset.height)
    map.name = name
    map.colorSpace = colorSpace
    map.wrapS = map.wrapT = asset.kind === 'pbr' ? RepeatWrapping : ClampToEdgeWrapping
    // Studio writes the top row first. PBR, atlas and MatCap UVs point up.
    map.flipY = asset.kind !== 'toon-ramp'
    if (asset.kind === 'toon-ramp') {
      map.minFilter = map.magFilter = NearestFilter
      map.generateMipmaps = false
    } else {
      map.minFilter = LinearMipmapLinearFilter
      map.magFilter = LinearFilter
      map.generateMipmaps = true
    }
    map.needsUpdate = true
    return map
  }
  const material = asset.kind === 'pbr' ? new MeshStandardMaterial({
    map: texture('Albedo', asset.albedo),
    normalMap: texture('Normal', asset.normal, LinearSRGBColorSpace),
    roughnessMap: texture('Roughness', asset.roughness, LinearSRGBColorSpace),
    roughness: 1, metalness: 0.15,
  }) : asset.kind === 'atlas' ? new MeshStandardMaterial({
    map: texture('Atlas', asset.rgba), roughness: 0.72, metalness: 0.05,
  }) : asset.kind === 'matcap'
    ? new MeshMatcapMaterial({ matcap: texture('MatCap', asset.rgba) })
    : new MeshToonMaterial({ gradientMap: texture('Toon Ramp', asset.rgba) })
  const scene = new Group()
  scene.add(new Mesh(asset.kind === 'atlas' ? new BoxGeometry(1.1, 1.1, 1.1) : new SphereGeometry(0.75, 48, 32), material))
  return { ...prepare(scene, [scene], asset.name), materialPreview: true }
}

export function applyModelWireframe(model: AuditedModel, wireframe: boolean): void {
  model.scene.traverse(object => {
    if (!(object instanceof Mesh)) return
    for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
      if (material && 'wireframe' in material) material.wireframe = wireframe
    }
  })
}

export function modelReadings(model: AuditedModel) {
  return [read('mesh', 'メッシュ', model.stats.meshes),
    read('triangles', '三角形', model.stats.triangles), read('height', '高さ', model.stats.heightMeters.toFixed(2), 'm')]
}

const MAX_MODEL_BYTES = 100_000_000

function isJsonObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function validateModelMetadata(metadata: unknown) {
  if (!isJsonObject(metadata)) throw new Error('GLB の JSON チャンクにはオブジェクトを指定してください。')

  for (const field of ['accessors', 'animations', 'buffers', 'bufferViews', 'cameras', 'images', 'materials',
    'meshes', 'nodes', 'samplers', 'scenes', 'skins', 'textures']) {
    const entries = metadata[field]
    if (entries === undefined) continue
    if (!Array.isArray(entries) || !entries.every(isJsonObject)) {
      throw new Error(`GLB の ${field} はオブジェクトの配列で指定してください。`)
    }
    if (field === 'buffers' || field === 'images') {
      for (const { uri } of entries) {
        if (uri !== undefined && (typeof uri !== 'string' || !/^data:/i.test(uri))) {
          throw new Error('画像とバッファをファイルに埋め込んでから読み込んでください。')
        }
      }
    }
  }

  for (const field of ['extensionsUsed', 'extensionsRequired']) {
    const extensions = metadata[field]
    if (extensions === undefined) continue
    if (!Array.isArray(extensions) || !extensions.every(extension => typeof extension === 'string')) {
      throw new Error(`GLB の ${field} は文字列の配列で指定してください。`)
    }
    if (field === 'extensionsRequired' && extensions.some(extension =>
      ['KHR_draco_mesh_compression', 'EXT_meshopt_compression', 'KHR_texture_basisu'].includes(extension))) {
      throw new Error('Draco、Meshopt、KTX2 の必須圧縮を外し、画像を埋め込んで書き出してください。')
    }
  }
  if (!isJsonObject(metadata.asset) || typeof metadata.asset.version !== 'string') {
    throw new Error('GLB の asset.version は文字列で指定してください。')
  }
}

export async function loadAuditModel(file: File): Promise<AuditedModel> {
  if (!/\.(glb|vrm)$/i.test(file.name)) throw new Error('.glb または .vrm を選んでください。')
  if (file.size > MAX_MODEL_BYTES) throw new Error('モデルは 100 MB 以下にしてください。')
  const data = await file.arrayBuffer()
  const bytes = new Uint8Array(data)
  const { metadata } = readGlbJson(bytes)
  validateModelMetadata(metadata)
  const manager = new LoadingManager()
  manager.setURLModifier(url => {
    if (/^(data|blob):/i.test(url)) return url
    throw new Error('外部リソースをモデルに埋め込んでください。')
  })
  let resourceError = false
  manager.onError = () => { resourceError = true }
  const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js')
  const gltf = await new GLTFLoader(manager).parseAsync(data, '')
  const scenes = [...new Set([gltf.scene, ...gltf.scenes])]
  if (resourceError) {
    releaseModels(scenes)
    throw new Error('埋め込まれた画像またはバッファを読み込めませんでした。')
  }
  return { ...prepare(gltf.scene, scenes, file.name, file, metadata), bytes }
}

export function createAuditSample() {
  const positions: number[] = [], normals: number[] = [], indices: number[] = [], weights: number[] = []
  const bones: Bone[] = []
  const root = new Group()
  function joint(name: string, x: number, y: number, z: number, parent?: Bone) {
    const bone = new Bone()
    bone.name = name
    bone.position.set(x, y, z)
    const owner = parent ?? root
    owner.add(bone)
    bones.push(bone)
    return bone
  }
  function part(bone: Bone, geometry: CapsuleGeometry | SphereGeometry, offset: Vector3, scale: Vector3, angle = 0) {
    const origin = bone.getWorldPosition(new Vector3()).add(offset)
    const vertices = geometry.index ? geometry.toNonIndexed() : geometry
    vertices.scale(scale.x, scale.y, scale.z).rotateZ(angle).translate(origin.x, origin.y, origin.z)
    const { position, normal } = vertices.attributes
    const boneIndex = bones.indexOf(bone)
    for (let i = 0; i < position.count; i++) {
      positions.push(position.getX(i), position.getY(i), position.getZ(i))
      normals.push(normal.getX(i), normal.getY(i), normal.getZ(i))
      indices.push(boneIndex, 0, 0, 0)
      weights.push(1, 0, 0, 0)
    }
    if (vertices !== geometry) vertices.dispose()
    geometry.dispose()
  }
  const hips = joint('Hips', 0, 0.92, 0)
  const spine = joint('Spine', 0, 0.25, 0, hips)
  const head = joint('Head', 0, 0.44, 0, spine)
  part(hips, new SphereGeometry(0.17, 10, 8), new Vector3(), new Vector3(1, 0.72, 0.72))
  part(spine, new CapsuleGeometry(0.18, 0.2, 4, 10), new Vector3(0, 0.06, 0), new Vector3(1.16, 0.92, 0.66))
  part(head, new SphereGeometry(0.16, 12, 9), new Vector3(0, 0.04, 0), new Vector3(0.86, 1, 0.91))
  for (const side of [-1, 1]) {
    const name = side === 1 ? 'L' : 'R'
    const arm = joint(name + ' Upper Arm', side * 0.23, 0.17, 0, spine)
    const elbow = joint(name + ' Elbow', side * 0.24, -0.16, 0, arm)
    const leg = joint(name + ' Thigh', side * 0.11, -0.06, 0, hips)
    const knee = joint(name + ' Knee', 0, -0.39, 0, leg)
    const foot = joint(name + ' Foot', 0, -0.39, 0, knee)
    part(arm, new CapsuleGeometry(0.073, 0.22, 3, 8), new Vector3(side * 0.12, -0.08, 0), new Vector3(1, 1, 1), side * 0.98)
    part(elbow, new CapsuleGeometry(0.057, 0.21, 3, 8), new Vector3(side * 0.073, -0.12, 0), new Vector3(1, 1, 1), side * 0.56)
    part(leg, new CapsuleGeometry(0.09, 0.27, 3, 8), new Vector3(0, -0.18, 0), new Vector3(1, 1, 1))
    part(knee, new CapsuleGeometry(0.068, 0.28, 3, 8), new Vector3(0, -0.18, 0), new Vector3(1, 1, 1))
    part(foot, new SphereGeometry(0.094, 8, 6), new Vector3(0, -0.01, 0.048), new Vector3(0.76, 0.53, 1.42))
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geometry.setAttribute('normal', new Float32BufferAttribute(normals, 3))
  geometry.setAttribute('skinIndex', new Uint16BufferAttribute(indices, 4))
  geometry.setAttribute('skinWeight', new Float32BufferAttribute(weights, 4))
  const accent = getComputedStyle(document.documentElement).getPropertyValue('--color-accent').trim()
  const body = new SkinnedMesh(geometry, new MeshStandardMaterial({ color: new Color(accent), roughness: 0.48 }))
  root.add(body)
  root.updateMatrixWorld(true)
  body.bind(new Skeleton(bones))
  return prepare(root, [root], '内蔵テストアバター')
}
