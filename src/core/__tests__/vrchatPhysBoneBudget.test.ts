import { describe, expect, it } from 'vitest'
import { buildUnityDeployFiles, unityEntry } from '../unityDirectDeploy'
import { buildUnityPackage, unityPackageStem } from '../unityPackage'
import {
  createPhysBoneChain, evaluatePhysBoneBudget, generatePhysBoneUnityBundle, normalizePhysBoneInput,
  PHYSBONE_PRESETS, type PhysBoneBudgetInput,
} from '../vrchatPhysBoneBudget'

const empty: PhysBoneBudgetInput = {
  avatarName: 'Avatar', targetPlatform: 'quest', targetRank: 'Excellent', sharedColliders: 0, chains: [],
}
const create = (id = 'base') => createPhysBoneChain(id, 'Root_' + id)

describe('PhysBone presets', () => {
  it.each([
    ['Quest Good 最適化アバター', [3, 15, 2, 15], 'Excellent', 'Good', 'ok'],
    ['PC Good 標準アニメアバター', [6, 50, 5, 102], 'Good', 'Very Poor', 'ok'],
    ['BOOTH フル揺れもの（最適化前）', [9, 238, 18, 1286], 'Very Poor', 'Very Poor', 'critical'],
  ])('evaluates %s', (name, totals, pc, quest, status) => {
    const input = PHYSBONE_PRESETS.find(p => p.name === name)!
    const report = evaluatePhysBoneBudget(input)
    expect([report.totalComponents, report.totalAffectedTransforms, report.totalColliders, report.totalCollisionChecks]).toEqual(totals)
    expect([report.pcRank, report.questRank, report.status]).toEqual([pc, quest, status])
  })

  it('prioritizes a concrete accessory reduction, then suggests merging, ignoring tips and trimming colliders', () => {
    const report = evaluatePhysBoneBudget(PHYSBONE_PRESETS[2])
    expect(report.recommendations[0]).toContain('Sleeves_Root')
    expect(report.recommendations[0]).toContain('衝突判定 96 回')
    expect(report.recommendations.slice(1).join('\n')).toMatch(/共通ルート.*統合[\s\S]*Ignore Transforms[\s\S]*届かないコライダー[\s\S]*Excellent/)
  })
})

describe('PhysBone budget math', () => {
  it('counts branches, endpoints, ignored roots and assigned colliders per chain', () => {
    const report = evaluatePhysBoneBudget({
      ...empty, sharedColliders: 5, chains: [
        { ...create('hair'), branchCount: 3, bonesPerBranch: 4, hasEndpointBone: true, ignoreRoot: true, colliderCount: 2 },
        { ...create('tail'), bonesPerBranch: 2, colliderCount: 0 },
        { ...create('ignored'), branchCount: 4, bonesPerBranch: 1, ignoreRoot: true, colliderCount: 6 },
        { ...create('disabled'), enabled: false, branchCount: 32, colliderCount: 16 },
      ],
    })
    expect(report).toMatchObject({ totalComponents: 3, totalAffectedTransforms: 14, totalColliders: 6, totalCollisionChecks: 24 })
    expect(report.perChainBreakdown.map(c => [c.enabled, c.affectedTransforms, c.effectiveColliderCount, c.collisionChecks]))
      .toEqual([[true, 12, 2, 24], [true, 2, 0, 0], [true, 0, 6, 0], [false, 0, 0, 0]])
  })

  it('matches the recommended savings when removing the last assigned collider', () => {
    const chain = createPhysBoneChain('hair', 'Hair_Root', 'hair', 32, 16, 1)
    const input: PhysBoneBudgetInput = {
      ...empty, targetPlatform: 'pc', targetRank: 'Good', sharedColliders: 18, chains: [chain],
    }
    const before = evaluatePhysBoneBudget(input)
    const after = evaluatePhysBoneBudget({ ...input, chains: [{ ...chain, colliderCount: 0 }] })
    expect(before.perChainBreakdown[0]).toMatchObject({ effectiveColliderCount: 1, collisionChecks: 512 })
    expect(after.perChainBreakdown[0]).toMatchObject({ effectiveColliderCount: 0, collisionChecks: 0 })
    expect(before).toMatchObject({ totalColliders: 18, totalCollisionChecks: 512 })
    expect(after).toMatchObject({ totalColliders: 18, totalCollisionChecks: 0 })
    const savings = before.totalCollisionChecks - after.totalCollisionChecks
    expect(savings).toBeGreaterThan(0)
    expect(before.recommendations.join('\n')).toContain(
      `「Hair_Root」から届かないコライダーを外してください。割当を 1 個減らすごとに衝突判定を ${savings} 回削減できます。`,
    )
  })

  it('counts shared avatar colliders even with all chains disabled', () => {
    const input = { ...empty, chains: [{ ...create(), enabled: false, colliderCount: 16 }] }
    expect(evaluatePhysBoneBudget(input)).toMatchObject({ totalColliders: 0, questRank: 'Excellent', status: 'ok' })
    expect(evaluatePhysBoneBudget({ ...input, sharedColliders: 1 }))
      .toMatchObject({ totalColliders: 1, totalCollisionChecks: 0, questRank: 'Good', status: 'critical' })
  })

  it('clamps invalid, fractional and excessive values before calculation or export', () => {
    const input = {
      ...empty, sharedColliders: -1, chains: [
        { ...create('low'), branchCount: NaN, bonesPerBranch: -20, colliderCount: NaN, pull: NaN, gravity: -30, radius: -8, limitAngle: 1e12 },
        { ...create('high'), branchCount: 1e12, bonesPerBranch: 1e12, colliderCount: 1e12, spring: 5, stiffness: -1, immobility: Infinity, hasEndpointBone: true },
        { ...create('fraction'), branchCount: 2.9, bonesPerBranch: 4.9, colliderCount: 1.9, gravity: -0.25 },
      ],
    }
    const normalized = normalizePhysBoneInput(input)
    expect(normalized.sharedColliders).toBe(0)
    expect(normalized.chains).toMatchObject([
      { branchCount: 1, bonesPerBranch: 1, colliderCount: 0, pull: 0, gravity: -1, radius: 0, limitAngle: 180 },
      { branchCount: 32, bonesPerBranch: 16, colliderCount: 16, spring: 1, stiffness: 0, immobility: 0 },
      { branchCount: 2, bonesPerBranch: 4, colliderCount: 1, gravity: -0.25 },
    ])
    expect(normalizePhysBoneInput({ ...input, sharedColliders: NaN }).sharedColliders).toBe(0)
    expect(normalizePhysBoneInput({ ...input, sharedColliders: 1e12 }).sharedColliders).toBe(32)
    expect(evaluatePhysBoneBudget(input)).toMatchObject({ totalAffectedTransforms: 553, totalCollisionChecks: 8712 })
    expect(input.chains[0].branchCount).toBeNaN()
    const files = generatePhysBoneUnityBundle(input)
    expect(JSON.parse(files[2].content).input).toEqual(normalized)
    expect(files[0].content).not.toMatch(/NaN|Infinity/)
  })

  it('warns at a positive target ceiling and reports over-budget independently of the other platform', () => {
    const input = { ...empty, targetRank: 'Good' as const, sharedColliders: 4 }
    expect(evaluatePhysBoneBudget(input)).toMatchObject({ status: 'warn', questRank: 'Good', pcRank: 'Excellent' })
    expect(evaluatePhysBoneBudget({ ...input, sharedColliders: 5 })).toMatchObject({ status: 'critical', questRank: 'Medium', pcRank: 'Good' })
    expect(evaluatePhysBoneBudget({ ...input, targetPlatform: 'pc', sharedColliders: 5 })).toMatchObject({ status: 'ok' })
  })
})

const ranks = ['Excellent', 'Good', 'Medium', 'Poor', 'Very Poor']
const transformChains = (n: number, colliderCount = 0) => Array.from({ length: Math.ceil(n / 16) }, (_, i) => ({
  ...create(String(i)), bonesPerBranch: Math.min(16, n - i * 16), colliderCount,
}))

describe('PhysBone PC and Quest rank boundaries', () => {
  it.each([
    { metric: 'physBoneComponents', pc: [4, 8, 16, 32], quest: [0, 4, 6, 8],
      input: (n: number) => ({ ...empty, chains: Array.from({ length: n }, (_, i) => ({
        ...create(String(i)), ignoreRoot: true, bonesPerBranch: 1,
      })) }) },
    { metric: 'physBoneTransforms', pc: [16, 64, 128, 256], quest: [0, 16, 32, 64],
      input: (n: number) => ({ ...empty, chains: transformChains(n) }) },
    { metric: 'physBoneColliders', pc: [4, 8, 16, 32], quest: [0, 4, 8, 16],
      input: (n: number) => ({ ...empty, sharedColliders: n }) },
    { metric: 'physBoneCollisionChecks', pc: [32, 128, 256, 512], quest: [0, 16, 32, 64],
      input: (n: number) => ({ ...empty, chains: transformChains(n, 1) }) },
  ])('uses inclusive limits for $metric on both platforms', ({ metric, pc, quest, input }) => {
    for (const [key, limits] of [['pcRank', pc], ['questRank', quest]] as const) {
      expect(evaluatePhysBoneBudget(input(0)).metrics.find(m => m.metric === metric)?.[key]).toBe('Excellent')
      for (const [i, limit] of limits.entries()) {
        const at = evaluatePhysBoneBudget(input(limit)).metrics.find(m => m.metric === metric)
        expect(at).toMatchObject({ value: limit, [key]: ranks[i] })
        // 32 is the maximum representable unique-collider count.
        if (metric === 'physBoneColliders' && limit === 32) continue
        const above = evaluatePhysBoneBudget(input(limit + 1)).metrics.find(m => m.metric === metric)
        expect(above).toMatchObject({ value: limit + 1, [key]: ranks[i + 1] })
      }
    }
  })
})

describe('PhysBone Unity exports', () => {
  it('escapes C# strings and generates a safe identifier, normalized JSON and Japanese Markdown', () => {
    const input = {
      ...empty, avatarName: '12 / 雪 "avatar"', chains: [
        { ...create(), rootTransformName: '髪"\\\r\n\t\u0000\u0085\u2028\u2029|Root', gravity: -0.25 },
        { ...create('off'), enabled: false },
        { ...create('duplicate1'), rootTransformName: 'Duplicate' },
        { ...create('duplicate2'), rootTransformName: 'Duplicate' },
      ],
    }
    const stem = unityPackageStem(input.avatarName, 'Avatar')
    const report = evaluatePhysBoneBudget(input)
    const [script, markdown, json] = generatePhysBoneUnityBundle(input, report)
    expect(script.filename).toBe(stem + '_PhysBoneSetupEditor.cs')
    expect(script.content).toMatch(/^#if UNITY_EDITOR[\s\S]*public static class [A-Za-z_][A-Za-z0-9_]*_PhysBoneSetupEditor/)
    expect(script.content).toContain(`[MenuItem("VRForge/PhysBone/Apply ${stem}")]`)
    expect(script.content).toContain(String.raw`"髪\"\\\r\n\t\u0000\u0085\u2028\u2029|Root", true,`)
    expect(script.content).toContain('"Root_off", false,')
    expect(script.content).toContain('-0.25f')
    expect(script.content).not.toContain('"Duplicate", true,')
    expect(script.content).toContain('Undo.RecordObject')
    expect(script.content).toContain('Undo.AddComponent<VRCPhysBone>')
    expect(script.content).toContain('bone.immobile = immobility;')
    expect(script.content).not.toContain('bone.immobility')
    expect(script.content).toContain('Debug.Log(')
    expect(markdown.filename).toBe(stem + '_PhysBoneReport.md')
    expect(markdown.content).toContain('| 現在値 | 目標上限 | PC | Quest |')
    expect(markdown.content).toContain(String.raw`\|Root`)
    expect(markdown.content).toContain('## 最適化チェックリスト')
    expect(json.filename).toBe(stem + '_PhysBoneBudget.json')
    expect(JSON.parse(json.content)).toEqual({ input, report })
  })

  it('routes only the C# file to Editor for package and direct deploy', () => {
    const files = generatePhysBoneUnityBundle(PHYSBONE_PRESETS[0])
    const entries = files.map(({ filename, content }) => ({ relativePath: filename, content }))
    const rootFolder = 'Assets/VRForge/PhysBone/QuestAvatar'
    const paths = files.map(({ filename, language }) => rootFolder + '/' + (language === 'csharp' ? 'Editor/' : '') + filename)
    const pkg = buildUnityPackage(entries.map(unityEntry), { rootFolder })
    const deploy = buildUnityDeployFiles(entries, rootFolder)
    expect(pkg.manifest.map(item => item.assetPath)).toEqual(paths)
    expect(deploy.map(item => item.relativePath)).toEqual(paths.flatMap(path => [path, path + '.meta']))
  })
})
