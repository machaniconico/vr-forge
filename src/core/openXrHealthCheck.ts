import type { OpenXrDiagnostics } from '@/lib/tauriBridge'
import { markdownText, normalizeDashes } from './content'

export type TargetOpenXrRuntime = 'auto' | 'steamvr' | 'quest-link' | 'vdxr' | 'monado'
export type DeviceConnectionType = 'usb-link' | 'wireless' | 'standalone-adb' | 'displayport'
export type OpenXrHealthChecklist = {
  runtimeConfirmed: boolean
  trackingStable: boolean
  boundaryConfigured: boolean
  refreshRateMatched: boolean
  layerConflictsChecked: boolean
}
export type OpenXrHealthInput = {
  diagnostics: OpenXrDiagnostics | null
  isDesktop: boolean
  targetRuntime: TargetOpenXrRuntime
  connectionType: DeviceConnectionType
  checklist: OpenXrHealthChecklist
}
export type OpenXrHealthCheckItem = { id: string; label: string; status: 'pass' | 'warn' | 'fail' | 'manual'; detail: string }
export type OpenXrHealthReport = {
  overallStatus: 'ready' | 'attention' | 'blocked'
  score: number
  checks: readonly OpenXrHealthCheckItem[]
  activeImplicitLayers: number
  runtimeMismatch: boolean
  troubleshootingSteps: readonly string[]
}

export const DEFAULT_OPENXR_CHECKLIST: Readonly<OpenXrHealthChecklist> = {
  runtimeConfirmed: false,
  trackingStable: false,
  boundaryConfigured: false,
  refreshRateMatched: false,
  layerConflictsChecked: false,
}

export const OPENXR_RUNTIME_LABELS: Record<TargetOpenXrRuntime, string> = {
  auto: '自動',
  steamvr: 'SteamVR',
  'quest-link': 'Meta Quest Link',
  vdxr: 'VDXR',
  monado: 'Monado',
}

export const OPENXR_CONNECTION_LABELS: Record<DeviceConnectionType, string> = {
  'usb-link': 'USB Link',
  wireless: '無線 Air Link・VD',
  'standalone-adb': 'スタンドアロン ADB',
  displayport: 'DisplayPort',
}

export const OPENXR_HEALTH_LABELS: Record<OpenXrHealthReport['overallStatus'], string> = {
  ready: '準備完了',
  attention: '要確認',
  blocked: '起動準備に問題あり',
}

export const OPENXR_CHECK_STATUS_LABELS: Record<OpenXrHealthCheckItem['status'], string> = {
  pass: '確認済み',
  warn: '要注意',
  fail: '要対応',
  manual: '手動確認',
}

const layerConflictStep = '追加した API Layer を設定画面で一つずつ無効にして挙動を比較してください。'

export const OPENXR_CHECKLIST_ITEMS = [
  { id: 'runtimeConfirmed', label: '使用する OpenXR ランタイムを確認した', step: '使用するランタイムの設定画面で OpenXR の既定設定を確認してください。' },
  { id: 'trackingStable', label: 'ヘッドセットとコントローラーの追跡が安定している', step: 'ヘッドセットとコントローラーを動かし、位置や向きが飛ばないか確認してください。' },
  { id: 'boundaryConfigured', label: 'プレイエリアの境界を設定した', step: 'ヘッドセットでプレイエリアの境界と床の高さを設定してください。' },
  { id: 'refreshRateMatched', label: 'リフレッシュレートが目標値と一致している', step: 'ヘッドセットのリフレッシュレートをアプリの目標 Hz に合わせてください。' },
  { id: 'layerConflictsChecked', label: 'API Layer の競合がないことを確認した', step: layerConflictStep },
] as const satisfies readonly { id: keyof OpenXrHealthChecklist; label: string; step: string }[]

const runtimeNameFragments: Record<Exclude<TargetOpenXrRuntime, 'auto'>, readonly string[]> = {
  steamvr: ['steamvr'],
  'quest-link': ['quest link', 'quest-link', 'oculus'],
  vdxr: ['vdxr', 'virtual desktop'],
  monado: ['monado'],
}

const connectionSteps: Record<DeviceConnectionType, string> = {
  'usb-link': 'USB Link の接続テストを実行し、不安定ならケーブルを PC の別の USB 3 ポートに直結してください。',
  wireless: 'PC をルーターに有線接続し、ヘッドセットを 5 GHz または 6 GHz の Wi-Fi につないで再試行してください。',
  'standalone-adb': 'ヘッドセットで USB デバッグを許可し、adb devices で状態が device になることを確認してください。',
  displayport: 'DisplayPort ケーブルを GPU に直結し、ヘッドセットの電源と USB 接続を確認してください。',
}

export function evaluateOpenXrHealth(input: OpenXrHealthInput): OpenXrHealthReport {
  const { isDesktop, targetRuntime, connectionType, checklist } = input
  const diagnostics = isDesktop ? input.diagnostics : null
  const activeName = diagnostics?.active?.name
  const activeImplicitLayers = diagnostics?.layers.filter(layer => layer.kind === 'Implicit' && !layer.disabled).length ?? 0
  const activeNameLower = activeName?.toLowerCase()
  const runtimeMismatch = !!activeNameLower && targetRuntime !== 'auto' &&
    !runtimeNameFragments[targetRuntime].some(fragment => activeNameLower.includes(fragment))
  const manyLayers = activeImplicitLayers >= 3
  const targetLabel = OPENXR_RUNTIME_LABELS[targetRuntime]
  const unavailable = isDesktop ? '診断結果を取得できていません。' : 'Web プレビューでは手動で確認してください。'

  const manualChecks: OpenXrHealthCheckItem[] = OPENXR_CHECKLIST_ITEMS.map(({ id, label }) => ({
    id, label,
    status: checklist[id] ? 'pass' : 'manual',
    detail: checklist[id] ? '確認済み' : '未確認',
  }))
  const checks: OpenXrHealthCheckItem[] = [
    {
      id: 'active-runtime', label: 'アクティブランタイム',
      status: activeName ? 'pass' : isDesktop ? 'fail' : 'manual',
      detail: activeName ?? (diagnostics ? 'アクティブランタイムが見つかりません。' : unavailable),
    },
    {
      id: 'target-runtime', label: '対象ランタイムとの一致',
      status: !activeName ? 'manual' : runtimeMismatch ? 'warn' : 'pass',
      detail: !activeName ? (diagnostics ? '比較するランタイムが見つかりません。' : unavailable)
        : targetRuntime === 'auto' ? '検出したランタイムを使用します。'
        : runtimeMismatch ? `検出: ${activeName} / 対象: ${targetLabel}` : `${targetLabel} と一致しています。`,
    },
    {
      id: 'implicit-layers', label: '有効な Implicit API Layer',
      status: !diagnostics ? 'manual' : manyLayers ? 'warn' : 'pass',
      detail: !diagnostics ? unavailable : manyLayers
        ? `${activeImplicitLayers} 件。起動失敗や遅延がある場合は不要なレイヤーを無効にしてください。`
        : `${activeImplicitLayers} 件`,
    },
    ...manualChecks,
  ]
  // The score tracks manual progress in both environments. Automatic findings gate readiness.
  const score = Math.round(100 * manualChecks.filter(check => check.status === 'pass').length / manualChecks.length)
  const overallStatus = isDesktop && !activeName ? 'blocked'
    : score >= 80 && !runtimeMismatch && !manyLayers ? 'ready' : 'attention'

  const troubleshootingSteps: string[] = []
  if (isDesktop && !diagnostics) {
    troubleshootingSteps.push('「再診断」を実行して OpenXR の診断結果を取得してください。')
  } else if ((isDesktop && !activeName) || runtimeMismatch) {
    const runtime = targetRuntime === 'auto' ? '使用するランタイム' : targetLabel
    troubleshootingSteps.push(`${runtime}の設定で既定の OpenXR ランタイムを指定し、再診断してください。`)
  }
  if (manyLayers) troubleshootingSteps.push(layerConflictStep)
  troubleshootingSteps.push(connectionSteps[connectionType])
  for (const { id, step } of OPENXR_CHECKLIST_ITEMS) {
    if (!checklist[id] && !troubleshootingSteps.includes(step)) troubleshootingSteps.push(step)
  }

  return { overallStatus, score, checks, activeImplicitLayers, runtimeMismatch, troubleshootingSteps: troubleshootingSteps.slice(0, 4) }
}

export function buildOpenXrHealthMarkdown(input: OpenXrHealthInput, report: OpenXrHealthReport): string {
  const diagnostics = input.isDesktop ? input.diagnostics : null
  const active = diagnostics?.active
  const lines = [
    '# OpenXR 接続ヘルスチェック・切り分けレポート',
    '',
    `- 環境: ${input.isDesktop ? 'デスクトップ' : 'Web プレビュー（手動確認）'}`,
    `- 判定: ${OPENXR_HEALTH_LABELS[report.overallStatus]}`,
    `- スコア: ${report.score} / 100`,
    `- 対象ランタイム: ${OPENXR_RUNTIME_LABELS[input.targetRuntime]}`,
    `- 接続方式: ${OPENXR_CONNECTION_LABELS[input.connectionType]}`,
    '',
    '## アクティブランタイム',
    `- 名前: ${markdownText(active?.name ?? '未取得')}`,
    `- マニフェスト: ${markdownText(active?.manifestPath ?? '未取得')}`,
    `- 取得元: ${markdownText(active?.source ?? '未取得')}`,
    '',
    '## チェック結果',
    ...report.checks.map(check =>
      `- ${markdownText(check.label)} (${OPENXR_CHECK_STATUS_LABELS[check.status]}): ${markdownText(check.detail)}`),
    '',
    '## OpenXR API Layer',
    ...(diagnostics?.layers.length
      ? diagnostics.layers.map(layer =>
        `- ${markdownText(layer.name)} (${markdownText(layer.kind)}${layer.disabled ? '・無効' : ''}): ${markdownText(layer.manifestPath)}`)
      : [diagnostics ? '- 登録されたレイヤーなし' : '- 未取得']),
    '',
    '## 切り分け手順',
    ...report.troubleshootingSteps.map((step, index) => `${index + 1}. ${markdownText(step)}`),
    '',
  ]
  return normalizeDashes(lines.join('\n'))
}

export function buildOpenXrHealthJson(input: OpenXrHealthInput, report: OpenXrHealthReport): string {
  return JSON.stringify({ input, report }, null, 2)
}
