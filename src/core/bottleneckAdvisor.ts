import type { DeepLink } from '../data/curriculumIndex'
import { calculateFrameBudget, REFRESH_RATES } from './optics'
import { clamp } from './spatialMath'

export const platforms = {
  'standalone-mobile': 'スタンドアロン', 'pcvr-wired': '有線 PCVR', 'pcvr-wireless': '無線 PCVR',
}
export const thermalStates = { nominal: '正常', fair: 'やや高温', serious: '高温', critical: '危険' }
export const statusLabels = { healthy: '良好', warning: '注意', critical: '要改善' }
export const msaaLevels = [1, 2, 4, 8] as const
export type BottleneckPlatform = keyof typeof platforms
export type ThermalState = keyof typeof thermalStates
export type BottleneckCategory = 'gpu-fill' | 'cpu-draw' | 'vram-bandwidth' | 'thermal' | 'latency-reprojection'
type Status = keyof typeof statusLabels

export interface BottleneckInput {
  targetHz: typeof REFRESH_RATES[number]
  platform: BottleneckPlatform
  cpuFrameMs: number
  gpuFrameMs: number
  drawCalls: number
  vramUsedMiB: number
  vramBudgetMiB: number
  memoryBandwidthPct: number
  thermalState: ThermalState
  motionToPhotonMs: number
  reprojectionPct: number
  msaa: typeof msaaLevels[number]
  foveationActive: boolean
  multiPass: boolean
  networkRttMs: number
}

export interface BottleneckCause {
  category: BottleneckCategory
  title: string
  score: number
  severity: Status
  evidence: string
  impact: string
}

export interface BottleneckAction {
  title: string
  estimatedSavings: string
  deepLink?: DeepLink
}

export interface BottleneckReport {
  budgetMs: number
  headroomMs: number | null
  warnings: string[]
  status: Status
  primaryBound: BottleneckCategory | null
  causes: BottleneckCause[]
  actions: BottleneckAction[]
}

const quest: BottleneckInput = {
  targetHz: 90, platform: 'standalone-mobile', cpuFrameMs: 6.3, gpuFrameMs: 15.6, drawCalls: 115,
  vramUsedMiB: 2400, vramBudgetMiB: 4096, memoryBandwidthPct: 68, thermalState: 'fair',
  motionToPhotonMs: 24, reprojectionPct: 8, msaa: 4, foveationActive: false, multiPass: false, networkRttMs: 0,
}
export const BOTTLENECK_PRESETS = [
  { id: 'quest', name: 'Quest 3・GPU フィルレート', ...quest },
  { id: 'draw', name: 'スタンドアロン・CPU 描画負荷', ...quest, targetHz: 72, cpuFrameMs: 18.7,
    gpuFrameMs: 8.1, drawCalls: 540, multiPass: true, msaa: 2, foveationActive: true },
  { id: 'memory', name: 'VRAM・メモリ帯域の逼迫', ...quest, platform: 'pcvr-wired', cpuFrameMs: 8,
    gpuFrameMs: 12, vramUsedMiB: 8960, vramBudgetMiB: 8192, memoryBandwidthPct: 98, thermalState: 'nominal' },
  { id: 'wireless', name: '無線 PCVR・遅延と再投影', ...quest, platform: 'pcvr-wireless', cpuFrameMs: 7,
    gpuFrameMs: 8.5, vramUsedMiB: 5400, vramBudgetMiB: 12288, memoryBandwidthPct: 45, thermalState: 'nominal',
    motionToPhotonMs: 65, reprojectionPct: 45, networkRttMs: 32 },
] as const satisfies readonly (BottleneckInput & { id: string; name: string })[]

export const measurementLimits = {
  cpuFrameMs: [0, 1000], gpuFrameMs: [0, 1000], drawCalls: [0, 1000000],
  vramUsedMiB: [0, 1048576], vramBudgetMiB: [1, 1048576], memoryBandwidthPct: [0, 100],
  motionToPhotonMs: [0, 10000], reprojectionPct: [0, 100], networkRttMs: [0, 10000],
} as const

type Measurement = keyof typeof measurementLimits
type Measurements = Omit<BottleneckInput, Measurement> & Record<Measurement, number | null>
const labels: Record<Measurement, string> = {
  cpuFrameMs: 'CPU 時間', gpuFrameMs: 'GPU 時間', drawCalls: 'ドローコール数',
  vramUsedMiB: 'VRAM 使用量', vramBudgetMiB: 'VRAM 予算', memoryBandwidthPct: 'メモリ帯域使用率',
  motionToPhotonMs: 'Motion-to-Photon', reprojectionPct: '再投影率', networkRttMs: 'ネットワーク RTT',
}

export function normalizeBottleneckInput(raw: Measurements): Measurements {
  function bounded(key: keyof typeof measurementLimits) {
    const [min, max] = measurementLimits[key]
    const value = raw[key]
    if (value === null || !Number.isFinite(value) || value < min) return null
    return clamp(key === 'drawCalls' ? Math.round(value) : value, min, max)
  }
  return {
    targetHz: REFRESH_RATES.includes(raw.targetHz) ? raw.targetHz : 90,
    platform: Object.hasOwn(platforms, raw.platform) ? raw.platform : 'standalone-mobile',
    thermalState: Object.hasOwn(thermalStates, raw.thermalState) ? raw.thermalState : 'nominal',
    msaa: msaaLevels.includes(raw.msaa) ? raw.msaa : 1,
    foveationActive: raw.foveationActive === true, multiPass: raw.multiPass === true,
    cpuFrameMs: bounded('cpuFrameMs'), gpuFrameMs: bounded('gpuFrameMs'), drawCalls: bounded('drawCalls'),
    vramUsedMiB: bounded('vramUsedMiB'), vramBudgetMiB: bounded('vramBudgetMiB'),
    memoryBandwidthPct: bounded('memoryBandwidthPct'), motionToPhotonMs: bounded('motionToPhotonMs'),
    reprojectionPct: bounded('reprojectionPct'), networkRttMs: bounded('networkRttMs'),
  }
}

type LatencyDriver = 'rtt' | 'display' | 'reprojection'

function actionFor(category: BottleneckCategory, v: Measurements, latencyDriver: LatencyDriver): BottleneckAction {
  const link = (targetTab: DeepLink['targetTab'], panel: string) => ({ targetTab, presetParams: { panel } })
  switch (category) {
    case 'gpu-fill':
      return {
        title: !v.foveationActive ? '周辺視野のシェーディング密度を下げて比較' :
          v.msaa > 1 ? `MSAA を ${v.msaa / 2}× に下げて比較` : '描画解像度を下げて GPU 時間を比較',
        estimatedSavings: v.gpuFrameMs === null ? 'GPU 時間を計測して効果を確認' :
          `GPU 負荷を 15% 減らせば ${(v.gpuFrameMs * 0.15).toFixed(2)} ms 短縮`,
        deepLink: link('calculators', !v.foveationActive ? 'foveated-rendering' : 'frame-budget'),
      }
    case 'cpu-draw':
      return {
        title: v.multiPass ? 'シングルパス描画で両眼の重複処理を削減' : '描画をバッチ化し、CPU の描画命令発行時間を比較',
        estimatedSavings: v.cpuFrameMs === null ? 'CPU 時間を計測して効果を確認' :
          `CPU 負荷を 10% 減らせば ${(v.cpuFrameMs * 0.1).toFixed(2)} ms 短縮`,
        deepLink: link('calculators', 'frame-budget'),
      }
    case 'vram-bandwidth':
      return {
        title: 'テクスチャを圧縮し、常駐ミップ数を削減',
        estimatedSavings: v.vramUsedMiB === null ? 'VRAM 使用量を計測して効果を確認' :
          `使用量を 20% 減らせば ${Math.round(v.vramUsedMiB * 0.2)} MiB 解放`,
        deepLink: link('lab', 'texture-budget'),
      }
    case 'thermal':
      return {
        title: '描画負荷を下げ、連続運転時の温度とクロックを再計測',
        estimatedSavings: v.gpuFrameMs === null ? 'GPU 時間を計測して効果を確認' :
          `描画負荷を 10% 減らせば GPU 時間を ${(v.gpuFrameMs * 0.1).toFixed(2)} ms 短縮`,
        deepLink: link('calculators', 'frame-budget'),
      }
    case 'latency-reprojection': {
      const rtt = v.networkRttMs
      const useRtt = latencyDriver === 'rtt' && rtt !== null
      return {
        title: useRtt ? '無線の混雑を避け、有線接続時と RTT を比較' : '再投影の発生箇所を記録し、描画待ちと表示遅延を確認',
        estimatedSavings: useRtt ? `RTT 半減で往復 ${(rtt / 2).toFixed(1)} ms 短縮` :
          latencyDriver === 'display' && v.motionToPhotonMs !== null ? `表示遅延を 10% 減らせば ${(v.motionToPhotonMs * 0.1).toFixed(2)} ms 短縮` :
          `再投影率を半減すると毎秒約 ${(v.targetHz * (v.reprojectionPct ?? 0) / 200).toFixed(1)} フレームの再投影を削減`,
        deepLink: link('calculators', useRtt ? 'netcode-budget' : 'comfort'),
      }
    }
  }
}

const severity = (score: number): Status => score >= 85 ? 'critical' : score >= 60 ? 'warning' : 'healthy'
const pressureScore = (pressure: number) => Math.floor(clamp(pressure, 0, 100))
const framePressure = (ms: number, budgetMs: number) => 125 * (ms / budgetMs) - 40

export function frameBudgetStatus(ms: number, budgetMs: number): Status {
  return severity(pressureScore(framePressure(ms, budgetMs)))
}

export function diagnoseBottleneck(input: Measurements): BottleneckReport {
  const v = normalizeBottleneckInput(input)
  const budgetMs = calculateFrameBudget(v.targetHz).frameMs
  const headroomMs = v.cpuFrameMs === null || v.gpuFrameMs === null ? null : budgetMs - Math.max(v.cpuFrameMs, v.gpuFrameMs)
  const wireless = v.platform === 'pcvr-wireless'
  const drawGuide = v.platform === 'standalone-mobile' ? 200 : 1500
  const warnings = (Object.keys(labels) as Measurement[])
    .filter(key => v[key] === null && (key !== 'networkRttMs' || wireless))
    .map(key => `${labels[key]}が未計測または無効なため、診断から除外しました。`)
  const memory = v.vramUsedMiB === null || v.vramBudgetMiB === null ? null : 100 * v.vramUsedMiB / v.vramBudgetMiB
  const displayPressure = (v.motionToPhotonMs ?? 0) * (wireless ? 1.5 : 2.4)
  const reprojectionPressure = (v.reprojectionPct ?? 0) * 6
  const rttPressure = wireless ? (v.networkRttMs ?? 0) * 6 : 0
  const latencyDriver: LatencyDriver = rttPressure > Math.max(displayPressure, reprojectionPressure) && v.networkRttMs !== null ? 'rtt' :
    displayPressure > reprojectionPressure && v.motionToPhotonMs !== null ? 'display' : 'reprojection'
  // Heuristics: 60 marks early pressure, 85 a limit. Correlated signals use the
  // strongest reading so the same stall isn't counted twice.
  function cause(category: BottleneckCategory, title: string, pressure: number, evidence: string, impact: string): BottleneckCause {
    const score = pressureScore(pressure)
    return { category, title, score, severity: severity(score), evidence, impact }
  }
  const frameCauses = [
    v.gpuFrameMs !== null && cause('gpu-fill', 'GPU フィルレート', framePressure(v.gpuFrameMs, budgetMs),
      `GPU ${v.gpuFrameMs ?? '未計測'} ms、MSAA ${v.msaa}×、フォービエーション${v.foveationActive ? 'あり' : 'なし'}`,
      'ピクセル処理が長いと描画完了が遅れます。'),
    (v.cpuFrameMs !== null || v.drawCalls !== null) && cause('cpu-draw', 'CPU・描画命令', Math.max(framePressure(v.cpuFrameMs ?? 0, budgetMs), Math.min(75, 60 * (v.drawCalls ?? 0) / drawGuide)),
      `CPU ${v.cpuFrameMs ?? '未計測'} ms、${v.drawCalls ?? '未計測'} ドローコール、${v.multiPass ? 'マルチ' : 'シングル'}パス`,
      '描画命令の発行が遅れると GPU に待ち時間が生じます。'),
  ]
  if ((v.cpuFrameMs ?? 0) > (v.gpuFrameMs ?? 0)) frameCauses.reverse()
  const causes = [
    ...frameCauses,
    (memory !== null || v.memoryBandwidthPct !== null) &&
      cause('vram-bandwidth', 'VRAM・メモリ帯域', Math.max(memory ?? 0, v.memoryBandwidthPct ?? 0) * 1.5 - 60,
      `VRAM ${v.vramUsedMiB ?? '未計測'} / ${v.vramBudgetMiB ?? '未計測'} MiB${memory === null ? '' : `（${memory.toFixed(1)}%）`}、帯域 ${v.memoryBandwidthPct ?? '未計測'}%`,
      'メモリの入れ替えや転送待ちでフレーム時間が不安定になります。'),
    cause('thermal', 'サーマル制限', { nominal: 0, fair: 35, serious: 80, critical: 100 }[v.thermalState],
      `温度状態は「${thermalStates[v.thermalState]}」`, '発熱でクロックが下がると連続運転中に性能が落ちます。'),
    (v.motionToPhotonMs !== null || v.reprojectionPct !== null || (wireless && v.networkRttMs !== null)) &&
      cause('latency-reprojection', '遅延・再投影',
      Math.max(displayPressure, reprojectionPressure, rttPressure),
      `Motion-to-Photon ${v.motionToPhotonMs ?? '未計測'} ms、再投影 ${v.reprojectionPct ?? '未計測'}%` + (wireless ? `、RTT ${v.networkRttMs ?? '未計測'} ms` : ''),
      '頭の動きと表示がずれ、残像や違和感が生じます。'),
  ].filter(c => c !== false).sort((a, b) => b.score - a.score).slice(0, 3)
  const leading = causes[0].severity
  const status = leading === 'healthy' && warnings.length ? 'warning' : leading
  const actions = causes.filter(c => c.severity !== 'healthy').map(c => actionFor(c.category, v, latencyDriver))
  actions.push({
    title: '同じシーンで再計測し、XR CI に性能予算を設定',
    estimatedSavings: '再発監視のため短縮量は対象外',
    deepLink: { targetTab: 'studio', presetParams: { panel: 'xr-ci' } },
  })
  return { budgetMs, headroomMs, warnings, status, primaryBound: leading === 'healthy' ? null : causes[0].category, causes, actions }
}

export function formatBottleneckMarkdown(input: Measurements, report: BottleneckReport): string {
  const v = normalizeBottleneckInput(input)
  return [
    '# VR 性能ボトルネック診断', '',
    `判定: **${statusLabels[report.status]}** / 主因: ${report.primaryBound ? report.causes[0].title : 'なし'}`,
    `フレーム予算: ${report.budgetMs.toFixed(2)} ms / 残り: ${report.headroomMs === null ? '算出不可' : `${report.headroomMs.toFixed(2)} ms`}`,
    ...report.warnings.map(warning => `- 注意: ${warning}`),
    '', '## 計測条件', '',
    `- ${platforms[v.platform]} / ${v.targetHz} Hz / 温度: ${thermalStates[v.thermalState]}`,
    `- CPU ${v.cpuFrameMs ?? '未計測'} ms / GPU ${v.gpuFrameMs ?? '未計測'} ms / ${v.drawCalls ?? '未計測'} ドローコール`,
    `- MSAA ${v.msaa}× / フォービエーション${v.foveationActive ? 'あり' : 'なし'} / ${v.multiPass ? 'マルチ' : 'シングル'}パス`,
    `- VRAM ${v.vramUsedMiB ?? '未計測'} / ${v.vramBudgetMiB ?? '未計測'} MiB / 帯域 ${v.memoryBandwidthPct ?? '未計測'}%`,
    `- Motion-to-Photon ${v.motionToPhotonMs ?? '未計測'} ms / 再投影 ${v.reprojectionPct ?? '未計測'}%` + (v.platform === 'pcvr-wireless' ? ` / RTT ${v.networkRttMs ?? '未計測'} ms` : ''),
    '', `## 原因候補 上位${report.causes.length}件`, '',
    ...report.causes.map((c, i) => `${i + 1}. **${c.title}**（${c.score}/100・${statusLabels[c.severity]}） ${c.evidence}。 ${c.impact}`),
    '', '## 優先対策と削減の目安', '',
    ...report.actions.map((a, i) => `${i + 1}. ${a.title}（${a.estimatedSavings}）`),
    '', 'スコアは計測値からの推定です。削減量は仮定に基づく試算です。', '',
  ].join('\n')
}
