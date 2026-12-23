import type { ApkInspectionReport } from '@/lib/tauriBridge'
import type { Benchmark } from './portfolioBuilder'
import type { PerformanceRank } from './vrmAudit'
import { MODEL_AUDIT_CATEGORY } from '@/data/catalog'
import { calculateFrameBudget } from './optics'
import { markdownText } from './content'
import { formatBytes } from './display'

export const stores = {
  'meta-horizon': 'Meta Horizon Store VRC',
  steamvr: 'SteamVR',
  vrchat: 'VRChat',
}
export type StoreTarget = keyof typeof stores
export type BenchmarkRecord = Benchmark
export type CheckStatus = 'pass' | 'warn' | 'fail' | 'pending'
export const statusLabels = { pass: '合格', warn: '注意', fail: '不合格', pending: '未確認' }
export const submissionLabels = { pass: '提出可', warn: '要確認', fail: '要修正', pending: '確認待ち' }
export const preflightNote = 'VR Forge の目安です。提出前に各サービスの最新要件を確認してください。'

interface Context {
  apk?: ApkInspectionReport | null
  benchmarks: readonly BenchmarkRecord[]
  checklistOverrides?: Record<string, boolean>
}
interface Check {
  id: string
  label: string
  status: CheckStatus
  detail: string
  manual: boolean
}

const rankStatus: Record<PerformanceRank, CheckStatus> = {
  Excellent: 'pass', Good: 'pass', Medium: 'warn', Poor: 'warn', 'Very Poor': 'fail',
}

function measurement(record: Benchmark) {
  if ((record.source !== 'profiler-log' && record.source !== 'native') || record.inputs?.sample === true) return
  const m = record.afterMetrics
  const fps = m['平均 FPS'] ?? m.FPS ?? m.fps ?? m.averageFps
  const frameMs = m['フレーム間隔 P95 ms'] ?? m.p95Ms ?? m.frameTimeMs ?? m.frameMs ?? m['フレーム間隔 平均 ms']
  const timings = [frameMs, m['GPU 時間 P95 ms'], m['CPU 時間 P95 ms']]
  const ms = Math.max(0, ...timings.filter(Number.isFinite))
  if ((Number.isFinite(fps) && fps >= 0) || ms > 0) return { fps, ms }
}

export function evaluateStorePreflight(target: StoreTarget, { apk, benchmarks, checklistOverrides }: Context) {
  const checks: Check[] = []
  function auto(id: string, label: string, status: CheckStatus, detail: string) {
    checks.push({ id, label, status, detail, manual: false })
  }
  function manual(id: string, label: string) {
    checks.push({ id, label, status: checklistOverrides?.[id] === true ? 'pass' : 'pending', detail: '', manual: true })
  }
  if (target === 'meta-horizon') {
    const limit = 1024 ** 3
    function apkCheck(id: string, label: string, status: CheckStatus, detail: string) {
      auto(id, label, apk ? status : 'pending', apk ? detail : 'APK の解析が必要です')
    }
    apkCheck('manifest', 'AndroidManifest.xml', apk?.hasManifest ? 'pass' : 'fail', apk?.hasManifest ? '検出' : '見つかりません')
    apkCheck('arm64', 'ARM64 必須', apk?.hasArm64 ? 'pass' : 'fail', apk?.hasArm64 ? 'arm64-v8a' : 'arm64-v8a がありません')
    apkCheck('arm32', 'ARM32 の混入', apk?.hasArm32 ? 'warn' : 'pass', apk?.hasArm32 ? '32 ビット版を含みます' : '混入なし')
    apkCheck('openxr', 'OpenXR Loader', apk?.hasOpenXrLoader ? 'pass' : 'warn',
      apk?.hasOpenXrLoader ? '検出' : '未検出。リンク方式を確認してください')
    apkCheck('size', 'APK 容量（上限 1 GiB）', (apk?.fileSizeBytes ?? 0) > limit ? 'fail' : 'pass', formatBytes(apk?.fileSizeBytes ?? 0))
  }

  const recent = [...benchmarks].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
  const record = recent.find(measurement)
  const reading = record && measurement(record)
  const hz = record?.inputs?.hz
  const goal = Math.max(target === 'steamvr' ? 90 : 72, typeof hz === 'number' && Number.isFinite(hz) ? hz : 0)
  const budget = calculateFrameBudget(goal).frameMs
  const label = '目標 ' + goal + ' FPS / ' + budget.toFixed(2) + ' ms'
  if (record && reading) {
    const { fps, ms } = reading
    const values: string[] = []
    let status: CheckStatus = 'pass'
    if (Number.isFinite(fps) && fps >= 0) {
      values.push(fps.toFixed(2) + ' FPS')
      if (fps < goal) status = fps >= goal * 0.95 ? 'warn' : 'fail'
    }
    if (Number.isFinite(ms) && ms > 0) {
      values.push(ms.toFixed(3) + ' ms')
      if (ms > budget * 1.05) status = 'fail'
      else if (ms > budget && status === 'pass') status = 'warn'
    }
    auto('performance', label, status, record.title + ' / ' + record.headsetId + ' / ' + values.join(' / '))
  } else auto('performance', label, 'pending', '実測の FPS、フレーム間隔、GPU 時間または CPU 時間を保存してください')

  if (target === 'vrchat') {
    const model = recent.find(b => b.category === MODEL_AUDIT_CATEGORY && b.inputs?.sample !== true && b.source !== 'simulation')
    for (const [key, platform] of [['pcRank', 'PC'], ['questRank', 'Quest']] as const) {
      const rank = model?.inputs?.[key]
      const valid = typeof rank === 'string' && Object.hasOwn(rankStatus, rank)
      auto(key, 'GLB / VRM 推定ランク（' + platform + '）', valid ? rankStatus[rank as PerformanceRank] : 'pending',
        valid ? model?.title + ' / ' + rank : '3D Lab で対象モデルの監査を保存してください')
    }
    manual('sdk', 'VRChat SDK でビルドし、アバターの表示と同期を確認した')
  } else {
    manual('tracking', 'トラッキング喪失時の一時停止と復帰を確認した')
    if (target === 'steamvr') manual('bindings', 'SteamVR の起動設定とコントローラー割り当てを確認した')
    else manual('permissions', '要求する Android 権限を必要最小限に絞った')
  }
  manual('evidence', '表示中の計測記録が提出対象と一致している')
  manual('comfort', '実機で立体音響の定位と移動時の快適性を確認した')
  manual('privacy', 'データ収集の内容とプライバシーポリシーを照合した')

  const summary = { pass: 0, warn: 0, fail: 0, pending: 0 }
  for (const check of checks) summary[check.status]++
  const status: CheckStatus = summary.fail ? 'fail' : summary.pending ? 'pending' : summary.warn ? 'warn' : 'pass'
  return { target, checks, summary, status, canSubmit: status === 'pass', fileName: target === 'meta-horizon' ? apk?.fileName : undefined }
}

export function buildPreflightMarkdown(report: ReturnType<typeof evaluateStorePreflight>) {
  const { summary, status, checks, fileName, target } = report
  const lines = ['# ' + stores[target] + ' 提出前チェックシート', '', submissionLabels[status],
    '合格 ' + summary.pass + ' / 注意 ' + summary.warn + ' / 不合格 ' + summary.fail + ' / 未確認 ' + summary.pending,
    preflightNote]
  if (fileName) lines.push('APK ' + markdownText(fileName))
  for (const manual of [false, true]) {
    lines.push('', manual ? '## 手動確認' : '## 自動判定', '')
    for (const item of checks.filter(c => c.manual === manual)) {
      lines.push('- [' + (item.status === 'pass' ? 'x' : ' ') + '] ' + statusLabels[item.status] + ' ' + item.label +
        (item.detail ? ' / ' + markdownText(item.detail) : ''))
    }
  }
  return lines.join('\n') + '\n'
}
