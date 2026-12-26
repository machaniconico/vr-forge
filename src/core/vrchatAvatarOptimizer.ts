import { quoteCSharp } from './csharp'
import type { GeneratedFile } from './generators'
import { readGlbJson } from './glb'
import { unityPackageStem } from './unityPackage'

const ranks = ['Excellent', 'Good', 'Medium', 'Poor', 'Very Poor'] as const
export type VrchatRank = typeof ranks[number]
export type VrchatPlatform = 'pc' | 'quest'
type Limits = [number, number, number, number]
function rule(label: string, pc: Limits, quest: Limits, recommendedTools: string[], action: string) {
  return { label, pc, quest, recommendedTools, action }
}

const rules = {
  polygons: rule('三角形', [32000, 70000, 70000, 70000], [7500, 10000, 15000, 20000],
    ['AAO', 'Blender Decimate'], '衣装の下の面を削除し、輪郭を保ちながら小物の面数を減らす。'),
  skinnedMeshes: rule('スキンドメッシュ', [1, 2, 8, 16], [1, 1, 2, 2],
    ['AAO'], '同時に表示する衣装を Merge Skinned Mesh で統合する。'),
  basicMeshes: rule('通常メッシュ', [4, 8, 16, 24], [1, 1, 2, 2],
    ['Blender'], '同じボーンに固定した小物を結合する。'),
  materialSlots: rule('マテリアル枠', [4, 8, 16, 32], [1, 1, 2, 4],
    ['Blender', 'AAO'], '同じシェーダーの画像をアトラス化してマテリアルを共有する。'),
  bones: rule('ボーン', [75, 150, 256, 400], [75, 90, 150, 150],
    ['Modular Avatar', 'AAO'], 'Merge Armature で衣装の重複ボーンを統合する。'),
  physBoneComponents: rule('PhysBone 数', [4, 8, 16, 32], [0, 4, 6, 8],
    ['AAO'], '小物の揺れを外し、同じ設定の髪束をまとめる。'),
  physBoneTransforms: rule('PhysBone 対象', [16, 64, 128, 256], [0, 16, 32, 64],
    ['Unity'], '揺れが不要な末端を Ignore Transforms に追加する。'),
  physBoneColliders: rule('コライダー', [4, 8, 16, 32], [0, 4, 8, 16],
    ['Unity'], '近接した判定をカプセルにまとめ、重複するコライダーを外す。'),
  physBoneCollisionChecks: rule('衝突判定', [32, 128, 256, 512], [0, 16, 32, 64],
    ['Unity'], '各 PhysBone のリストから届かない部位のコライダーを外す。'),
  textureMemoryMiB: rule('テクスチャ (MiB)', [40, 75, 110, 150], [10, 18, 25, 40],
    ['TextureImporter'], '小物から Max Size を下げ、Android で ASTC 6×6 を適用する。'),
  downloadSizeMiB: rule('ダウンロード (MiB)', [50, 100, 150, 200], [10, 10, 10, 10],
    ['TextureImporter', 'VRChat SDK'], '不要な衣装と画像参照を外し、再ビルド後の容量を確認する。'),
}
type Metric = keyof typeof rules
export const PHYSBONE_RANK_RULES = {
  physBoneComponents: rules.physBoneComponents,
  physBoneTransforms: rules.physBoneTransforms,
  physBoneColliders: rules.physBoneColliders,
  physBoneCollisionChecks: rules.physBoneCollisionChecks,
}
const keys = Object.keys(rules) as Metric[]
export type AvatarRankInput = Record<Metric, number> & {
  avatarName: string
  targetPlatform: VrchatPlatform
  targetRank: Exclude<VrchatRank, 'Very Poor'>
}
export type AvatarMetricResult = {
  metric: Metric
  label: string
  current: number
  targetLimit: number
  pcRank: VrchatRank
  questRank: VrchatRank
}
export type ReductionStep = Pick<AvatarMetricResult, 'metric' | 'label' | 'current' | 'targetLimit'> & {
  delta: number
  ratio: number
  recommendedTools: string[]
  action: string
}
export type AvatarRankReport = {
  input: AvatarRankInput
  pcRank: VrchatRank
  questRank: VrchatRank
  metrics: AvatarMetricResult[]
  pcBottlenecks: Metric[]
  questBottlenecks: Metric[]
  targetMet: boolean
  reductionPlan: ReductionStep[]
}

export const AVATAR_RANK_PRESETS: AvatarRankInput[] = [
  { avatarName: 'BOOTH 衣装フル装備', targetPlatform: 'pc', targetRank: 'Good',
    polygons: 112000, skinnedMeshes: 12, basicMeshes: 6, materialSlots: 36, bones: 310,
    physBoneComponents: 24, physBoneTransforms: 180, physBoneColliders: 18, physBoneCollisionChecks: 540,
    textureMemoryMiB: 240, downloadSizeMiB: 115 },
  { avatarName: 'PC Good 向け標準アバター', targetPlatform: 'pc', targetRank: 'Good',
    polygons: 62000, skinnedMeshes: 2, basicMeshes: 3, materialSlots: 7, bones: 135,
    physBoneComponents: 7, physBoneTransforms: 56, physBoneColliders: 6, physBoneCollisionChecks: 112,
    textureMemoryMiB: 68, downloadSizeMiB: 32 },
  { avatarName: 'Quest Medium 向け軽量アバター', targetPlatform: 'quest', targetRank: 'Medium',
    polygons: 14000, skinnedMeshes: 2, basicMeshes: 1, materialSlots: 2, bones: 105,
    physBoneComponents: 5, physBoneTransforms: 28, physBoneColliders: 6, physBoneCollisionChecks: 30,
    textureMemoryMiB: 22, downloadSizeMiB: 9 },
  { avatarName: 'Quest Excellent イベント用', targetPlatform: 'quest', targetRank: 'Excellent',
    polygons: 7000, skinnedMeshes: 1, basicMeshes: 0, materialSlots: 1, bones: 70,
    physBoneComponents: 0, physBoneTransforms: 0, physBoneColliders: 0, physBoneCollisionChecks: 0,
    textureMemoryMiB: 8, downloadSizeMiB: 6 },
]

const clean = (n: number) => Number.isFinite(n) && n > 0 ? n : 0
const formatMetric = (metric: Metric, value: number) => metric.endsWith('MiB') ? value.toFixed(2) : String(value)
export const gradeVrchatMetric = (n: number, limits: Limits) => ranks[limits.findIndex(limit => n <= limit)] ?? 'Very Poor'

export function evaluateAvatarRank(input: AvatarRankInput): AvatarRankReport {
  const normalized = { ...input }
  const target = ranks.indexOf(input.targetRank)
  const reductionPlan: ReductionStep[] = []
  const metrics = keys.map(metric => {
    const current = normalized[metric] = clean(input[metric])
    const spec = rules[metric]
    const { label, recommendedTools, action } = spec
    const targetLimit = spec[input.targetPlatform][target]
    if (current > targetLimit) {
      const delta = current - targetLimit
      // A zero budget requires complete removal. Keep the priority JSON-safe.
      const ratio = targetLimit ? delta / targetLimit : Number.MAX_VALUE
      reductionPlan.push({ metric, label, current, targetLimit, delta, ratio, recommendedTools, action })
    }
    return { metric, label, current, targetLimit, pcRank: gradeVrchatMetric(current, spec.pc), questRank: gradeVrchatMetric(current, spec.quest) }
  })
  reductionPlan.sort((a, b) => b.ratio - a.ratio || b.delta - a.delta)
  function summary(key: 'pcRank' | 'questRank') {
    const rank = ranks[Math.max(...metrics.map(m => ranks.indexOf(m[key])))]
    const bottlenecks = metrics.filter(m => rank !== 'Excellent' && m[key] === rank).map(m => m.metric)
    return { rank, bottlenecks }
  }
  const pc = summary('pcRank')
  const quest = summary('questRank')
  return { input: normalized, pcRank: pc.rank, questRank: quest.rank, metrics, pcBottlenecks: pc.bottlenecks,
    questBottlenecks: quest.bottlenecks, targetMet: !reductionPlan.length, reductionPlan }
}

const mib = 1024 * 1024
const textureBlockSize = { pc: 4, quest: 6 }
const array = <T>(value: T[] | null | undefined): T[] => Array.isArray(value) ? value : []
type Chain = { joints?: unknown[]; bones?: number[]; colliderGroups?: number[] }
type Animation = { springs?: (Chain | null)[]; boneGroups?: (Chain | null)[]; colliders?: unknown[]; colliderGroups?: ({ colliders?: unknown[] } | null)[] }
type Node = { mesh?: number; skin?: number; children?: number[] }
type Primitive = { mode?: number; indices?: number; attributes?: { POSITION?: number } }
type Model = {
  asset?: { version?: string }
  nodes?: (Node | null)[]
  meshes?: ({ primitives?: (Primitive | null)[] } | null)[]
  accessors?: { count: number }[]
  skins?: ({ joints?: number[] } | null)[]
  materials?: unknown[]
  images?: ({ bufferView?: number } | null)[]
  bufferViews?: { buffer?: number; byteOffset?: number; byteLength: number }[]
  extensions?: {
    VRMC_vrm?: { meta?: { name?: string } }
    VRMC_springBone?: Animation
    VRM?: { meta?: { title?: string }; secondaryAnimation?: Animation }
  }
}

function imageDimensions(view: DataView) {
  const size = view.byteLength
  if (size >= 24 && view.getUint32(0) === 0x89504e47 && view.getUint32(4) === 0x0d0a1a0a &&
    view.getUint32(8) === 13 && view.getUint32(12) === 0x49484452) {
    return { width: view.getUint32(16), height: view.getUint32(20) }
  }
  if (size < 2 || view.getUint16(0) !== 65496) return
  // JPEG segments start with FF + marker, then a big-endian length including its own two bytes.
  let pos = 2
  while (pos + 4 <= size && view.getUint8(pos++) === 255) {
    while (pos < size && view.getUint8(pos) === 255) pos++
    if (pos + 3 > size) break
    const marker = view.getUint8(pos++)
    const length = view.getUint16(pos)
    if (length < 2 || pos + length > size || marker === 218) break
    if ((marker === 192 || marker === 194) && length >= 7) {
      return { width: view.getUint16(pos + 5), height: view.getUint16(pos + 3) }
    }
    pos += length
  }
}

function textureMemory(model: Model, header: DataView, start: number, blockSize: number) {
  if (start + 8 > header.byteLength || header.getUint32(start + 4, true) !== 5130562) return 0
  const size = header.getUint32(start, true)
  if (start + 8 + size > header.byteLength) return 0
  let blocks = 0
  const seen = new Set<number>()
  for (const image of array(model.images)) {
    const bufferView = image?.bufferView
    if (typeof bufferView !== 'number' || !Number.isInteger(bufferView) || bufferView < 0 || seen.has(bufferView)) continue
    seen.add(bufferView)
    const view = model.bufferViews?.[bufferView]
    if (!view || view.buffer) continue
    const { byteOffset = 0, byteLength } = view
    if (!Number.isInteger(byteOffset) || !Number.isInteger(byteLength) ||
      byteOffset < 0 || byteLength <= 0 || byteOffset + byteLength > size) continue
    const dimensions = imageDimensions(new DataView(header.buffer,
      header.byteOffset + start + 8 + byteOffset, byteLength))
    if (dimensions) blocks += Math.ceil(dimensions.width / blockSize) * Math.ceil(dimensions.height / blockSize)
  }
  return blocks * 16 * (4 / 3) / mib
}

function countChainTransforms(roots: number[], nodes: (Node | null)[]) {
  const pending = [...roots]
  const visited = new Set<number>()
  while (pending.length) {
    const index = pending.pop()!
    const node = nodes[index]
    if (!Number.isInteger(index) || !node || visited.has(index)) continue
    visited.add(index)
    for (const child of array(node.children)) pending.push(child)
  }
  return visited.size
}

export function analyzeAvatarGlb(bytes: Uint8Array, fileName?: string, base?: Partial<AvatarRankInput>): AvatarRankInput {
  const { metadata, binHeader, header } = readGlbJson(bytes)
  const model = metadata as Model
  if (model?.asset?.version !== '2.0') throw new Error('glTF 2.0 のデータが必要です。')
  const { extensions } = model
  const meshes = array(model.meshes).map(mesh => {
    if (!mesh || !Array.isArray(mesh.primitives)) return null
    const primitives = mesh.primitives.filter(p => p !== null && typeof p === 'object')
    const triangles = primitives.reduce((sum, p) => {
      const index = p.indices ?? p.attributes?.POSITION
      const count = index === undefined ? 0 : clean(model.accessors?.[index]?.count ?? 0)
      const mode = p.mode ?? 4
      return sum + (mode === 4 ? Math.floor(count / 3) : mode === 5 || mode === 6 ? Math.max(0, count - 2) : 0)
    }, 0)
    return { triangles, slots: primitives.length }
  })
  const nodes = array(model.nodes)
  let polygons = 0, skinnedMeshes = 0, basicMeshes = 0, materialSlots = 0
  function render(index: number, skinned: boolean) {
    if (!Number.isInteger(index)) return
    const mesh = meshes[index]
    if (!mesh) return
    polygons += mesh.triangles
    materialSlots += mesh.slots
    if (skinned) skinnedMeshes++
    else basicMeshes++
  }
  for (const node of nodes) if (typeof node?.mesh === 'number') render(node.mesh, typeof node.skin === 'number')
  if (!skinnedMeshes && !basicMeshes) meshes.forEach((_, i) => render(i, false))
  const springBone = extensions?.VRMC_springBone
  const animation = springBone ?? extensions?.VRM?.secondaryAnimation
  const chains = array(springBone ? springBone.springs : animation?.boneGroups).filter(chain => chain != null)
  const groups = array(animation?.colliderGroups).map(group => array(group?.colliders).length)
  const physBoneColliders = springBone ? array(springBone.colliders).length : groups.reduce((a, b) => a + b, 0)
  let physBoneTransforms = 0, physBoneCollisionChecks = 0
  for (const chain of chains) {
    const transforms = springBone ? array(chain.joints).length : countChainTransforms(array(chain.bones), nodes)
    const colliders = array(chain.colliderGroups).reduce((sum, i) => sum + (groups[i] ?? 0), 0)
    physBoneTransforms += transforms
    physBoneCollisionChecks += transforms * colliders
  }
  const targetPlatform = base?.targetPlatform ?? 'pc'
  const avatarName = extensions?.VRMC_vrm?.meta?.name?.trim() || extensions?.VRM?.meta?.title?.trim()
    || fileName?.replace(/\.(glb|vrm)$/i, '').trim() || 'ImportedAvatar'
  return {
    avatarName, targetPlatform, targetRank: base?.targetRank ?? 'Good',
    polygons: clean(polygons), skinnedMeshes, basicMeshes,
    materialSlots: meshes.some(Boolean) ? Math.max(materialSlots, array(model.materials).length) : 0,
    bones: new Set(array(model.skins).flatMap(s => array(s?.joints)).filter(Number.isInteger)).size,
    physBoneComponents: chains.length, physBoneColliders, physBoneTransforms, physBoneCollisionChecks,
    textureMemoryMiB: textureMemory(model, header, binHeader, textureBlockSize[targetPlatform]),
    downloadSizeMiB: bytes.byteLength / mib,
  }
}

function editorScript(stem: string, input: AvatarRankInput) {
  const limit = (key: Metric) => rules[key][input.targetPlatform][ranks.indexOf(input.targetRank)]
  const blockSize = textureBlockSize[input.targetPlatform]
  return `#if UNITY_EDITOR
using System.Collections.Generic;
using UnityEditor;
using UnityEngine;

public static class ${stem}_AvatarOptimizerEditor
{
    [MenuItem(${quoteCSharp('Tools/VR Forge/Avatar Optimizer/' + stem)})]
    private static void Audit()
    {
        var root = Selection.activeGameObject;
        if (!root) { Debug.LogWarning("アバターのルートを選択してください。"); return; }
        var skinned = root.GetComponentsInChildren<SkinnedMeshRenderer>(true);
        var basic = root.GetComponentsInChildren<MeshRenderer>(true);
        var materials = new HashSet<Material>();
        var textures = new HashSet<Texture2D>();
        int slots = 0;
        foreach (var renderer in root.GetComponentsInChildren<Renderer>(true))
        {
            if (!(renderer is SkinnedMeshRenderer || renderer is MeshRenderer)) continue;
            foreach (var mat in renderer.sharedMaterials)
            {
                slots++;
                if (!mat || !materials.Add(mat)) continue;
                foreach (var property in mat.GetTexturePropertyNames())
                    if (mat.GetTexture(property) is Texture2D texture) textures.Add(texture);
            }
        }

        const int budget = ${limit('textureMemoryMiB')};
        // ${input.targetPlatform === 'quest' ? 'ASTC 6x6' : 'BC7'} uses 16 bytes per block, with a 4/3 multiplier for mipmaps.
        const double bytesPerPixel = (16.0 / ${blockSize * blockSize}.0) * (4.0 / 3.0);
        int cap = 8192;
        while (cap > 32 && cap * (double)cap * textures.Count * bytesPerPixel > budget * 1048576.0)
            cap /= 2;
        var summary = ${quoteCSharp(input.avatarName)} + " / " + root.name +
            $" | SkinnedMeshRenderer {skinned.Length}, MeshRenderer {basic.Length}, Material {materials.Count} ({slots} slots), Texture2D {textures.Count}";
        bool pass = skinned.Length <= ${limit('skinnedMeshes')} && basic.Length <= ${limit('basicMeshes')} && slots <= ${limit('materialSlots')};
        if (pass) Debug.Log("PASS (renderer/slots) " + summary, root);
        else Debug.LogWarning("WARN (renderer/slots) " + summary, root);
        if (textures.Count == 0 || !EditorUtility.DisplayDialog("VR Forge", summary +
            $"\\n{budget} MiB 目標 / Max Size {cap} 以下・Android ASTC 6×6\\n共有画像のインポート設定は他のモデルにも影響します。", "設定を適用", "診断のみ")) return;

        int updated = 0;
        foreach (var texture in textures)
        {
            var path = AssetDatabase.GetAssetPath(texture);
            if (!path.StartsWith("Assets/") || !(AssetImporter.GetAtPath(path) is TextureImporter importer))
            {
                Debug.LogWarning("対象外の画像: " + path);
                continue;
            }
            var android = importer.GetPlatformTextureSettings("Android");
            var maxSize = Mathf.Min(importer.maxTextureSize, cap);
            android.maxTextureSize = android.overridden ? Mathf.Min(android.maxTextureSize, maxSize) : maxSize;
            android.name = "Android";
            android.overridden = true;
            android.format = TextureImporterFormat.ASTC_6x6;
            importer.maxTextureSize = maxSize;
            importer.SetPlatformTextureSettings(android);
            importer.SaveAndReimport();
            updated++;
        }
        Debug.Log($"TextureImporter {updated}/{textures.Count} 件を更新。SDK で再確認してください。", root);
    }
}
#endif
`
}

export function generateAvatarOptimizerBundle(input: AvatarRankInput, report = evaluateAvatarRank(input)): GeneratedFile[] {
  const stem = unityPackageStem(input.avatarName)
  const names = (items: Metric[]) => items.map(k => rules[k].label).join('、') || 'なし'
  const plan = `# ${input.avatarName.replace(/[\r\n]+/g, ' ').replace(/[<>&]/g, c => '&#' + c.charCodeAt(0) + ';')} の最適化計画

目標 ${input.targetPlatform === 'pc' ? 'PC' : 'Quest'} ${input.targetRank}（${report.targetMet ? '達成' : '未達'}）

11 項目による推定です。PhysBone、画像メモリ、ダウンロード容量はビルド後に VRChat SDK で確認してください。

| 項目 | 現在値 | 目標上限 | PC | Quest |
|---|---:|---:|---|---|
${report.metrics.map(m => `| ${m.label} | ${formatMetric(m.metric, m.current)} | ${formatMetric(m.metric, m.targetLimit)} | ${m.pcRank} | ${m.questRank} |`).join('\n')}
| 総合 | | | ${report.pcRank} | ${report.questRank} |

## ボトルネック

- PC　${names(report.pcBottlenecks)}
- Quest　${names(report.questBottlenecks)}

## 削減チェックリスト（優先順）

${report.reductionPlan.map(s => `- [ ] ${s.label}　${formatMetric(s.metric, s.current)} → ${formatMetric(s.metric, s.targetLimit)}（${formatMetric(s.metric, s.delta)} 削減）${s.action}（${s.recommendedTools.join(' / ')}）`).join('\n') || '削減の必要はありません。'}

Unity でルートを選択し、Tools/VR Forge/Avatar Optimizer/${stem} を実行してください。
設定を適用すると元画像を保持したまま共有テクスチャのインポート設定が変わります。
`
  return [
    { filename: stem + '_AvatarOptimizerEditor.cs', language: 'csharp', content: editorScript(stem, input) },
    { filename: stem + '_OptimizationPlan.md', language: 'markdown', content: plan },
    { filename: stem + '_RankReport.json', language: 'json', content: JSON.stringify(report, null, 2) },
  ]
}
