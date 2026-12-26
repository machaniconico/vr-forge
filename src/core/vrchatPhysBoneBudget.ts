import { quoteCSharp } from './csharp'
import type { GeneratedFile } from './generators'
import { unityPackageStem } from './unityPackage'
import { gradeVrchatMetric, PHYSBONE_RANK_RULES, type VrchatPlatform, type VrchatRank } from './vrchatAvatarOptimizer'

export const PHYSBONE_PARTS = {
  hair: '髪', ears: '耳', tail: 'しっぽ', skirt: 'スカート', ribbon: 'リボン', accessory: '小物',
}
export const PHYSBONE_TARGET_RANKS = ['Excellent', 'Good', 'Medium', 'Poor'] as const
const ranks: readonly VrchatRank[] = [...PHYSBONE_TARGET_RANKS, 'Very Poor']

export interface PhysBoneChain {
  id: string
  name: string
  part: keyof typeof PHYSBONE_PARTS
  rootTransformName: string
  enabled: boolean
  branchCount: number
  bonesPerBranch: number
  hasEndpointBone: boolean
  ignoreRoot: boolean
  colliderCount: number
  pull: number
  spring: number
  stiffness: number
  immobility: number
  gravity: number
  radius: number
  limitAngle: number
}

export interface PhysBoneBudgetInput {
  avatarName: string
  targetPlatform: VrchatPlatform
  targetRank: typeof PHYSBONE_TARGET_RANKS[number]
  sharedColliders: number
  chains: PhysBoneChain[]
}

export const PHYSBONE_COUNT_LIMITS = {
  sharedColliders: [0, 32], branchCount: [1, 32], bonesPerBranch: [1, 16], colliderCount: [0, 16],
} as const
export const PHYSBONE_PARAMETER_LIMITS = {
  pull: [0, 1], spring: [0, 1], stiffness: [0, 1], immobility: [0, 1],
  gravity: [-1, 1], radius: [0, 1], limitAngle: [0, 180],
} as const
export const physBoneStatus = { ok: '目標達成', warn: '上限に到達', critical: '目標超過' }
export const physBoneAssumption = '枝ごとに入力したボーン数を使用します。衝突判定は各チェーンの対象 Transform 数 × 割当コライダー数で、割当が 0 個なら 0 回です。コライダー総数は共有数と各有効チェーンの割当数の最大値です。'

export function createPhysBoneChain(id: string, rootTransformName: string, part: PhysBoneChain['part'] = 'accessory',
  branchCount = 1, bonesPerBranch = 3, colliderCount = 0): PhysBoneChain {
  return {
    id, name: PHYSBONE_PARTS[part], part, rootTransformName, enabled: true, branchCount, bonesPerBranch,
    hasEndpointBone: false, ignoreRoot: false, colliderCount,
    pull: 0.2, spring: 0.3, stiffness: 0.2, immobility: 0, gravity: 0, radius: 0.02, limitAngle: 45,
  }
}

const chain = createPhysBoneChain
export const PHYSBONE_PRESETS: readonly (PhysBoneBudgetInput & { id: string; name: string })[] = [
  {
    id: 'quest-good', name: 'Quest Good 最適化アバター', avatarName: 'QuestAvatar', targetPlatform: 'quest',
    targetRank: 'Good', sharedColliders: 2, chains: [
      chain('hair', 'Hair_Root', 'hair', 2, 3, 1),
      chain('ears', 'Ears_Root', 'ears', 2, 2, 1),
      { ...chain('tail', 'Tail_Root', 'tail', 1, 4, 1), hasEndpointBone: true },
    ],
  },
  {
    id: 'pc-good', name: 'PC Good 標準アニメアバター', avatarName: 'AnimeAvatar', targetPlatform: 'pc',
    targetRank: 'Good', sharedColliders: 5, chains: [
      chain('hair-front', 'Hair_Front', 'hair', 3, 4, 2), chain('hair-back', 'Hair_Back', 'hair', 2, 5, 2),
      chain('ears', 'Ears_Root', 'ears', 2, 3, 1), chain('tail', 'Tail_Root', 'tail', 1, 6, 2),
      chain('skirt', 'Skirt_Root', 'skirt', 3, 4, 3), chain('ribbon', 'Ribbon_Root', 'ribbon', 2, 2, 1),
    ],
  },
  {
    id: 'booth-full', name: 'BOOTH フル揺れもの（最適化前）', avatarName: 'BoothAvatar', targetPlatform: 'quest',
    targetRank: 'Good', sharedColliders: 18, chains: [
      chain('hair-front', 'Hair_Front', 'hair', 6, 9, 5), chain('hair-back', 'Hair_Back', 'hair', 5, 10, 5),
      chain('skirt', 'Skirt_Root', 'skirt', 8, 8, 8), chain('tail', 'Tail_Root', 'tail', 1, 10, 4),
      chain('ears', 'Ears_Root', 'ears', 2, 4, 2), chain('ribbon', 'Ribbon_Root', 'ribbon', 2, 5, 3),
      chain('charm', 'Charm_Root', 'accessory', 2, 5, 4), chain('belt', 'Belt_Root', 'accessory', 2, 4, 4),
      chain('sleeves', 'Sleeves_Root', 'accessory', 4, 6, 4),
    ],
  },
]

const clamp = (value: number, [min, max]: readonly [number, number]) =>
  Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : min
const count = (key: keyof typeof PHYSBONE_COUNT_LIMITS, value: number) =>
  clamp(Math.trunc(value), PHYSBONE_COUNT_LIMITS[key])
const parameter = (key: keyof typeof PHYSBONE_PARAMETER_LIMITS, value: number) =>
  clamp(Number.isFinite(value) ? value : 0, PHYSBONE_PARAMETER_LIMITS[key])
const asText = (value: string) => typeof value === 'string' ? value : ''

export function normalizePhysBoneInput(input: PhysBoneBudgetInput): PhysBoneBudgetInput {
  return {
    avatarName: asText(input.avatarName),
    targetPlatform: input.targetPlatform === 'pc' ? 'pc' : 'quest',
    targetRank: PHYSBONE_TARGET_RANKS.includes(input.targetRank) ? input.targetRank : 'Good',
    sharedColliders: count('sharedColliders', input.sharedColliders),
    chains: input.chains.map(c => ({
      id: asText(c.id), name: asText(c.name),
      part: Object.hasOwn(PHYSBONE_PARTS, c.part) ? c.part : 'accessory',
      rootTransformName: asText(c.rootTransformName), enabled: c.enabled === true,
      branchCount: count('branchCount', c.branchCount), bonesPerBranch: count('bonesPerBranch', c.bonesPerBranch),
      colliderCount: count('colliderCount', c.colliderCount), hasEndpointBone: c.hasEndpointBone === true,
      ignoreRoot: c.ignoreRoot === true,
      pull: parameter('pull', c.pull), spring: parameter('spring', c.spring), stiffness: parameter('stiffness', c.stiffness),
      immobility: parameter('immobility', c.immobility), gravity: parameter('gravity', c.gravity),
      radius: parameter('radius', c.radius), limitAngle: parameter('limitAngle', c.limitAngle),
    })),
  }
}

export function evaluatePhysBoneBudget(raw: PhysBoneBudgetInput) {
  const input = normalizePhysBoneInput(raw)
  const perChainBreakdown = input.chains.map(c => {
    // Equal-depth branches in this planning model each count their root slot and descendants.
    // Ignore Root removes one slot per branch. A modeled endpoint adds one slot per branch.
    const affectedTransforms = c.enabled
      ? c.branchCount * Math.max(0, c.bonesPerBranch - (c.ignoreRoot ? 1 : 0))
        + (c.hasEndpointBone ? c.branchCount : 0)
      : 0
    const effectiveColliderCount = c.enabled ? c.colliderCount : 0
    return {
      id: c.id, name: c.name, part: c.part, rootTransformName: c.rootTransformName, enabled: c.enabled,
      affectedTransforms, effectiveColliderCount, collisionChecks: affectedTransforms * effectiveColliderCount,
    }
  })
  const active = perChainBreakdown.filter(c => c.enabled)
  const totalComponents = active.length
  const totalAffectedTransforms = active.reduce((sum, c) => sum + c.affectedTransforms, 0)
  const totalColliders = active.reduce((max, c) => Math.max(max, c.effectiveColliderCount), input.sharedColliders)
  const totalCollisionChecks = active.reduce((sum, c) => sum + c.collisionChecks, 0)
  const totals = {
    physBoneComponents: totalComponents, physBoneTransforms: totalAffectedTransforms,
    physBoneColliders: totalColliders, physBoneCollisionChecks: totalCollisionChecks,
  }
  const metrics = (Object.keys(totals) as (keyof typeof totals)[]).map(metric => {
    const rule = PHYSBONE_RANK_RULES[metric]
    const value = totals[metric]
    return {
      metric, label: metric === 'physBoneTransforms' ? '対象 Transform' : rule.label, value,
      targetLimit: rule[input.targetPlatform][PHYSBONE_TARGET_RANKS.indexOf(input.targetRank)],
      pcRank: gradeVrchatMetric(value, rule.pc), questRank: gradeVrchatMetric(value, rule.quest),
    }
  })
  const worst = (key: 'pcRank' | 'questRank') => ranks[Math.max(...metrics.map(m => ranks.indexOf(m[key])))]
  const pcRank = worst('pcRank')
  const questRank = worst('questRank')
  const status: keyof typeof physBoneStatus = metrics.some(m => m.value > m.targetLimit) ? 'critical'
    : metrics.some(m => m.value > 0 && m.value === m.targetLimit) ? 'warn' : 'ok'

  const recommendations: string[] = []
  if (status !== 'ok') {
    const needsRoom = (metric: keyof typeof totals) => metrics.some(m => m.metric === metric && m.value >= m.targetLimit)
    const costly = [...active].sort((a, b) => b.collisionChecks - a.collisionChecks || b.affectedTransforms - a.affectedTransforms)
    const accessory = costly.find(c => c.part === 'accessory')
    const label = (c: typeof active[number]) => c.rootTransformName || c.name
    if (accessory)
      recommendations.push(`小物「${label(accessory)}」を先に無効化すると、PhysBone 1 個・対象 Transform ${accessory.affectedTransforms} 個・衝突判定 ${accessory.collisionChecks} 回を削減できます。`)
    const hair = costly.filter(c => c.part === 'hair')
    if (hair.length > 1 && needsRoom('physBoneComponents'))
      recommendations.push(`揺れ方が近い髪束（${hair.map(label).join('、')}）を共通ルートにまとめ、PhysBone を 1 個に統合してください。`)
    if (!accessory && hair.length < 2 && totalComponents && needsRoom('physBoneComponents'))
      recommendations.push('揺れが不要なチェーンを無効化し、動きを共有できるチェーンは共通ルートの PhysBone に統合してください。')
    const tips = [...active].sort((a, b) => b.affectedTransforms - a.affectedTransforms)[0]
    if (tips?.affectedTransforms && (needsRoom('physBoneTransforms') || needsRoom('physBoneCollisionChecks')))
      recommendations.push(`「${label(tips)}」の揺れが不要な末端を Ignore Transforms に追加し、残る枝とボーン数で再試算してください。`)
    const collision = costly.find(c => c.collisionChecks > 0)
    if (collision && needsRoom('physBoneCollisionChecks'))
      recommendations.push(`「${label(collision)}」から届かないコライダーを外してください。割当を 1 個減らすごとに衝突判定を ${collision.affectedTransforms} 回削減できます。`)
    if (totalColliders && needsRoom('physBoneColliders'))
      recommendations.push('未使用のコライダーをアバターから削除し、隣接した判定はカプセルにまとめてください。共有数と各チェーンの割当数を見直してください。')
  }
  if (input.targetPlatform === 'quest')
    recommendations.push('Quest の PhysBone 項目を Excellent にするには、チェーンとコライダーの両方を 0 にします。')
  if (!recommendations.length)
    recommendations.push('SDK のアバター性能表示で PhysBone の各項目を確認してください。')

  return { totalComponents, totalAffectedTransforms, totalColliders, totalCollisionChecks, pcRank, questRank,
    status, metrics, perChainBreakdown, recommendations }
}

export type PhysBoneBudgetReport = ReturnType<typeof evaluatePhysBoneBudget>

function editorScript(stem: string, input: PhysBoneBudgetInput, report: PhysBoneBudgetReport) {
  const rootCounts = new Map<string, number>()
  for (const { rootTransformName } of input.chains)
    rootCounts.set(rootTransformName, (rootCounts.get(rootTransformName) ?? 0) + 1)
  const calls = input.chains.map(c => {
    const root = quoteCSharp(c.rootTransformName)
    if (!c.rootTransformName.trim() || rootCounts.get(c.rootTransformName) !== 1)
      return `        Debug.LogWarning("空欄または重複する設定をスキップ: " + ${root}, avatar);`
    const values = [c.pull, c.spring, c.stiffness, c.immobility, c.gravity, c.radius, c.limitAngle]
      .map(n => Math.fround(n) === 0 ? '0f' : n + 'f')
    return `        if (ApplyChain(avatar, transforms, existing, ${root}, ${c.enabled}, ${values.join(', ')})) applied++;`
  }).join('\n')
  return `#if UNITY_EDITOR
using System.Linq;
using UnityEditor;
using UnityEngine;
using VRC.SDK3.Dynamics.PhysBone.Components;

public static class ${stem}_PhysBoneSetupEditor
{
    private const string UndoLabel = "VRForge PhysBone";

    [MenuItem("VRForge/PhysBone/Apply ${stem}")]
    private static void Apply()
    {
        var avatar = Selection.activeGameObject;
        if (EditorApplication.isPlayingOrWillChangePlaymode || !avatar || !avatar.scene.IsValid() || EditorUtility.IsPersistent(avatar))
        {
            Debug.LogWarning("編集モードでシーン内のアバターのルートを選択してください。");
            return;
        }
        var transforms = avatar.GetComponentsInChildren<Transform>(true);
        var existing = avatar.GetComponentsInChildren<VRCPhysBone>(true);
        Undo.IncrementCurrentGroup();
        int group = Undo.GetCurrentGroup();
        Undo.SetCurrentGroupName(UndoLabel);
        int applied = 0;
${calls}
        Undo.CollapseUndoOperations(group);
        Debug.Log($"PhysBone 設定 {applied}/${input.chains.length} 件を適用。試算 PC ${report.pcRank} / Quest ${report.questRank}。階層とコライダーを SDK で確認してください。", avatar);
    }

    private static bool ApplyChain(GameObject avatar, Transform[] transforms, VRCPhysBone[] existing,
        string target, bool enabled, float pull, float spring, float stiffness, float immobility,
        float gravity, float radius, float limitAngle)
    {
        var matches = transforms.Where(t => t.name == target).ToArray();
        if (matches.Length != 1)
        {
            Debug.LogWarning("ルートが未検出または複数: " + target, avatar);
            return false;
        }
        var root = matches[0];
        var bones = existing.Where(b => (b.rootTransform ? b.rootTransform : b.transform) == root).ToArray();
        if (bones.Length > 1)
        {
            Debug.LogWarning("同じルートを参照する PhysBone が複数: " + target, root);
            return false;
        }
        if (!enabled && bones.Length == 0) return true;

        var bone = bones.Length == 1 ? bones[0] : Undo.AddComponent<VRCPhysBone>(root.gameObject);
        Undo.RecordObject(bone, UndoLabel);
        bone.enabled = enabled;
        if (enabled)
        {
            bone.rootTransform = root;
            bone.pull = pull;
            bone.spring = spring;
            bone.stiffness = stiffness;
            bone.immobile = immobility;
            bone.gravity = gravity;
            bone.radius = radius;
            bone.limitType = VRCPhysBone.LimitType.Angle;
            bone.maxAngleX = limitAngle;
        }
        PrefabUtility.RecordPrefabInstancePropertyModifications(bone);
        return true;
    }
}
#endif
`
}

const markdownText = (value: string) => value.replace(/[\r\n\u0085\u2028\u2029]+/g, ' ')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/[\\`*_\[\]|]/g, '\\$&')

export function generatePhysBoneUnityBundle(input: PhysBoneBudgetInput, report = evaluatePhysBoneBudget(input)): GeneratedFile[] {
  const v = normalizePhysBoneInput(input)
  const stem = unityPackageStem(v.avatarName, 'Avatar')
  const chainRows = report.perChainBreakdown.map((c, i) => {
    const chain = v.chains[i]
    const flags = [chain.ignoreRoot && 'ルート除外', chain.hasEndpointBone && '末端追加'].filter(Boolean)
    const shape = `${chain.branchCount} × ${chain.bonesPerBranch}${flags.length ? '（' + flags.join('・') + '）' : ''}`
    return `| ${PHYSBONE_PARTS[c.part]} | ${markdownText(c.rootTransformName) || '未設定'} | ${c.enabled ? '有効' : '無効'} | ${shape} | ${c.affectedTransforms} | ${c.effectiveColliderCount} | ${c.collisionChecks} |`
  })
  const markdown = `# ${markdownText(v.avatarName.trim()) || stem} の PhysBone 予算

目標 ${v.targetPlatform === 'quest' ? 'Quest' : 'PC'} ${v.targetRank}（${physBoneStatus[report.status]}）

| 項目 | 現在値 | 目標上限 | PC | Quest |
| --- | ---: | ---: | --- | --- |
${report.metrics.map(m => `| ${m.label} | ${m.value} | ${m.targetLimit} | ${m.pcRank} | ${m.questRank} |`).join('\n')}
| PhysBone 評価 | | | ${report.pcRank} | ${report.questRank} |

## チェーン別の内訳

| 部位 | ルート | 状態 | 枝 × ボーン | 対象 Transform | コライダー | 衝突判定 |
| --- | --- | --- | --- | ---: | ---: | ---: |
${chainRows.join('\n') || '| チェーンなし | | | | | | |'}

${physBoneAssumption}

## 最適化チェックリスト

${report.recommendations.map(tip => '- [ ] ' + markdownText(tip)).join('\n')}
- [ ] Avatars SDK が入った Unity でアバターのルートを選び、VRForge/PhysBone/Apply ${stem} を実行する。
- [ ] 実際の階層に合わせて Multi-Child Type、Ignore Transforms、Endpoint Position と Colliders を設定する。C# は有効状態と物理パラメーターを適用する。
- [ ] VRChat SDK のビルド画面で、PhysBone の実測値とアバター全体のランクを確認する。
`
  return [
    { filename: stem + '_PhysBoneSetupEditor.cs', language: 'csharp', content: editorScript(stem, v, report) },
    { filename: stem + '_PhysBoneReport.md', language: 'markdown', content: markdown },
    { filename: stem + '_PhysBoneBudget.json', language: 'json', content: JSON.stringify({ input: v, report }, null, 2) },
  ]
}
