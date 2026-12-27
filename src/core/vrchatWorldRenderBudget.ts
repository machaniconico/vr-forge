import type { GeneratedFile } from './generators'
import { quoteCSharp } from './csharp'
import { safeName } from './safeName'

export type WorldRenderTarget = 'pc' | 'quest'
export type MirrorMode = 'off' | 'low-players-only' | 'hq-full'

export interface WorldRenderArea {
  id: string
  name: string
  meshRenderers: number
  uniqueMaterials: number
  skinnedMeshes: number
  transparentRenderers: number
  realtimeLights: number
  staticRatio: number
  instancedGroups: number
}

export interface WorldRenderOptimizations {
  staticBatching: boolean
  gpuInstancing: boolean
  occlusionCulling: boolean
  occlusionVisibilityRatio: number
  meshCombineGroups: number
  textureAtlasMergeCount: number
  disableMirrorShadow: boolean
}

export interface WorldRenderBudgetInput {
  worldName: string
  target: WorldRenderTarget
  areas: WorldRenderArea[]
  mirrorMode: MirrorMode
  postProcessPasses: number
  activePlayers: number
  optimizations: WorldRenderOptimizations
}

export const WORLD_RENDER_TARGETS: readonly WorldRenderTarget[] = ['quest', 'pc']
export const MIRROR_MODES: readonly MirrorMode[] = ['off', 'low-players-only', 'hq-full']
export const MIRROR_LABELS: Readonly<Record<MirrorMode, string>> = {
  off: '無効', 'low-players-only': 'Low · Players-only', 'hq-full': 'HQ · フル',
}
export const MIRROR_MULTIPLIERS: Readonly<Record<MirrorMode, number>> = {
  off: 1, 'low-players-only': 1.35, 'hq-full': 1.85,
}

export const AREA_LIMITS = {
  meshRenderers: [0, 100000],
  uniqueMaterials: [0, 100000],
  skinnedMeshes: [0, 100000],
  transparentRenderers: [0, 100000],
  realtimeLights: [0, 64],
  staticRatio: [0, 1],
  instancedGroups: [0, 10000],
} as const
export const WORLD_RENDER_LIMITS = {
  postProcessPasses: [0, 32],
  activePlayers: [0, 128],
  occlusionVisibilityRatio: [0.15, 1],
  meshCombineGroups: [0, 1000],
  textureAtlasMergeCount: [0, 1000],
} as const
export const WORLD_RENDER_COUNT_LIMITS = {
  postProcessPasses: WORLD_RENDER_LIMITS.postProcessPasses,
  activePlayers: WORLD_RENDER_LIMITS.activePlayers,
  occlusionVisibilityRatio: WORLD_RENDER_LIMITS.occlusionVisibilityRatio,
  meshCombineGroups: WORLD_RENDER_LIMITS.meshCombineGroups,
  textureAtlasMergeCount: WORLD_RENDER_LIMITS.textureAtlasMergeCount,
} as const

export interface WorldRenderThreshold { limit: number; warn: number }
export const WORLD_RENDER_BUDGETS: Readonly<Record<WorldRenderTarget, {
  hz: number
  frameBudgetMs: number
  setPass: WorldRenderThreshold
  batches: WorldRenderThreshold
  gpuMs: WorldRenderThreshold
}>> = {
  quest: {
    hz: 72, frameBudgetMs: 1000 / 72,
    setPass: { limit: 50, warn: 40 }, batches: { limit: 100, warn: 85 }, gpuMs: { limit: 11.1, warn: 9.5 },
  },
  pc: {
    hz: 90, frameBudgetMs: 1000 / 90,
    setPass: { limit: 180, warn: 150 }, batches: { limit: 350, warn: 300 }, gpuMs: { limit: 9.5, warn: 8.1 },
  },
}
export const worldRenderStatus = { ok: '目標内', warn: '注意', over: '予算超過' } as const
export type WorldRenderStatus = keyof typeof worldRenderStatus
export const worldRenderAssumption =
  'SetPass は固有マテリアル数＋透過・ライトパス、Batches は Mesh / Skinned / ライト・ポストプロセスから概算。GPU ms・DrawCall オーバーヘッドは計画用の係数で、実測値ではありません。'

const area = (
  id: string, name: string, meshRenderers: number, uniqueMaterials: number, skinnedMeshes: number,
  transparentRenderers: number, realtimeLights: number, staticRatio: number, instancedGroups: number,
): WorldRenderArea => ({
  id, name, meshRenderers, uniqueMaterials, skinnedMeshes, transparentRenderers, realtimeLights,
  staticRatio, instancedGroups,
})

const smallHome: WorldRenderBudgetInput = {
  worldName: 'CozyHome',
  target: 'quest',
  areas: [
    area('main', 'メインルーム', 45, 9, 4, 6, 1, 0.85, 4),
    area('garden', '小さな庭', 18, 4, 0, 2, 0, 0.9, 1),
  ],
  mirrorMode: 'off',
  postProcessPasses: 1,
  activePlayers: 4,
  optimizations: {
    staticBatching: true,
    gpuInstancing: true,
    occlusionCulling: true,
    occlusionVisibilityRatio: 0.55,
    meshCombineGroups: 2,
    textureAtlasMergeCount: 2,
    disableMirrorShadow: true,
  },
}

const mediumEvent: WorldRenderBudgetInput = {
  worldName: 'EventLounge',
  target: 'quest',
  areas: [
    area('hall', 'イベントホール', 900, 110, 40, 190, 4, 0.65, 12),
    area('stage', 'ステージ', 300, 30, 20, 70, 2, 0.5, 3),
  ],
  mirrorMode: 'low-players-only',
  postProcessPasses: 3,
  activePlayers: 40,
  optimizations: {
    staticBatching: true,
    gpuInstancing: true,
    occlusionCulling: true,
    occlusionVisibilityRatio: 0.35,
    meshCombineGroups: 10,
    textureAtlasMergeCount: 8,
    disableMirrorShadow: true,
  },
}

const largeHall: WorldRenderBudgetInput = {
  worldName: 'ExhibitionHall',
  target: 'pc',
  areas: [
    area('main', 'メインホール', 1800, 190, 30, 280, 6, 0.55, 20),
    area('gallery', '展示ギャラリー', 700, 70, 10, 120, 2, 0.4, 5),
  ],
  mirrorMode: 'hq-full',
  postProcessPasses: 4,
  activePlayers: 60,
  optimizations: {
    staticBatching: true,
    gpuInstancing: true,
    occlusionCulling: true,
    occlusionVisibilityRatio: 0.6,
    meshCombineGroups: 12,
    textureAtlasMergeCount: 6,
    disableMirrorShadow: false,
  },
}

export const WORLD_RENDER_PRESETS: readonly (WorldRenderBudgetInput & { id: string; name: string })[] = [
  { ...smallHome, id: 'small-home', name: '小規模ホームワールド（Quest 目標内）' },
  { ...mediumEvent, id: 'medium-event', name: '中規模イベント会場（要最適化）' },
  { ...largeHall, id: 'large-hall', name: '大型展示ホール（PC + ミラー高負荷）' },
]

const finiteOr = (value: unknown, fallback: number) =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback

const clamp = (value: unknown, [min, max]: readonly [number, number], fallback = min) =>
  Math.max(min, Math.min(max, finiteOr(value, fallback)))

const intClamp = (value: unknown, [min, max]: readonly [number, number], fallback = min) =>
  Math.trunc(clamp(value, [min, max], fallback))

const asText = (value: unknown) => typeof value === 'string' ? value : ''

function normalizeArea(raw: unknown, index: number): WorldRenderArea {
  const value = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const id = typeof value.id === 'string' && value.id ? value.id : 'area-' + (index + 1)
  return {
    id,
    name: asText(value.name),
    meshRenderers: intClamp(value.meshRenderers, AREA_LIMITS.meshRenderers),
    uniqueMaterials: intClamp(value.uniqueMaterials, AREA_LIMITS.uniqueMaterials),
    skinnedMeshes: intClamp(value.skinnedMeshes, AREA_LIMITS.skinnedMeshes),
    transparentRenderers: intClamp(value.transparentRenderers, AREA_LIMITS.transparentRenderers),
    realtimeLights: intClamp(value.realtimeLights, AREA_LIMITS.realtimeLights),
    staticRatio: clamp(value.staticRatio, AREA_LIMITS.staticRatio),
    instancedGroups: intClamp(value.instancedGroups, AREA_LIMITS.instancedGroups),
  }
}

export function normalizeWorldRenderInput(input: WorldRenderBudgetInput): WorldRenderBudgetInput {
  const source = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>
  const rawOptimizations = (source.optimizations && typeof source.optimizations === 'object'
    ? source.optimizations : {}) as Record<string, unknown>
  const rawAreas = Array.isArray(source.areas) ? source.areas : []
  const areas: WorldRenderArea[] = []
  rawAreas.forEach((item, index) => areas.push(normalizeArea(item, index)))
  const mirrorMode = MIRROR_MODES.includes(source.mirrorMode as MirrorMode)
    ? source.mirrorMode as MirrorMode : 'off'
  return {
    worldName: asText(source.worldName),
    target: source.target === 'pc' ? 'pc' : 'quest',
    areas,
    mirrorMode,
    postProcessPasses: intClamp(source.postProcessPasses, WORLD_RENDER_LIMITS.postProcessPasses),
    activePlayers: intClamp(source.activePlayers, WORLD_RENDER_LIMITS.activePlayers),
    optimizations: {
      staticBatching: rawOptimizations.staticBatching === true,
      gpuInstancing: rawOptimizations.gpuInstancing === true,
      occlusionCulling: rawOptimizations.occlusionCulling === true,
      occlusionVisibilityRatio: clamp(
        rawOptimizations.occlusionVisibilityRatio, WORLD_RENDER_LIMITS.occlusionVisibilityRatio,
      ),
      meshCombineGroups: intClamp(rawOptimizations.meshCombineGroups, WORLD_RENDER_LIMITS.meshCombineGroups),
      textureAtlasMergeCount: intClamp(
        rawOptimizations.textureAtlasMergeCount, WORLD_RENDER_LIMITS.textureAtlasMergeCount,
      ),
      disableMirrorShadow: rawOptimizations.disableMirrorShadow === true,
    },
  }
}

export function createWorldRenderArea(id: string, name = '新しいエリア'): WorldRenderArea {
  return {
    id, name, meshRenderers: 20, uniqueMaterials: 6, skinnedMeshes: 0, transparentRenderers: 2,
    realtimeLights: 0, staticRatio: 0.7, instancedGroups: 1,
  }
}

type Totals = {
  areaCount: number
  meshRenderers: number
  uniqueMaterials: number
  skinnedMeshes: number
  transparentRenderers: number
  realtimeLights: number
  staticRenderers: number
  staticRatio: number
  instancedGroups: number
}
type Factors = {
  batch: number; setPass: number; gpu: number; occlusion: number; mirrorShadow: number
  staticBatching: boolean; gpuInstancing: boolean; meshCombineGroups: number
}

function aggregate(areas: readonly WorldRenderArea[]): Totals {
  const total = { areaCount: areas.length, meshRenderers: 0, uniqueMaterials: 0, skinnedMeshes: 0,
    transparentRenderers: 0, realtimeLights: 0, staticRenderers: 0, staticRatio: 0, instancedGroups: 0 }
  for (const item of areas) {
    total.meshRenderers += item.meshRenderers
    total.uniqueMaterials += item.uniqueMaterials
    total.skinnedMeshes += item.skinnedMeshes
    total.transparentRenderers += item.transparentRenderers
    total.realtimeLights += item.realtimeLights
    total.staticRenderers += item.meshRenderers * item.staticRatio
    total.instancedGroups += item.instancedGroups
  }
  total.staticRatio = total.meshRenderers > 0 ? total.staticRenderers / total.meshRenderers : 0
  return total
}

function optimizationFactors(v: WorldRenderBudgetInput): Factors {
  const o = v.optimizations
  let batch = 1
  let setPass = 1
  let gpu = 1
  if (o.textureAtlasMergeCount > 0) {
    setPass -= Math.min(0.40, o.textureAtlasMergeCount * 0.03)
    batch -= Math.min(0.10, o.textureAtlasMergeCount * 0.005)
    gpu -= Math.min(0.10, o.textureAtlasMergeCount * 0.005)
  }
  const occlusion = o.occlusionCulling ? o.occlusionVisibilityRatio : 1
  const mirrorShadow = o.disableMirrorShadow && v.mirrorMode !== 'off' ? 0.85 : 1
  return {
    batch: Math.max(0.05, batch), setPass: Math.max(0.05, setPass), gpu: Math.max(0.05, gpu),
    occlusion, mirrorShadow, staticBatching: o.staticBatching,
    gpuInstancing: o.gpuInstancing, meshCombineGroups: o.meshCombineGroups,
  }
}

type RenderMetricValues = {
  estimatedSetPassCalls: number
  estimatedBatches: number
  estimatedTrianglesPassMultiplier: number
  estimatedGpuMs: number
  estimatedDrawCallOverheadMs: number
}
const round2 = (value: number) => {
  const n = Math.round((Number.isFinite(value) ? value : 0) * 100) / 100
  return Object.is(n, -0) ? 0 : n
}

function computeValues(
  v: WorldRenderBudgetInput, areas: readonly WorldRenderArea[], factors: Factors, postProcessPasses = 0,
): RenderMetricValues {
  const mirror = MIRROR_MULTIPLIERS[v.mirrorMode]
  let geometrySetPass = 0
  let geometryBatches = 0
  let geometryGpu = 0
  for (const item of areas) {
    const rendererCount = item.meshRenderers + item.skinnedMeshes
    const staticRatio = factors.staticBatching ? item.staticRatio : 0
    const instanced = factors.gpuInstancing ? Math.min(item.meshRenderers, item.instancedGroups * 4) : 0
    const combineGroups = factors.meshCombineGroups
    // Allocate shared material and transparency costs by renderer count within this area.
    const meshShare = rendererCount > 0 ? item.meshRenderers / rendererCount : 0
    const instancedShare = rendererCount > 0 ? instanced / rendererCount : 0
    const rendererSetPass = item.uniqueMaterials + item.transparentRenderers * 0.35
    const rendererGpu = rendererCount * 0.004 + rendererSetPass * 0.02 + item.transparentRenderers * 0.006
    const meshBatches = (item.meshRenderers - instanced * 0.70)
      * (1 - Math.min(0.40, combineGroups * 0.02)) * (1 - 0.55 * staticRatio)
    const meshSetPassShare = (meshShare - instancedShare * 0.15)
      * (1 - Math.min(0.20, combineGroups * 0.01)) * (1 - 0.10 * staticRatio)
    const meshGpuShare = (meshShare - instancedShare * 0.06)
      * (1 - Math.min(0.15, combineGroups * 0.01)) * (1 - 0.08 * staticRatio)
    geometrySetPass += rendererSetPass * (1 - meshShare + meshSetPassShare) + item.realtimeLights * 1.5
    geometryBatches += item.skinnedMeshes + meshBatches + item.realtimeLights * 4
    geometryGpu += rendererGpu * (1 - meshShare + meshGpuShare)
      + item.realtimeLights * (4 * 0.004 + 1.5 * 0.02 + 0.15)
  }
  const targetScale = v.target === 'quest' ? 1.35 : 1
  const postProcessGpu = postProcessPasses * (0.004 + 0.02 + 0.2)
  // Add post-processing after the geometry reductions and before the shared scaling.
  const estimatedSetPassCalls = (geometrySetPass * factors.occlusion * factors.setPass + postProcessPasses) * mirror
  const estimatedBatches = (geometryBatches * factors.occlusion * factors.batch + postProcessPasses) * mirror
  const estimatedGpuMs = (geometryGpu * factors.occlusion * factors.gpu + postProcessGpu)
    * targetScale * factors.mirrorShadow * mirror
  const overhead = estimatedBatches * (v.target === 'quest' ? 0.025 : 0.015)
  return {
    estimatedSetPassCalls: round2(estimatedSetPassCalls),
    estimatedBatches: round2(estimatedBatches),
    estimatedTrianglesPassMultiplier: mirror,
    estimatedGpuMs: round2(estimatedGpuMs),
    estimatedDrawCallOverheadMs: round2(overhead),
  }
}

const baselineFactors: Factors = {
  batch: 1, setPass: 1, gpu: 1, occlusion: 1, mirrorShadow: 1,
  staticBatching: false, gpuInstancing: false, meshCombineGroups: 0,
}

export type WorldRenderMetric = {
  key: 'setPass' | 'batches' | 'gpuMs'
  label: string
  unit: string
  value: number
  before: number
  limit: number
  warnLimit: number
  utilization: number
  status: WorldRenderStatus
  reduction: number
  reductionPercent: number
}
export type WorldRenderReduction = { before: number; after: number; amount: number; percent: number }

function reduction(before: number, after: number): WorldRenderReduction {
  const amount = round2(before - after)
  const percent = before > 0 ? round2(amount / before * 100) : 0
  return { before, after, amount, percent }
}

export function evaluateWorldRenderBudget(raw: WorldRenderBudgetInput) {
  const input = normalizeWorldRenderInput(raw)
  const budget = WORLD_RENDER_BUDGETS[input.target]
  const totals = aggregate(input.areas)
  const beforeFactors = baselineFactors
  const afterFactors = optimizationFactors(input)
  const before = computeValues(input, input.areas, beforeFactors, input.postProcessPasses)
  const after = computeValues(input, input.areas, afterFactors, input.postProcessPasses)

  function metric(
    key: WorldRenderMetric['key'], label: string, unit: string, value: number, beforeValue: number,
    threshold: WorldRenderThreshold,
  ): WorldRenderMetric {
    const utilization = threshold.limit > 0 ? round2(value / threshold.limit * 100) : 0
    const status: WorldRenderStatus = value > threshold.limit ? 'over'
      : value > threshold.warn || utilization >= 85 ? 'warn' : 'ok'
    const diff = reduction(beforeValue, value)
    return {
      key, label, unit, value, before: beforeValue, limit: threshold.limit, warnLimit: threshold.warn,
      utilization, status, reduction: diff.amount, reductionPercent: diff.percent,
    }
  }

  const metrics = [
    metric('setPass', 'SetPass Calls', '回', after.estimatedSetPassCalls, before.estimatedSetPassCalls, budget.setPass),
    metric('batches', 'Batches', '回', after.estimatedBatches, before.estimatedBatches, budget.batches),
    metric('gpuMs', '推定 GPU', 'ms', after.estimatedGpuMs, before.estimatedGpuMs, budget.gpuMs),
  ]
  const status: WorldRenderStatus = metrics.some(m => m.status === 'over') ? 'over'
    : metrics.some(m => m.status === 'warn') ? 'warn' : 'ok'
  const reductions = {
    setPass: reduction(before.estimatedSetPassCalls, after.estimatedSetPassCalls),
    batches: reduction(before.estimatedBatches, after.estimatedBatches),
    gpuMs: reduction(before.estimatedGpuMs, after.estimatedGpuMs),
    drawCallOverheadMs: reduction(before.estimatedDrawCallOverheadMs, after.estimatedDrawCallOverheadMs),
  }

  const areaBreakdown = input.areas.map(item => {
    const itemBefore = computeValues(input, [item], baselineFactors)
    const itemAfter = computeValues(input, [item], afterFactors)
    return {
      ...item,
      beforeSetPass: itemBefore.estimatedSetPassCalls,
      afterSetPass: itemAfter.estimatedSetPassCalls,
      beforeBatches: itemBefore.estimatedBatches,
      afterBatches: itemAfter.estimatedBatches,
    }
  })

  const recommendations: string[] = []
  const o = input.optimizations
  const platform = input.target === 'quest' ? 'Quest' : 'PC'
  if (!o.occlusionCulling && (totals.meshRenderers > 0 || totals.skinnedMeshes > 0))
    recommendations.push('Occlusion Culling を有効化し、OcclusionArea と Occludee Static を設定してください。可視率 ' +
      Math.round(o.occlusionVisibilityRatio * 100) + '% で描画を間引けます。')
  if (!o.staticBatching && totals.staticRenderers > 0)
    recommendations.push('Static Batching を適用し、動かない背景の ' + Math.round(totals.staticRenderers) +
      ' MeshRenderer を Batching Static に設定してください。')
  const eligibleGroups = input.areas.reduce((sum, item) =>
    item.meshRenderers > 0 && item.instancedGroups > 0 ? sum + item.instancedGroups : sum, 0)
  if (!o.gpuInstancing && eligibleGroups > 0)
    recommendations.push('GPU Instancing を有効化し、同じメッシュとマテリアルの ' + eligibleGroups +
      ' グループをまとめて描画してください。')
  if (o.meshCombineGroups === 0 && totals.meshRenderers > 20)
    recommendations.push('同じマテリアルの小物を Mesh Combine で結合し、ドローコールを削減してください。')
  if (o.textureAtlasMergeCount === 0 && totals.uniqueMaterials > 8)
    recommendations.push('テクスチャアトラス統合でマテリアル数を減らし、SetPass Calls を下げてください。')
  if (input.mirrorMode === 'hq-full')
    recommendations.push('Mirror の HQ→Low/Players-only 切替 を行い、ミラー反射の描画パスを削減してください。')
  else if (input.mirrorMode === 'low-players-only' && input.activePlayers > 16)
    recommendations.push('Mirror は Players-only のまま、想定人数 ' + input.activePlayers +
      ' 人でも表示人数を絞るかミラーを無効化してください。')
  if (!o.disableMirrorShadow && input.mirrorMode !== 'off')
    recommendations.push('ミラーの影を無効化し、反射パスの影計算を省いてください。')
  if (totals.transparentRenderers > 0 && totals.transparentRenderers / Math.max(1, totals.meshRenderers) >= 0.15)
    recommendations.push('透過マテリアル削減のため、重なりを減らすか Cutout マテリアルに置き換えてください。')
  if (input.postProcessPasses > (input.target === 'quest' ? 1 : 3))
    recommendations.push(platform + ' ではポストプロセスを ' + (input.target === 'quest' ? 1 : 3) +
      ' パス以下に抑え、演出をテクスチャへ焼き込んでください。')
  if (totals.realtimeLights > (input.target === 'quest' ? 2 : 6))
    recommendations.push('リアルタイムライトを減らし、固定光源はベイクして描画パスを削減してください。')
  if (status === 'over' && o.occlusionCulling && o.staticBatching && o.gpuInstancing)
    recommendations.push('主要な最適化が有効でも上限を超えています。エリアのメッシュ数・固有マテリアル数を見直し、' +
      platform + ' の目標内に収めてください。')
  if (status === 'over' && input.target === 'quest')
    recommendations.push('Quest 目標を超えています。必要なら PC 専用ワールドへ分け、Quest 版は軽量エリアに絞ってください。')
  if (!recommendations.length)
    recommendations.push('実機の Frame Debugger と Profiler で Batches / SetPass を確認し、描画負荷を再測定してください。')
  recommendations.push('Frame Debugger で描画順を確認し、同じマテリアルの連続描画をまとめてください。')

  return {
    input, budget, status, totals, before, after, metrics, reductions, areaBreakdown, recommendations,
    thresholds: { setPass: budget.setPass, batches: budget.batches, gpuMs: budget.gpuMs },
  }
}

export type WorldRenderBudgetReport = ReturnType<typeof evaluateWorldRenderBudget>

const markdownText = (value: string) => value.replace(/[\r\n\u0085\u2028\u2029]+/g, ' ')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/[\\`*_\[\]|]/g, '\\$&')

export function buildWorldRenderBudgetMarkdown(
  raw: WorldRenderBudgetInput, report: WorldRenderBudgetReport = evaluateWorldRenderBudget(raw),
): string {
  const v = normalizeWorldRenderInput(raw)
  const name = markdownText(v.worldName.trim()) || safeName(v.worldName)
  const target = v.target === 'quest' ? 'Quest' : 'PC'
  const metricRows = report.metrics.map(m => {
    const unit = m.unit === 'ms' ? ' ms' : ' 回'
    return `| ${m.label} | ${m.before}${unit} | ${m.value}${unit} | -${m.reduction}${unit} | -${m.reductionPercent}% | ` +
      `${m.limit}${unit} | ${m.utilization}% | ${worldRenderStatus[m.status]} |`
  }).join('\n')
  const areaRows = report.areaBreakdown.map(item =>
    `| ${markdownText(item.name) || '無名エリア'} | ${item.meshRenderers} | ${item.skinnedMeshes} | ` +
    `${item.transparentRenderers} | ${item.uniqueMaterials} | ${Math.round(item.staticRatio * 100)}% | ` +
    `${item.instancedGroups} | ${item.beforeBatches} | ${item.afterBatches} | ${item.beforeSetPass} | ${item.afterSetPass} |`)
    .join('\n')
  return `# ${name} の描画・Occlusion 予算

${target} / ${report.budget.hz} Hz / ${worldRenderStatus[report.status]}

- ミラー: ${MIRROR_LABELS[v.mirrorMode]}（三角形パス倍率 ${report.after.estimatedTrianglesPassMultiplier}x）
- ポストプロセス ${v.postProcessPasses} パス、想定人数 ${v.activePlayers} 人、エリア ${report.totals.areaCount} 個
- Static Batching ${v.optimizations.staticBatching ? '有効' : '無効'} / GPU Instancing ${v.optimizations.gpuInstancing ? '有効' : '無効'} / Occlusion Culling ${v.optimizations.occlusionCulling ? '有効（可視率 ' + Math.round(v.optimizations.occlusionVisibilityRatio * 100) + '%）' : '無効'}
- Mesh Combine ${v.optimizations.meshCombineGroups} グループ、アトラス統合 ${v.optimizations.textureAtlasMergeCount} 件、ミラー影 ${v.optimizations.disableMirrorShadow ? '無効' : '有効'}
- 推定 DrawCall オーバーヘッド ${report.before.estimatedDrawCallOverheadMs} → ${report.after.estimatedDrawCallOverheadMs} ms

## Before / After 比較

| 指標 | Before | After | 削減量 | 削減率 | 上限 | 使用率 | 判定 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
${metricRows}
| 推定 DrawCall オーバーヘッド | ${report.before.estimatedDrawCallOverheadMs} ms | ${report.after.estimatedDrawCallOverheadMs} ms | -${report.reductions.drawCallOverheadMs.amount} ms | -${report.reductions.drawCallOverheadMs.percent}% | | | |

## エリア内訳

| エリア | MeshRenderer | Skinned | 透過 | 固有マテリアル | 静的比率 | インスタンス群 | Before Batches | After Batches | Before SetPass | After SetPass |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
${areaRows || '| エリアなし | 0 | 0 | 0 | 0 | 0% | 0 | 0 | 0 | 0 | 0 |'}

${worldRenderAssumption}

## 改善提案

${report.recommendations.map(tip => '- [ ] ' + markdownText(tip)).join('\n')}
- [ ] Unity の Editor/VRForge_${safeName(v.worldName)}_WorldRenderAudit.cs を実行し、Static Batching と Occlusion Culling の設定を監査する。
- [ ] Frame Debugger と Profiler で実測値を確認し、見積もりとの差を調整する。
`
}

const floatLiteral = (value: number) => {
  const n = Math.fround(Number.isFinite(value) ? value : 0)
  return (Object.is(n, -0) ? 0 : n).toString() + 'f'
}
const intLiteral = (value: number) => String(Math.trunc(Number.isFinite(value) ? value : 0))

export function generateWorldRenderUnityScript(
  raw: WorldRenderBudgetInput, report: WorldRenderBudgetReport = evaluateWorldRenderBudget(raw),
): GeneratedFile {
  const v = normalizeWorldRenderInput(raw)
  const safe = safeName(v.worldName)
  const className = 'VRForge_' + safe + '_WorldRenderAudit'
  const script = `#if UNITY_EDITOR
using System.Collections.Generic;
using System.Linq;
using UnityEditor;
using UnityEngine;
using UnityEngine.SceneManagement;

public static class ${className}
{
    private const string WorldName = ${quoteCSharp(v.worldName)};
    private const bool TargetQuest = ${v.target === 'quest' ? 'true' : 'false'};
    private const bool ExpectedStaticBatching = ${v.optimizations.staticBatching ? 'true' : 'false'};
    private const bool ExpectedGpuInstancing = ${v.optimizations.gpuInstancing ? 'true' : 'false'};
    private const bool ExpectedOcclusionCulling = ${v.optimizations.occlusionCulling ? 'true' : 'false'};
    private const float ExpectedVisibilityRatio = ${floatLiteral(v.optimizations.occlusionVisibilityRatio)};
    private const int SetPassLimit = ${intLiteral(report.budget.setPass.limit)};
    private const int BatchLimit = ${intLiteral(report.budget.batches.limit)};
    private const float GpuLimitMs = ${floatLiteral(report.budget.gpuMs.limit)};
    private const float EstimatedSetPass = ${floatLiteral(report.after.estimatedSetPassCalls)};
    private const float EstimatedBatches = ${floatLiteral(report.after.estimatedBatches)};
    private const float EstimatedGpuMs = ${floatLiteral(report.after.estimatedGpuMs)};

    [MenuItem("VRForge/Render/Audit ${className}")]
    public static void Audit()
    {
        var selected = Selection.activeGameObject;
        var sceneRoots = SceneManager.GetActiveScene().GetRootGameObjects();
        var selectedRoots = Selection.gameObjects;
        var roots = selectedRoots.Length > 0 ? selectedRoots : sceneRoots;
        var meshRenderers = roots.SelectMany(r => r.GetComponentsInChildren<MeshRenderer>(true)).Distinct().ToArray();
        var skinnedMeshes = roots.SelectMany(r => r.GetComponentsInChildren<SkinnedMeshRenderer>(true)).Distinct().ToArray();
        int batchingStatic = 0;
        int occludeeStatic = 0;
        int occluderStatic = 0;
        foreach (var renderer in meshRenderers)
        {
            var flags = GameObjectUtility.GetStaticEditorFlags(renderer.gameObject);
            if ((flags & StaticEditorFlags.BatchingStatic) != 0) batchingStatic++;
            if ((flags & StaticEditorFlags.OccludeeStatic) != 0) occludeeStatic++;
            if ((flags & StaticEditorFlags.OccluderStatic) != 0) occluderStatic++;
        }
        int transparent = meshRenderers.Count(r => r.sharedMaterials.Any(m => m != null && m.renderQueue > 2500));
        var mirrorObjects = new HashSet<GameObject>();
        foreach (var root in roots)
        {
            foreach (var component in root.GetComponentsInChildren<Component>(true))
            {
                if (component == null) continue;
                if (component.GetType().Name.IndexOf("Mirror", System.StringComparison.OrdinalIgnoreCase) >= 0 ||
                    component.gameObject.name.IndexOf("Mirror", System.StringComparison.OrdinalIgnoreCase) >= 0)
                    mirrorObjects.Add(component.gameObject);
            }
        }
        var occlusionAreas = roots.SelectMany(r => r.GetComponentsInChildren<OcclusionArea>(true)).Distinct().ToArray();
        var reflectionProbes = roots.SelectMany(r => r.GetComponentsInChildren<ReflectionProbe>(true)).Distinct().ToArray();

        Debug.Log("[VRForge] " + WorldName + " 描画監査: MeshRenderer " + meshRenderers.Length +
            " / Skinned " + skinnedMeshes.Length + " / 透過 " + transparent + " / Mirror " + mirrorObjects.Count +
            " / OcclusionArea " + occlusionAreas.Length + " / ReflectionProbe " + reflectionProbes.Length, selected);
        Debug.Log("[VRForge] Static Batching 対象 " + batchingStatic + "/" + meshRenderers.Length +
            "（期待 " + ExpectedStaticBatching + "） / Occluder Static " + occluderStatic +
            " / Occludee Static " + occludeeStatic +
            " / Occlusion Culling（期待 " + ExpectedOcclusionCulling +
            "、可視率 " + ExpectedVisibilityRatio.ToString("0.00") + "）", selected);
        Debug.Log("[VRForge] 推定 SetPass " + EstimatedSetPass + "/" + SetPassLimit +
            " / Batches " + EstimatedBatches + "/" + BatchLimit +
            " / GPU " + EstimatedGpuMs + "/" + GpuLimitMs + " ms（" + (TargetQuest ? "Quest" : "PC") + "）", selected);
        if (ExpectedStaticBatching && batchingStatic == 0)
            Debug.LogWarning("[VRForge] Batching Static が未設定です。静的背景に StaticEditorFlags.BatchingStatic を設定してください。", selected);
        if (ExpectedGpuInstancing && meshRenderers
            .SelectMany(r => r.sharedMaterials)
            .Any(m => m != null && !m.enableInstancing))
            Debug.LogWarning("[VRForge] マテリアルの GPU Instancing を有効化してください。", selected);
        if (ExpectedOcclusionCulling && (occlusionAreas.Length == 0 || occludeeStatic == 0))
            Debug.LogWarning("[VRForge] OcclusionArea または Occludee Static が不足しています。Occlusion Culling を確認してください。", selected);
        if (EstimatedSetPass > SetPassLimit || EstimatedBatches > BatchLimit || EstimatedGpuMs > GpuLimitMs)
            Debug.LogWarning("[VRForge] 見積もりが上限を超過しています。Frame Debugger で描画を確認してください。", selected);
    }
}
#endif
`
  return {
    filename: 'Editor/VRForge_' + safe + '_WorldRenderAudit.cs',
    language: 'csharp',
    content: script,
  }
}

export function generateWorldRenderUnityBundle(
  raw: WorldRenderBudgetInput, report: WorldRenderBudgetReport = evaluateWorldRenderBudget(raw),
): GeneratedFile[] {
  const v = normalizeWorldRenderInput(raw)
  const safe = safeName(v.worldName)
  return [
    generateWorldRenderUnityScript(v, report),
    {
      filename: 'VRForge_' + safe + '_WorldRenderBudget.md',
      language: 'markdown',
      content: buildWorldRenderBudgetMarkdown(v, report),
    },
    {
      filename: 'VRForge_' + safe + '_WorldRenderBudget.json',
      language: 'json',
      content: JSON.stringify({ input: v, report }, null, 2),
    },
  ]
}
