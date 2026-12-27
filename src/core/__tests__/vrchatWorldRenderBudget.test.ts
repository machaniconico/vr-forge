import { describe, expect, it } from 'vitest'
import { quoteCSharp } from '../csharp'
import { safeName } from '../safeName'
import { buildUnityDeployFiles, unityEntry } from '../unityDirectDeploy'
import { buildUnityPackage } from '../unityPackage'
import {
  buildWorldRenderBudgetMarkdown, createWorldRenderArea, evaluateWorldRenderBudget,
  generateWorldRenderUnityBundle, generateWorldRenderUnityScript, MIRROR_MULTIPLIERS, normalizeWorldRenderInput,
  WORLD_RENDER_BUDGETS, WORLD_RENDER_PRESETS, type WorldRenderArea, type WorldRenderBudgetInput,
  type WorldRenderOptimizations,
} from '../vrchatWorldRenderBudget'

const base = normalizeWorldRenderInput(WORLD_RENDER_PRESETS[0])

const plainArea = (patch: Partial<WorldRenderArea> = {}): WorldRenderArea => ({
  id: 'main', name: 'メイン', meshRenderers: 20, uniqueMaterials: 4, skinnedMeshes: 0,
  transparentRenderers: 0, realtimeLights: 0, staticRatio: 0.8, instancedGroups: 0, ...patch,
})

const noOptimizations: WorldRenderOptimizations = {
  staticBatching: false, gpuInstancing: false, occlusionCulling: false,
  occlusionVisibilityRatio: 0.5, meshCombineGroups: 0, textureAtlasMergeCount: 0,
  disableMirrorShadow: false,
}

const makeInput = (
  patch: Partial<WorldRenderBudgetInput> = {},
  areaPatch: Partial<WorldRenderArea> = {},
  optPatch: Partial<WorldRenderOptimizations> = {},
): WorldRenderBudgetInput => ({
  worldName: 'TestWorld',
  target: 'quest',
  areas: [plainArea(areaPatch)],
  mirrorMode: 'off',
  postProcessPasses: 0,
  activePlayers: 8,
  optimizations: { ...noOptimizations, ...optPatch },
  ...patch,
})

describe('VRChat world render budgets', () => {
  it('exports the three presets and evaluates finite Before/After metrics for each', () => {
    expect(WORLD_RENDER_PRESETS.map(p => p.name)).toEqual([
      '小規模ホームワールド（Quest 目標内）',
      '中規模イベント会場（要最適化）',
      '大型展示ホール（PC + ミラー高負荷）',
    ])
    expect(MIRROR_MULTIPLIERS).toEqual({ off: 1, 'low-players-only': 1.35, 'hq-full': 1.85 })
    const reports = WORLD_RENDER_PRESETS.map(p => evaluateWorldRenderBudget(p))
    expect(reports.map(r => r.status)).toEqual(['ok', 'over', 'over'])
    for (const r of reports) {
      for (const values of [r.before, r.after]) {
        for (const value of Object.values(values)) expect(Number.isFinite(value)).toBe(true)
      }
      expect(r.after.estimatedSetPassCalls).toBeLessThan(r.before.estimatedSetPassCalls)
      expect(r.after.estimatedBatches).toBeLessThan(r.before.estimatedBatches)
      expect(r.after.estimatedGpuMs).toBeLessThan(r.before.estimatedGpuMs)
      expect(r.after.estimatedSetPassCalls).toBeLessThanOrEqual(r.before.estimatedSetPassCalls)
      expect(r.recommendations.length).toBeGreaterThan(0)
    }
    expect(reports[2].after.estimatedTrianglesPassMultiplier).toBe(1.85)
  })

  it('reduces Batches and SetPass when Static Batching, GPU Instancing or Occlusion Culling is enabled', () => {
    const off = evaluateWorldRenderBudget(makeInput({}, { instancedGroups: 5 }, { occlusionCulling: false }))
    const staticOn = evaluateWorldRenderBudget(makeInput({}, { instancedGroups: 5 }, { staticBatching: true }))
    const instancingOn = evaluateWorldRenderBudget(makeInput({}, { instancedGroups: 5 }, { gpuInstancing: true }))
    const occlusionOn = evaluateWorldRenderBudget(makeInput({}, { instancedGroups: 5 }, {
      occlusionCulling: true, occlusionVisibilityRatio: 0.5,
    }))
    for (const on of [staticOn, instancingOn, occlusionOn]) {
      expect(on.after.estimatedBatches).toBeLessThan(off.after.estimatedBatches)
      expect(on.after.estimatedSetPassCalls).toBeLessThan(off.after.estimatedSetPassCalls)
    }
    expect(occlusionOn.after.estimatedBatches).toBeCloseTo(off.after.estimatedBatches * 0.5, 1)
    const stronger = evaluateWorldRenderBudget(makeInput({}, { instancedGroups: 5 }, {
      occlusionCulling: true, occlusionVisibilityRatio: 0.25,
    }))
    expect(stronger.after.estimatedBatches).toBeLessThan(occlusionOn.after.estimatedBatches)
    const beforeAndAfter = evaluateWorldRenderBudget(makeInput({}, { instancedGroups: 5 }, {
      staticBatching: true, gpuInstancing: true, occlusionCulling: true, occlusionVisibilityRatio: 0.4,
    }))
    expect(beforeAndAfter.reductions.setPass.percent).toBeGreaterThan(0)
    expect(beforeAndAfter.reductions.batches.percent).toBeGreaterThan(0)
    expect(beforeAndAfter.reductions.drawCallOverheadMs.amount).toBeGreaterThan(0)
  })

  it('limits Static Batching to each area’s static MeshRenderers', () => {
    const areas = [
      plainArea({ id: 'static', meshRenderers: 1, uniqueMaterials: 1, staticRatio: 1 }),
      plainArea({ id: 'skinned', meshRenderers: 0, skinnedMeshes: 150, uniqueMaterials: 20 }),
    ]
    const report = evaluateWorldRenderBudget(makeInput({ areas }, {}, { staticBatching: true }))
    expect(report.before.estimatedBatches).toBe(151)
    expect(report.after.estimatedBatches).toBe(150.45)
    expect(report.areaBreakdown[0].afterBatches).toBe(0.45)
    expect(report.areaBreakdown[1]).toMatchObject({ afterBatches: 150, afterSetPass: 20 })

    const mixed = plainArea({ meshRenderers: 4, skinnedMeshes: 150, staticRatio: 0.25 })
    const mixedReport = evaluateWorldRenderBudget(makeInput({ areas: [mixed] }, {}, { staticBatching: true }))
    expect(mixedReport.after.estimatedBatches).toBe(153.45)
  })

  it('keeps Quest over budget when only area A can use GPU Instancing', () => {
    const areas = [
      plainArea({ id: 'A', meshRenderers: 4, instancedGroups: 1, uniqueMaterials: 1 }),
      plainArea({ id: 'B', meshRenderers: 0, skinnedMeshes: 150, uniqueMaterials: 1 }),
    ]
    const report = evaluateWorldRenderBudget(makeInput({ areas }, {}, { gpuInstancing: true }))
    expect(report.areaBreakdown[1]).toMatchObject({ beforeBatches: 150, afterBatches: 150, afterSetPass: 1 })
    expect(report.areaBreakdown[0].afterBatches).toBe(1.2)
    expect(report.after.estimatedBatches).toBe(151.2)
    expect(report.metrics.find(m => m.key === 'batches')?.status).toBe('over')
    expect(report.status).toBe('over')
  })

  it('limits GPU Instancing to grouped MeshRenderers within each mixed area', () => {
    const areas = [
      plainArea({ id: 'mixed', meshRenderers: 8, instancedGroups: 1, skinnedMeshes: 12, uniqueMaterials: 20 }),
      plainArea({ id: 'ungrouped', meshRenderers: 10 }),
    ]
    const report = evaluateWorldRenderBudget(makeInput({ areas }, {}, { gpuInstancing: true }))
    expect(report.areaBreakdown[0]).toMatchObject({ afterBatches: 17.2, afterSetPass: 19.4 })
    expect(report.areaBreakdown[1]).toMatchObject({ afterBatches: 10, afterSetPass: 4 })
    expect(report.after.estimatedGpuMs).toBe(0.8)
  })

  it('limits Mesh Combine to non-skinned MeshRenderers in each area', () => {
    const areas = [
      plainArea({ id: 'mixed', meshRenderers: 10, skinnedMeshes: 10, uniqueMaterials: 20 }),
      plainArea({ id: 'skinned', meshRenderers: 0, skinnedMeshes: 150 }),
    ]
    const report = evaluateWorldRenderBudget(makeInput({ areas }, {}, { meshCombineGroups: 10 }))
    expect(report.areaBreakdown[0]).toMatchObject({ afterBatches: 18, afterSetPass: 19 })
    expect(report.areaBreakdown[1]).toMatchObject({ afterBatches: 150, afterSetPass: 4 })
    expect(report.after.estimatedBatches).toBe(168)
    expect(report.after.estimatedGpuMs).toBe(1.53)
  })

  it('preserves all 32 post-process passes and their GPU cost at 15% visibility', () => {
    const optimizations = { occlusionCulling: true, occlusionVisibilityRatio: 0.15 }
    const postOnly = evaluateWorldRenderBudget(makeInput({ areas: [], postProcessPasses: 32 }, {}, optimizations))
    expect(postOnly.before).toMatchObject({ estimatedSetPassCalls: 32, estimatedBatches: 32, estimatedGpuMs: 9.68 })
    expect(postOnly.after).toEqual(postOnly.before)

    const mixed = evaluateWorldRenderBudget(makeInput({ postProcessPasses: 32 }, {}, optimizations))
    expect(mixed.after).toMatchObject({ estimatedSetPassCalls: 32.6, estimatedBatches: 35, estimatedGpuMs: 9.71 })
    expect(mixed.areaBreakdown[0]).toMatchObject({ afterSetPass: 0.6, afterBatches: 3 })
  })

  it('applies texture atlas SetPass savings only to geometry and keeps Quest over budget', () => {
    const report = evaluateWorldRenderBudget(makeInput({ postProcessPasses: 32 }, {
      meshRenderers: 32, uniqueMaterials: 32,
    }, { textureAtlasMergeCount: 14 }))

    expect(report.areaBreakdown[0]).toMatchObject({ beforeSetPass: 32, afterSetPass: 19.2 })
    expect(report.before.estimatedSetPassCalls).toBe(64)
    expect(report.after.estimatedSetPassCalls).toBe(51.2)
    expect(report.metrics.find(m => m.key === 'setPass')).toMatchObject({ limit: 50, status: 'over' })
    expect(report.status).toBe('over')
  })

  it('applies texture atlas Batches savings only to geometry and keeps Quest over budget', () => {
    const report = evaluateWorldRenderBudget(makeInput({ postProcessPasses: 32, activePlayers: 0 }, {
      meshRenderers: 75, uniqueMaterials: 20, staticRatio: 0,
    }, { textureAtlasMergeCount: 14 }))

    expect(report.areaBreakdown[0].afterBatches).toBe(69.75)
    expect(report.before.estimatedBatches).toBe(107)
    expect(report.after.estimatedBatches).toBe(101.75)
    expect(report.metrics.find(m => m.key === 'batches')).toMatchObject({ limit: 100, status: 'over' })
    expect(report.status).toBe('over')
  })

  it.each([
    { name: 'Static Batching', optimizations: { staticBatching: true } },
    { name: 'GPU Instancing', optimizations: { gpuInstancing: true } },
    { name: 'Mesh Combine', optimizations: { meshCombineGroups: 10 } },
    { name: 'Texture Atlas', optimizations: { textureAtlasMergeCount: 14 } },
    { name: 'Occlusion Culling', optimizations: { occlusionCulling: true, occlusionVisibilityRatio: 0.15 } },
  ])('preserves post-process SetPass, Batches and GPU cost with $name', ({ optimizations }) => {
    const input = makeInput({}, { meshRenderers: 75, uniqueMaterials: 20, instancedGroups: 5 }, optimizations)
    const geometry = evaluateWorldRenderBudget(input).after
    const combined = evaluateWorldRenderBudget({ ...input, postProcessPasses: 25 }).after

    expect(combined.estimatedSetPassCalls - geometry.estimatedSetPassCalls).toBeCloseTo(25, 8)
    expect(combined.estimatedBatches - geometry.estimatedBatches).toBeCloseTo(25, 8)
    expect(combined.estimatedGpuMs - geometry.estimatedGpuMs).toBeCloseTo(7.56, 8)
  })

  it('normalizes sparse areas and explicit nullish entries safely', () => {
    const empty = evaluateWorldRenderBudget(makeInput({ areas: Array<WorldRenderArea>(1) }))
    expect(empty.input.areas).toEqual([])
    expect(empty.totals.areaCount).toBe(0)

    const valid = plainArea({ id: 'valid' })
    const areas = [, null, undefined, valid] as unknown as WorldRenderArea[]
    const report = evaluateWorldRenderBudget(makeInput({ areas }))
    expect(report.input.areas.map(item => item.meshRenderers)).toEqual([0, 0, valid.meshRenderers])
    expect(report.areaBreakdown.map(item => item.id)).toEqual(['area-2', 'area-3', 'valid'])
    expect(report.after).toEqual(evaluateWorldRenderBudget(makeInput({ areas: [valid] })).after)
  })

  it('uses the documented PC and Quest thresholds and grades metric boundaries', () => {
    expect(WORLD_RENDER_BUDGETS.quest.setPass).toEqual({ limit: 50, warn: 40 })
    expect(WORLD_RENDER_BUDGETS.quest.batches).toEqual({ limit: 100, warn: 85 })
    expect(WORLD_RENDER_BUDGETS.quest.gpuMs.limit).toBe(11.1)
    expect(WORLD_RENDER_BUDGETS.pc.setPass).toEqual({ limit: 180, warn: 150 })
    expect(WORLD_RENDER_BUDGETS.pc.batches).toEqual({ limit: 350, warn: 300 })
    expect(WORLD_RENDER_BUDGETS.pc.gpuMs.limit).toBe(9.5)

    const setPassStatus = (n: number) => evaluateWorldRenderBudget(makeInput({}, {
      meshRenderers: 10, uniqueMaterials: n,
    })).metrics.find(m => m.key === 'setPass')!.status
    expect(setPassStatus(40)).toBe('ok')
    expect(setPassStatus(41)).toBe('warn')
    expect(setPassStatus(50)).toBe('warn')
    expect(setPassStatus(51)).toBe('over')

    const batchStatus = (n: number) => evaluateWorldRenderBudget(makeInput({}, {
      meshRenderers: n, uniqueMaterials: 1,
    })).metrics.find(m => m.key === 'batches')!.status
    expect(batchStatus(84)).toBe('ok')
    expect(batchStatus(85)).toBe('warn')
    expect(batchStatus(100)).toBe('warn')
    expect(batchStatus(101)).toBe('over')

    const pcSetPass = (n: number) => evaluateWorldRenderBudget(makeInput({ target: 'pc' }, {
      meshRenderers: 10, uniqueMaterials: n,
    })).metrics.find(m => m.key === 'setPass')!.status
    expect(pcSetPass(150)).toBe('ok')
    expect(pcSetPass(151)).toBe('warn')
    expect(pcSetPass(180)).toBe('warn')
    expect(pcSetPass(181)).toBe('over')

    const pcBatch = (n: number) => evaluateWorldRenderBudget(makeInput({ target: 'pc' }, {
      meshRenderers: n, uniqueMaterials: 1,
    })).metrics.find(m => m.key === 'batches')!.status
    expect(pcBatch(297)).toBe('ok')
    expect(pcBatch(300)).toBe('warn')
    expect(pcBatch(350)).toBe('warn')
    expect(pcBatch(351)).toBe('over')

    const gpuReport = evaluateWorldRenderBudget(makeInput({ target: 'pc' }, {
      meshRenderers: 0, uniqueMaterials: 500,
    }))
    const gpu = gpuReport.metrics.find(m => m.key === 'gpuMs')!
    expect(gpu.value).toBe(10)
    expect(gpu.utilization).toBeCloseTo(105.26, 1)
    expect(gpu.status).toBe('over')
    expect(gpuReport.status).toBe('over')
  })

  it('clamps nonfinite, negative and out-of-range values without NaN or Infinity', () => {
    const broken = {
      worldName: 123,
      target: 'mobile',
      areas: [
        null,
        {
          id: 4, name: 5, meshRenderers: NaN, uniqueMaterials: -10, skinnedMeshes: Infinity,
          transparentRenderers: 5.7, realtimeLights: 999, staticRatio: -1, instancedGroups: 1e12,
        },
      ],
      mirrorMode: 'bad',
      postProcessPasses: NaN,
      activePlayers: -5,
      optimizations: {
        staticBatching: 'yes', gpuInstancing: 1, occlusionCulling: null,
        occlusionVisibilityRatio: NaN, meshCombineGroups: -2, textureAtlasMergeCount: Infinity,
        disableMirrorShadow: 0,
      },
    } as unknown as WorldRenderBudgetInput
    const normalized = normalizeWorldRenderInput(broken)
    expect(normalized.worldName).toBe('')
    expect(normalized.target).toBe('quest')
    expect(normalized.mirrorMode).toBe('off')
    expect(normalized.postProcessPasses).toBe(0)
    expect(normalized.activePlayers).toBe(0)
    expect(normalized.optimizations).toEqual({
      staticBatching: false, gpuInstancing: false, occlusionCulling: false,
      occlusionVisibilityRatio: 0.15, meshCombineGroups: 0,
      textureAtlasMergeCount: 0, disableMirrorShadow: false,
    })
    expect(normalized.areas).toHaveLength(2)
    expect(normalized.areas[0]).toMatchObject({ id: 'area-1', name: '', meshRenderers: 0, staticRatio: 0 })
    expect(normalized.areas[1]).toMatchObject({
      id: 'area-2', name: '', meshRenderers: 0, uniqueMaterials: 0, skinnedMeshes: 0,
      transparentRenderers: 5, realtimeLights: 64, staticRatio: 0, instancedGroups: 10000,
    })
    const report = evaluateWorldRenderBudget(broken)
    expect(report.status).toBe('over')
    for (const value of [
      ...Object.values(report.before), ...Object.values(report.after),
      ...report.metrics.flatMap(m => [m.value, m.utilization, m.reduction, m.reductionPercent]),
    ]) expect(Number.isFinite(value)).toBe(true)
    const empty = evaluateWorldRenderBudget(makeInput({ areas: [] }))
    expect(empty.after).toMatchObject({
      estimatedSetPassCalls: 0, estimatedBatches: 0, estimatedGpuMs: 0,
      estimatedDrawCallOverheadMs: 0, estimatedTrianglesPassMultiplier: 1,
    })
    expect(empty.reductions.batches.percent).toBe(0)
    expect(empty.status).toBe('ok')
    expect(normalizeWorldRenderInput(null as unknown as WorldRenderBudgetInput)).toMatchObject({
      worldName: '', target: 'quest', areas: [], mirrorMode: 'off',
    })
  })

  it('counts only groups in areas with MeshRenderers for GPU Instancing recommendations', () => {
    const areas = [
      plainArea({ id: 'A', meshRenderers: 0, skinnedMeshes: 100, instancedGroups: 10 }),
      plainArea({ id: 'B', meshRenderers: 100, instancedGroups: 0 }),
    ]
    const recommendation = (items: WorldRenderArea[]) =>
      evaluateWorldRenderBudget(makeInput({ areas: items })).recommendations.find(text => text.includes('GPU Instancing'))
    expect(recommendation(areas)).toBeUndefined()
    expect(recommendation([
      ...areas,
      plainArea({ id: 'C', instancedGroups: 2 }),
      plainArea({ id: 'D', instancedGroups: 3 }),
    ])).toContain(' 5 グループ')
  })

  it('suggests concrete optimizations for disabled levers, heavy mirrors and transparent loads', () => {
    const report = evaluateWorldRenderBudget(makeInput({
      mirrorMode: 'hq-full', postProcessPasses: 5, activePlayers: 40,
    }, {
      meshRenderers: 500, uniqueMaterials: 80, transparentRenderers: 150, realtimeLights: 8, instancedGroups: 4,
    }))
    const text = report.recommendations.join('\n')
    expect(text).toContain('Occlusion Culling を有効化')
    expect(text).toContain('Static Batching を適用')
    expect(text).toContain('GPU Instancing を有効化')
    expect(text).toContain('Mirror の HQ→Low/Players-only 切替')
    expect(text).toContain('透過マテリアル削減')
    expect(text).toContain('ポストプロセス')
    expect(text).toContain('リアルタイムライトを減らし')
    expect(createWorldRenderArea('x', '追加').meshRenderers).toBeGreaterThan(0)
  })
})

describe('world render Markdown and Unity exports', () => {
  it('builds Markdown with Before/After, area breakdown and escaped names', () => {
    const input = makeInput({
      worldName: '12 / 雪 "world"\n|_*', mirrorMode: 'hq-full', postProcessPasses: 2,
    }, { name: 'ホール|A_B', meshRenderers: 120, transparentRenderers: 30 })
    const report = evaluateWorldRenderBudget(input)
    const markdown = buildWorldRenderBudgetMarkdown(input, report)
    expect(markdown).toContain('## Before / After 比較')
    expect(markdown).toContain('| 指標 | Before | After | 削減量 | 削減率 | 上限 | 使用率 | 判定 |')
    expect(markdown).toContain('## エリア内訳')
    expect(markdown).toContain('## 改善提案')
    expect(markdown).toContain('- [ ]')
    expect(markdown).toContain('| ホール\\|A\\_B |')
    expect(markdown).toContain('VRForge_')
    expect(markdown).not.toContain('undefined')
  })

  it('generates a Unity Editor audit script with quoteCSharp escaping and safe filenames', () => {
    const name = '12 / 雪 "world"\\\r\n\t\u0085\u2028\u2029'
    const input = makeInput({ worldName: name, mirrorMode: 'hq-full' }, { meshRenderers: 400 })
    const report = evaluateWorldRenderBudget(input)
    const script = generateWorldRenderUnityScript(input, report)
    expect(script.filename).toBe('Editor/VRForge_' + safeName(name) + '_WorldRenderAudit.cs')
    expect(script.language).toBe('csharp')
    expect(script.content).toMatch(/^#if UNITY_EDITOR[\s\S]*public static class VRForge_[A-Za-z0-9_]+_WorldRenderAudit/)
    expect(script.content).toContain('private const string WorldName = ' + quoteCSharp(name) + ';')
    expect(script.content).toContain('StaticEditorFlags.BatchingStatic')
    expect(script.content).toContain('StaticEditorFlags.OccludeeStatic')
    expect(script.content).toContain('OcclusionArea')
    expect(script.content).toContain('ReflectionProbe')
    expect(script.content).toMatch(/Mirror/)
    expect(script.content).toContain('Debug.Log(')
    expect(script.content).toContain('Debug.LogWarning(')
    expect(script.content).toContain('ExpectedVisibilityRatio = 0.5f')
    expect(script.content).not.toMatch(/NaN|Infinity/)
    expect(script.content).toContain('[MenuItem("VRForge/Render/Audit VRForge_')

    const files = generateWorldRenderUnityBundle(input, report)
    expect(files.map(f => f.filename)).toEqual([
      script.filename,
      'VRForge_' + safeName(name) + '_WorldRenderBudget.md',
      'VRForge_' + safeName(name) + '_WorldRenderBudget.json',
    ])
    expect(JSON.parse(files[2].content)).toEqual({ input: report.input, report })
  })

  it('warns about GPU Instancing only when a shared scene material has it disabled', () => {
    const enabled = generateWorldRenderUnityScript(makeInput({}, {}, { gpuInstancing: true })).content
    const disabled = generateWorldRenderUnityScript(makeInput()).content
    expect(enabled).toContain('ExpectedGpuInstancing = true;')
    expect(disabled).toContain('ExpectedGpuInstancing = false;')
    expect(enabled).toMatch(/var sceneRoots = SceneManager\.GetActiveScene\(\)\.GetRootGameObjects\(\);/)
    expect(enabled.replace(/\s+/g, ' ')).toContain([
      'if (ExpectedGpuInstancing && meshRenderers',
      '.SelectMany(r => r.sharedMaterials)',
      '.Any(m => m != null && !m.enableInstancing))',
      'Debug.LogWarning("[VRForge] マテリアルの GPU Instancing',
    ].join(' '))
  })

  it('checks GPU Instancing only on MeshRenderers under all selections or the active scene when unselected', () => {
    const script = generateWorldRenderUnityScript(makeInput({}, {}, { gpuInstancing: true })).content.replace(/\s+/g, ' ')
    expect(script).toContain('var selectedRoots = Selection.gameObjects;')
    expect(script).toContain('var roots = selectedRoots.Length > 0 ? selectedRoots : sceneRoots;')
    expect(script).toContain('var meshRenderers = roots.SelectMany(r => r.GetComponentsInChildren<MeshRenderer>(true))')
    expect(script).toContain('if (ExpectedGpuInstancing && meshRenderers .SelectMany(r => r.sharedMaterials)')
    expect(script).not.toContain('GetComponentsInChildren<Renderer>')
  })

  it('collects distinct OcclusionAreas and ReflectionProbes under the audit roots including inactive children', () => {
    const script = generateWorldRenderUnityScript(makeInput()).content
    expect(script).toContain('var occlusionAreas = roots.SelectMany(r => r.GetComponentsInChildren<OcclusionArea>(true)).Distinct().ToArray();')
    expect(script).toContain('var reflectionProbes = roots.SelectMany(r => r.GetComponentsInChildren<ReflectionProbe>(true)).Distinct().ToArray();')
  })

  it('counts each mirror GameObject once even when multiple components match', () => {
    const script = generateWorldRenderUnityScript(makeInput()).content
    expect(script).toContain('var mirrorObjects = new HashSet<GameObject>();')
    expect(script).toContain('mirrorObjects.Add(component.gameObject);')
    expect(script).toContain('" / Mirror " + mirrorObjects.Count')
  })

  it('routes the audit script under Editor for package and direct deploy', () => {
    const files = generateWorldRenderUnityBundle(WORLD_RENDER_PRESETS[0])
    const rootFolder = 'Assets/VRForge/Render/CozyHome'
    const entries = files.map(({ filename, content }) => unityEntry({ relativePath: filename, content }))
    const paths = files.map(f => rootFolder + '/' + f.filename)
    const pkg = buildUnityPackage(entries, { rootFolder })
    expect(pkg.manifest.map(item => item.assetPath)).toEqual(paths)
    expect(pkg.manifest[0].assetPath).toContain('/Editor/VRForge_CozyHome_WorldRenderAudit.cs')
    expect(buildUnityDeployFiles(entries, rootFolder).map(f => f.relativePath))
      .toEqual(paths.flatMap(path => [path, path + '.meta']))
  })
})
