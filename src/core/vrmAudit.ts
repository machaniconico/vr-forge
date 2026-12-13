import { Box3, Vector3, type Material, type Mesh, type Object3D, type Texture } from 'three'

export const performanceRanks = ['Excellent', 'Good', 'Medium', 'Poor', 'Very Poor'] as const
export type PerformanceRank = typeof performanceRanks[number]

export interface ModelStats {
  triangles: number
  meshes: number
  skinnedMeshes: number
  materials: number
  textures: number
  maxTextureSize: number
  bones: number
  blendShapes: number
  fileSizeBytes: number
  heightMeters: number
  widthMeters?: number
  depthMeters?: number
  materialSlots?: number
  textureMemoryBytes?: number
}

type Limits = readonly [number, number, number, number]
const MiB = 1024 ** 2
const rules: readonly {
  label: string
  value: (stats: ModelStats) => number | undefined
  pc: Limits
  quest: Limits
  advice: string
}[] = [
  { label: '三角形', value: s => s.triangles, pc: [32000, 70000, 70000, 70000], quest: [7500, 10000, 15000, 20000], advice: '輪郭と変形箇所を保ち、見えない面や細部のポリゴンを削減します。' },
  { label: 'スキンメッシュ', value: s => s.skinnedMeshes, pc: [1, 2, 8, 16], quest: [1, 1, 2, 2], advice: '同じリグで動くパーツを一つのスキンメッシュに統合します。' },
  { label: '基本メッシュ', value: s => s.meshes - s.skinnedMeshes, pc: [4, 8, 16, 24], quest: [1, 1, 2, 2], advice: '同じマテリアルの静的パーツをまとめます。' },
  { label: 'マテリアルスロット', value: s => s.materialSlots ?? s.materials, pc: [4, 8, 16, 32], quest: [1, 1, 2, 4], advice: 'テクスチャをアトラス化し、メッシュのマテリアルスロットを統合します。' },
  { label: 'ボーン', value: s => s.bones, pc: [75, 150, 256, 400], quest: [75, 90, 150, 150], advice: '使われていないボーンを除き、装飾のリグを簡素化します。' },
  { label: '高さ m', value: s => s.heightMeters, pc: [2.5, 4, 6, 6], quest: [2.5, 4, 6, 6], advice: '書き出し時の単位とスケールを確認します。' },
  { label: '幅 m', value: s => s.widthMeters, pc: [2.5, 4, 5, 5], quest: [2.5, 4, 5, 5], advice: '横方向にはみ出すメッシュと書き出しスケールを確認します。' },
  { label: '奥行き m', value: s => s.depthMeters, pc: [2.5, 4, 5, 5], quest: [2.5, 4, 5, 5], advice: '奥行き方向にはみ出すメッシュと書き出しスケールを確認します。' },
  { label: 'テクスチャメモリ推定 MiB', value: s => s.textureMemoryBytes === undefined ? undefined : s.textureMemoryBytes / MiB,
    pc: [40, 75, 110, 150], quest: [10, 18, 25, 40], advice: '解像度を下げ、Unity のプラットフォーム別圧縮設定で使用量を確認します。' },
]

export function auditModel(stats: ModelStats) {
  function platform(key: 'pc' | 'quest') {
    const items = rules.flatMap(rule => {
      const value = rule.value(stats)
      if (value === undefined) return []
      const limits = rule[key]
      const rankIndex = limits.findIndex(limit => value <= limit)
      const rank = performanceRanks[rankIndex < 0 ? 4 : rankIndex]
      return [{ label: rule.label, value, limits, rank, advice: rule.advice }]
    })
    const rank = performanceRanks[Math.max(0, ...items.map(item => performanceRanks.indexOf(item.rank)))]
    return { rank, items, bottlenecks: rank === 'Excellent' ? [] : items.filter(item => item.rank === rank) }
  }
  const advice: string[] = []
  if (stats.maxTextureSize > 2048) advice.push('大きなテクスチャは小さい解像度で見た目を比較します。')
  if (stats.blendShapes > 0) advice.push('表情やリップシンクを維持しながら、未使用のブレンドシェイプを整理できます。')
  return { pc: platform('pc'), quest: platform('quest'), advice }
}

export function materialTextures(material: Material): Texture[] {
  return Object.values(material).filter((value): value is Texture => value?.isTexture === true)
}

export function inspectGltfScene(scene: Object3D, fileSizeBytes: number): ModelStats {
  const materials = new Set<Material>()
  const textures = new Set<Texture>()
  const bones = new Set<Object3D>()
  let triangles = 0, meshes = 0, skinnedMeshes = 0, blendShapes = 0, materialSlots = 0
  scene.traverse(object => {
    if ('isBone' in object && object.isBone) bones.add(object)
    const mesh = object as Mesh
    if (!mesh.isMesh) return
    meshes++
    if ('isSkinnedMesh' in mesh && mesh.isSkinnedMesh) {
      skinnedMeshes++
      if ('skeleton' in mesh) (mesh.skeleton as import('three').Skeleton | undefined)?.bones.forEach(bone => bones.add(bone))
    }
    const geometry = mesh.geometry
    const count = geometry?.index?.count ?? geometry?.attributes.position?.count ?? 0
    const instances = 'isInstancedMesh' in mesh && mesh.isInstancedMesh ? (mesh as import('three').InstancedMesh).count : 1
    triangles += Math.floor(count / 3) * instances
    blendShapes += mesh.morphTargetInfluences?.length ?? Math.max(0, ...Object.values(geometry?.morphAttributes ?? {}).map(targets => targets?.length ?? 0))
    for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      if (!material) continue
      materialSlots++
      materials.add(material)
      materialTextures(material).forEach(texture => textures.add(texture))
    }
  })
  let maxTextureSize = 0, textureMemoryBytes = 0, unknownDimensions = false
  for (const texture of textures) {
    const image = texture.image as { width?: number; height?: number } | undefined
    const width = image?.width ?? 0, height = image?.height ?? 0
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
      unknownDimensions = true
      continue
    }
    maxTextureSize = Math.max(maxTextureSize, width, height)
    // RGBA8 baseline with mipmaps. Unity import format and compression can change this.
    textureMemoryBytes += Math.ceil(width * height * 4 * (texture.generateMipmaps ? 4 / 3 : 1))
  }
  scene.updateWorldMatrix(true, true)
  const bounds = new Box3().setFromObject(scene).getSize(new Vector3())
  return { triangles, meshes, skinnedMeshes, materials: materials.size, textures: textures.size, maxTextureSize,
    bones: bones.size, blendShapes, fileSizeBytes, heightMeters: bounds.y, widthMeters: bounds.x, depthMeters: bounds.z,
    materialSlots, textureMemoryBytes: unknownDimensions ? undefined : textureMemoryBytes }
}
