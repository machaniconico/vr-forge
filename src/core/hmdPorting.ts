import type { DeepLink } from '../data/curriculumIndex'
import { getHeadset, type HeadsetId, type HeadsetProfile } from './headsets'
import { calculateFrameBudget, calculateMPixPerSecond, headsetPpd, REFRESH_RATES } from './optics'

export const COMPARISON_PRESETS = [
  { name: '主要 4 機種', ids: ['quest-3', 'vision-pro', 'ps-vr2-ps5', 'valve-index'] },
  { name: 'スタンドアロン', ids: ['quest-3', 'quest-3s', 'pico-4-ultra', 'vive-focus-vision', 'steam-frame'] },
  { name: 'PCVR / Micro-OLED', ids: ['valve-index', 'ps-vr2-pc', 'bigscreen-beyond', 'bigscreen-beyond-2e', 'vision-pro'] },
] as const satisfies readonly { name: string; ids: readonly HeadsetId[] }[]

function comparisonRow(h: HeadsetProfile) {
  const standard = REFRESH_RATES.filter(rate => h.refreshRates.includes(rate))
  const hz = standard.includes(90) ? 90 : Math.max(...(standard.length ? standard : h.refreshRates))
  return {
    ...h, hz, ppd: headsetPpd(h),
    mpixPerSecond: calculateMPixPerSecond(h.width, h.height, hz),
    frameBudgetMs: calculateFrameBudget(hz).frameMs,
  }
}
export type ComparisonRow = ReturnType<typeof comparisonRow>

export function compareHeadsets(ids: readonly HeadsetId[]) {
  const profiles = [...new Set(ids)].map(id => getHeadset(id))
    .filter(h => h.id !== 'custom' && h.width > 0 && h.height > 0)
  return profiles.length ? profiles.map(comparisonRow)
    : COMPARISON_PRESETS[0].ids.map(id => comparisonRow(getHeadset(id)))
}

export const difficultyLabels = { low: '低', medium: '中', high: '高' }
export interface PortingChecklistItem {
  priority: 1 | 2 | 3
  title: string
  detail: string
  deepLink: DeepLink
}

export function buildPortingPlan(sourceId: HeadsetId, targetId: HeadsetId) {
  const source = compareHeadsets([sourceId])[0]
  const target = compareHeadsets([targetId])[0]
  const deltas = {
    pixelRatio: target.width * target.height / (source.width * source.height),
    ppdDelta: target.ppd - source.ppd,
    drawCallRatio: source.recommendedDrawCalls && target.recommendedDrawCalls !== null
      ? target.recommendedDrawCalls / source.recommendedDrawCalls : null,
    memoryDeltaGb: source.memoryBudgetGb === null || target.memoryBudgetGb === null
      ? null : target.memoryBudgetGb - source.memoryBudgetGb,
    gpuArchChange: source.gpuArchitecture !== target.gpuArchitecture,
    runtimeChange: source.runtime !== target.runtime,
    missingExtensions: source.openXrExtensions.filter(ext => !target.openXrExtensions.includes(ext)),
    gainedExtensions: target.openXrExtensions.filter(ext => !source.openXrExtensions.includes(ext)),
    eyeTrackingChange: source.eyeTracking !== target.eyeTracking,
    panelChange: source.panel !== target.panel,
  }
  const { pixelRatio, drawCallRatio, memoryDeltaGb, gpuArchChange, runtimeChange, missingExtensions,
    gainedExtensions, eyeTrackingChange, panelChange } = deltas
  const dfrChange = source.dynamicFoveatedRendering !== target.dynamicFoveatedRendering
  const reducedBudget = (memoryDeltaGb ?? 0) < 0 || (drawCallRatio ?? 1) < 1
  // Planning heuristic: major load increases or a new GPU/runtime pair require re-budgeting.
  const difficulty: keyof typeof difficultyLabels =
    (gpuArchChange && runtimeChange) || pixelRatio >= 2 || (drawCallRatio ?? 1) <= 0.5 ? 'high'
      : runtimeChange || gpuArchChange || reducedBudget || pixelRatio >= 1.5 || eyeTrackingChange || dfrChange || panelChange
        ? 'medium' : 'low'
  const checklist: PortingChecklistItem[] = []
  function add(priority: PortingChecklistItem['priority'], title: string, detail: string,
    targetTab: DeepLink['targetTab'], panel: string) {
    checklist.push({ priority, title, detail, deepLink: { targetTab, presetParams: { panel } } })
  }
  if (source.id !== target.id) {
    if (runtimeChange || missingExtensions.length)
      add(1, '入力とランタイムを移行', target.runtime + ' で操作の割り当てを検証。' +
        (missingExtensions.length ? '移植先に記載のない拡張の代替を確認。' + missingExtensions.join('、') : ''),
      'studio', 'action-map')
    if (memoryDeltaGb === null || memoryDeltaGb < 0 || gpuArchChange)
      add(1, 'テクスチャ予算を再計算', target.memoryBudgetGb === null
        ? '接続先でメモリ上限を実測し、圧縮形式を選択。'
        : '全体の目安 ' + target.memoryBudgetGb + ' GB から描画バッファなどを除いて配分。', 'lab', 'texture-budget')
    add(reducedBudget || gpuArchChange || pixelRatio > 1 ? 1 : 2, '描画負荷を実測',
      target.gpuArchitecture + ' で ' + target.frameBudgetMs.toFixed(2) + ' ms 以内を目指す。' +
      (target.recommendedDrawCalls === null ? 'ホスト別に描画回数を計測。' : '描画回数の目安は ' + target.recommendedDrawCalls + ' 回。'),
    'calculators', 'frame-budget')
    if (eyeTrackingChange || dfrChange || pixelRatio > 1)
      add(dfrChange && !target.dynamicFoveatedRendering ? 1 : 2, 'フォービエーションを調整',
        target.dynamicFoveatedRendering ? '視線追従の利用条件と追跡喪失時の画質を確認。' : 'DFR に依存せず固定式の対応と周辺画質を確認。',
      'calculators', 'foveated-rendering')
    const changed = [...missingExtensions, ...gainedExtensions]
    if (changed.includes('XR_EXT_hand_tracking'))
      add(2, 'ハンド入力を検証', 'ピンチと握り操作を確認し、手を認識できない場合の代替操作を用意。', 'studio', 'hand-tracking')
    if (changed.some(ext => /passthrough|environment_depth/.test(ext)))
      add(2, 'MR 空間を検証', 'パススルーと深度の対応を確認し、境界表示を実機で検証。', 'calculators', 'mr-playspace')
    if (panelChange)
      add(2, '暗部と色を調整', target.panel + ' で黒つぶれと移動時の残像を確認。', 'lab', 'vr-color-lab')
    add(3, '回帰テストを追加', target.name + ' のフレーム時間を継続計測。', 'studio', 'xr-ci')
  }
  return { source, target, deltas, difficulty, checklist: checklist.sort((a, b) => a.priority - b.priority) }
}

const support = (value: boolean) => value ? '対応' : '非対応'
export const comparisonMetrics: { label: string; value: (row: ComparisonRow) => string; numeric?: boolean }[] = [
  { label: '片眼解像度', value: h => h.width + ' × ' + h.height, numeric: true },
  { label: '平均 PPD', value: h => h.ppd.toFixed(2), numeric: true },
  { label: '基準 Hz', value: h => String(h.hz), numeric: true },
  { label: '両眼 MPix/s', value: h => h.mpixPerSecond.toFixed(2), numeric: true },
  { label: '予算 ms', value: h => h.frameBudgetMs.toFixed(2), numeric: true },
  { label: 'メモリ GB', value: h => String(h.memoryBudgetGb ?? '未設定'), numeric: true },
  { label: '推奨描画回数', value: h => String(h.recommendedDrawCalls ?? '未設定'), numeric: true },
  { label: 'GPU 方式', value: h => h.gpuArchitecture },
  { label: 'レンズ', value: h => h.optics },
  { label: 'パネル', value: h => h.panel },
  { label: '視線追跡 / DFR', value: h => support(h.eyeTracking) + ' / ' + support(h.dynamicFoveatedRendering) },
  { label: 'ランタイム', value: h => h.runtime },
  { label: 'OpenXR 拡張', value: h => h.openXrExtensions.join('、') || '記載なし' },
]

export function formatPortingMarkdown(plan: ReturnType<typeof buildPortingPlan>, rows: readonly ComparisonRow[]) {
  const { source, target, difficulty, checklist } = plan
  const line = (cells: string[]) => '| ' + cells.join(' | ') + ' |'
  return [
    '# HMD 比較・移植計画', '', source.name + ' → ' + target.name + '（難易度 ' + difficultyLabels[difficulty] + '）',
    '', '## 比較マトリクス', '', line(['項目', ...rows.map(h => h.name)]), line(['---', ...rows.map(() => '---')]),
    ...comparisonMetrics.map(({ label, value }) => line([label, ...rows.map(value)])),
    '', '## 移植チェックリスト', '',
    ...checklist.map(item => '- [ ] P' + item.priority + ' ' + item.title + '　' + item.detail),
    checklist.length ? '' : '同一機種のため移植作業はありません。',
  ].join('\n')
}
