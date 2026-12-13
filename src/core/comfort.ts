import { markdownText, normalizeDashes } from './content'

export interface ComfortInput {
  locomotion: 'room-scale' | 'teleport' | 'smooth'
  rotation: 'physical' | 'snap' | 'smooth'
  speedMps: number
  accelerationMps2: number
  angularSpeedDeg: number
  vignettePercent: number
  frameTimeMs: number
  targetHz: number
  motionToPhotonMs: number
  horizonStable: boolean
}

export interface Finding {
  id: string
  title: string
  recommendation: string
  severity: 'high' | 'medium' | 'low'
}

export function calculateComfortScore(input: ComfortInput) {
  const values = [input.speedMps, input.accelerationMps2, input.angularSpeedDeg, input.vignettePercent,
    input.frameTimeMs, input.targetHz, input.motionToPhotonMs]
  if (values.some((value) => !Number.isFinite(value) || value < 0) || input.targetHz === 0 ||
    input.vignettePercent > 100) throw new RangeError('酔い診断の入力が範囲外です')
  const losses: (Finding & { impact: number })[] = []
  function add(id: string, title: string, impact: number, recommendation: string) {
    if (impact > 0) losses.push({ id, title, impact, recommendation, severity: impact >= 20 ? 'high' : impact >= 10 ? 'medium' : 'low' })
  }
  const budget = 1000 / input.targetHz
  add('frame-time', 'フレーム予算超過', Math.min(40, Math.max(0, (input.frameTimeMs / budget - 1) * 55)),
    '実機で p95 フレーム時間を測り、CPU と GPU の遅い側を削減する')
  add('latency', 'Motion-to-Photon 遅延', Math.min(24, Math.max(0, (input.motionToPhotonMs - 20) * 0.8)),
    'キュー深度と転送遅延を確認し、ランタイムの計測値と比較する')
  if (input.locomotion === 'smooth') {
    add('locomotion', '連続移動によるオプティックフロー', Math.min(36, 8 + input.speedMps * 5 + input.accelerationMps2 * 3) * (1 - input.vignettePercent / 200),
      'テレポートを選択可能にし、連続移動には速度上限と可変ビネットを用意する')
  }
  if (input.rotation === 'smooth') {
    add('turn', '連続旋回', Math.min(24, 8 + input.angularSpeedDeg / 8), 'スナップターンを選択可能にする')
  }
  if (!input.horizonStable) add('horizon', '水平線の揺れ', 18, '人工的なカメラのロールや上下動を減らす')
  losses.sort((a, b) => b.impact - a.impact)
  return { score: Math.max(0, Math.round(100 - losses.reduce((sum, loss) => sum + loss.impact, 0))), priorities: losses }
}

export type AuditEngine = 'blender' | 'unity' | 'unreal'
export type AuditTarget = 'quest' | 'pcvr' | 'vrchat'
export interface AuditMetrics {
  drawCalls?: number
  skinnedMeshes?: number
  triangles?: number
  polygons?: number
  materials?: number
  msaaSamples?: number
  singlePass?: boolean
  instancedStereo?: boolean
  mobileMultiView?: boolean
  forwardShading?: boolean
  gpuMs?: number
  cpuMs?: number
  transparentMaterials?: number
}
export interface EngineAudit {
  schemaVersion: 1
  engine: AuditEngine
  metrics: AuditMetrics
  warnings: string[]
}

export const auditMetricLabels = {
  drawCalls: '描画呼び出し数', skinnedMeshes: 'スキンメッシュ数', triangles: '三角形数',
  polygons: 'ポリゴン数', materials: 'マテリアル数', msaaSamples: 'MSAA サンプル数',
  transparentMaterials: '透過マテリアル数', gpuMs: 'GPU 時間', cpuMs: 'CPU 時間',
  singlePass: 'シングルパス', instancedStereo: 'インスタンス化ステレオ',
  mobileMultiView: 'モバイルマルチビュー', forwardShading: 'フォワード描画',
} satisfies Record<keyof AuditMetrics, string>

const counters = ['drawCalls', 'skinnedMeshes', 'triangles', 'polygons', 'materials', 'msaaSamples', 'transparentMaterials'] as const
const timings = ['gpuMs', 'cpuMs'] as const
const toggles = ['singlePass', 'instancedStereo', 'mobileMultiView', 'forwardShading'] as const
const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

export function parseEngineAuditJson(text: string): EngineAudit {
  let raw: unknown
  try { raw = JSON.parse(text.replace(/^\uFEFF/, '')) }
  catch { throw new SyntaxError('監査 JSON を読み込めません') }
  if (!record(raw) || raw.schemaVersion !== 1 || !record(raw.metrics) ||
    (raw.engine !== 'unity' && raw.engine !== 'blender' && raw.engine !== 'unreal') ||
    !Array.isArray(raw.warnings) || raw.warnings.some((warning) => typeof warning !== 'string')) {
    throw new TypeError('監査 JSON のエンジン、バージョン、メトリクス、警告を確認してください')
  }
  const metrics: AuditMetrics = {}
  for (const field of [...counters, ...timings]) {
    const value = raw.metrics[field]
    if (value === undefined || value === null) continue
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 ||
      (field !== 'cpuMs' && field !== 'gpuMs' && !Number.isSafeInteger(value))) throw new TypeError(`${auditMetricLabels[field]} が無効です`)
    metrics[field] = value
  }
  for (const field of toggles) {
    const value = raw.metrics[field]
    if (value === undefined || value === null) continue
    if (typeof value !== 'boolean') throw new TypeError(`${auditMetricLabels[field]} が無効です`)
    metrics[field] = value
  }
  return { schemaVersion: 1, engine: raw.engine, metrics, warnings: raw.warnings.map(normalizeDashes) }
}

const budgets = {
  quest: { drawCalls: 150, skinnedMeshes: 8, triangles: 200_000, materials: 80, transparentMaterials: 8 },
  pcvr: { drawCalls: 900, skinnedMeshes: 32, triangles: 1_500_000, materials: 200, transparentMaterials: 40 },
  vrchat: { drawCalls: 100, skinnedMeshes: 2, triangles: 70_000, materials: 8, transparentMaterials: 4 },
} as const
const metricGuidance = {
  drawCalls: 'Frame Debugger でパスを確認し、マテリアル共有やインスタンシングを比較する',
  skinnedMeshes: '表示範囲と更新頻度を見直し、必要な Skinned Mesh を絞る',
  triangles: '画面占有率を基に LOD と不要な内部面を見直す',
  materials: 'マテリアルスロットを集約し、アトラス化の効果を計測する',
  transparentMaterials: '重なる半透明を減らして実機でフラグメント時間を測る',
} as const
const severityOrder = { high: 0, medium: 1, low: 2 } as const
export function auditOptimization(target: AuditTarget, metrics: AuditMetrics, hz = target === 'quest' ? 72 : 90) {
  if (!Number.isFinite(hz) || hz <= 0) throw new RangeError('正のリフレッシュレートを指定してください')
  const findings: Finding[] = []
  const budgetMs = 1000 / hz
  for (const field of Object.keys(metricGuidance) as (keyof typeof metricGuidance)[]) {
    const value = metrics[field]
    const limit = budgets[target][field]
    if (value !== undefined && value > limit) findings.push({
      id: field, title: `${auditMetricLabels[field]} が目安を超過 (${value} / ${limit})`,
      recommendation: metricGuidance[field], severity: value >= limit * 1.5 ? 'high' : 'medium',
    })
  }
  for (const field of ['cpuMs', 'gpuMs'] as const) {
    if ((metrics[field] ?? 0) > budgetMs) findings.push({ id: field, title: `${auditMetricLabels[field]} がフレーム予算超過`,
      recommendation: '実機でフレームタイムの分布とボトルネックを記録する', severity: 'high' })
  }
  const stereoValues = [metrics.singlePass, metrics.instancedStereo, metrics.mobileMultiView]
  if (target !== 'vrchat' && stereoValues.some((value) => value === false) && !stereoValues.includes(true)) {
    findings.push({ id: 'stereo', title: 'シングルパス設定を確認', recommendation: '両眼描画とシェーダー互換性を実機で確認する', severity: 'medium' })
  }
  if (target !== 'vrchat' && metrics.msaaSamples !== undefined && metrics.msaaSamples !== 4) {
    findings.push({ id: 'msaa', title: 'MSAA 設定を確認', recommendation: '対応する Forward パスで 4x と現行設定を比較する', severity: 'low' })
  }
  if (target === 'quest' && metrics.forwardShading === false) findings.push({
    id: 'forward', title: 'レンダリングパスを確認', recommendation: 'Mobile Forward と Multi-View の対応状況を調べ、端末上で比較する', severity: 'medium',
  })
  findings.sort((a, b) => severityOrder[a.severity] - severityOrder[b.severity])
  return { target, hz, budgetMs, metrics, findings }
}

export function buildAuditMarkdown(result: ReturnType<typeof auditOptimization>, audit?: EngineAudit) {
  const rows = [...counters, ...timings, ...toggles].flatMap((name) => {
    const value = result.metrics[name]
    return value === undefined ? [] : [`| ${auditMetricLabels[name]} | ${typeof value === 'boolean' ? (value ? '有効' : '無効') : value} |`]
  })
  const findings = result.findings.map((item) => `- [${item.severity}] ${markdownText(item.title)}。 ${markdownText(item.recommendation)}`)
  return [
    `# ${result.target} 最適化監査`, '', `目標 ${result.hz} Hz、予算 ${result.budgetMs.toFixed(2)} ms。`,
    '件数は診断用の目安。VRChat の実際の制限はプラットフォームとアバター種別を確認する。', '',
    '| 指標 | 計測値 |', '| --- | --- |', ...rows, '', '## 改善項目', '',
    ...(findings.length ? findings : ['計測済みの項目に予算超過はありません。']), '',
    ...(audit?.warnings.length ? ['## エンジンの警告', '', ...audit.warnings.map((warning) => `- ${markdownText(warning)}`)] : []),
  ].join('\n')
}
