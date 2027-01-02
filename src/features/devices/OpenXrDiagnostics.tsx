import { useId, useState } from 'react'
import { StatusIndicator, type StatusTone } from '@/components/instruments/StatusIndicator'
import { fail, toast } from '@/components/ui/common'
import { InlineError } from '@/components/ui/InlineError'
import {
  buildOpenXrHealthJson, buildOpenXrHealthMarkdown, DEFAULT_OPENXR_CHECKLIST, evaluateOpenXrHealth,
  OPENXR_CHECK_STATUS_LABELS, OPENXR_CHECKLIST_ITEMS, OPENXR_CONNECTION_LABELS, OPENXR_HEALTH_LABELS,
  OPENXR_RUNTIME_LABELS, type DeviceConnectionType, type OpenXrHealthChecklist, type OpenXrHealthInput,
  type OpenXrHealthReport, type TargetOpenXrRuntime,
} from '@/core/openXrHealthCheck'
import { exportTextFile, getPlatformCapabilities, inspectOpenXrDiagnostics } from '@/lib/tauriBridge'
import { useResource } from './useResource'

const healthTones: Record<OpenXrHealthReport['overallStatus'], StatusTone> = {
  ready: 'ok', attention: 'warn', blocked: 'error',
}

function OpenXrHealthPanel({ diagnostics, isDesktop, loading }: Pick<OpenXrHealthInput, 'diagnostics' | 'isDesktop'> & {
  loading: boolean
}) {
  const id = useId()
  const [targetRuntime, setTargetRuntime] = useState<TargetOpenXrRuntime>('auto')
  const [connectionType, setConnectionType] = useState<DeviceConnectionType>('usb-link')
  const [checklist, setChecklist] = useState<OpenXrHealthChecklist>(DEFAULT_OPENXR_CHECKLIST)
  const [exporting, setExporting] = useState(false)
  const input: OpenXrHealthInput = { diagnostics, isDesktop, targetRuntime, connectionType, checklist }
  const report = evaluateOpenXrHealth(input)
  const checkedCount = OPENXR_CHECKLIST_ITEMS.filter(({ id }) => checklist[id]).length
  const automaticChecks = report.checks.filter(check => !OPENXR_CHECKLIST_ITEMS.some(({ id }) => id === check.id))

  async function shareReport(format: 'copy' | 'md' | 'json') {
    setExporting(true)
    try {
      const content = format === 'json' ? buildOpenXrHealthJson(input, report) : buildOpenXrHealthMarkdown(input, report)
      if (format === 'copy') {
        await navigator.clipboard.writeText(content)
        toast('Markdown をコピーしました')
      } else if (await exportTextFile(`openxr-health-report.${format}`, content)) {
        toast('接続ヘルスチェックのレポートを保存しました')
      }
    } catch (error) {
      fail(format === 'copy' ? 'Markdown をコピーできませんでした。「.md を書き出し」をお試しください。' : error)
    } finally {
      setExporting(false)
    }
  }

  return (
    <section className="panel pad stack" aria-labelledby={id + '-title'}>
      <div className="spread flex-wrap">
        <h2 id={id + '-title'}>接続ヘルスチェック・切り分けレポート</h2>
        <div className="row flex-wrap" role="status">
          <StatusIndicator tone={loading ? 'off' : healthTones[report.overallStatus]}>
            {loading ? '診断中' : OPENXR_HEALTH_LABELS[report.overallStatus]}
          </StatusIndicator>
          <span>手動スコア <span className="num tabular-nums">{report.score} / 100</span></span>
        </div>
      </div>
      <div className="grid gap-3 lg:grid-cols-2">
        <div className="column gap-1.5">
          <label htmlFor={id + '-runtime'}>対象ランタイム</label>
          <select id={id + '-runtime'} className="min-h-11 min-w-0 w-full" value={targetRuntime}
            onChange={event => setTargetRuntime(event.currentTarget.value as TargetOpenXrRuntime)}>
            {Object.entries(OPENXR_RUNTIME_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </div>
        <div className="column gap-1.5">
          <label htmlFor={id + '-connection'}>接続方式</label>
          <select id={id + '-connection'} className="min-h-11 min-w-0 w-full" value={connectionType}
            onChange={event => setConnectionType(event.currentTarget.value as DeviceConnectionType)}>
            {Object.entries(OPENXR_CONNECTION_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </div>
      </div>
      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-2">
        <fieldset className="min-w-0">
          <legend className="font-semibold">手動チェックリスト ({checkedCount} / {OPENXR_CHECKLIST_ITEMS.length})</legend>
          {OPENXR_CHECKLIST_ITEMS.map(({ id: item, label }) => (
            <label key={item} className="flex min-h-11 cursor-pointer items-center gap-2.5">
              <input type="checkbox" className="h-4 w-4 shrink-0 cursor-pointer rounded-[4px] border border-border-strong bg-surface-0 accent-accent" checked={checklist[item]} onChange={event => {
                const { checked } = event.currentTarget
                setChecklist(current => ({ ...current, [item]: checked }))
              }} />
              {label}
            </label>
          ))}
        </fieldset>
        <div className="column gap-2">
          <h3>自動診断の所見</h3>
          {!isDesktop && <p className="text-muted-foreground">Web プレビューでは自動取得できないため、下記を手動で確認してください。</p>}
          {loading ? <p className="text-muted-foreground">ランタイムと API Layer を確認中です。</p> :
            <ul className="space-y-2">
              {automaticChecks.map(check => (
                <li key={check.id} className="border-t pt-2">
                  <div className="spread flex-wrap">
                    <strong>{check.label}</strong>
                    <span className="text-muted-foreground">{OPENXR_CHECK_STATUS_LABELS[check.status]}</span>
                  </div>
                  {isDesktop && <p className="text-muted-foreground">{check.detail}</p>}
                </li>
              ))}
            </ul>}
        </div>
      </div>
      {!loading && <div className="stack">
        <h3>切り分け手順</h3>
        <ol className="list-decimal pl-5 space-y-1">
          {report.troubleshootingSteps.map(step => <li key={step}>{step}</li>)}
        </ol>
      </div>}
      <div className="row flex-wrap">
        <button type="button" className="min-h-11" disabled={loading || exporting} onClick={() => void shareReport('copy')}>Markdown コピー</button>
        <button type="button" className="min-h-11" disabled={loading || exporting} onClick={() => void shareReport('md')}>.md を書き出し</button>
        <button type="button" className="min-h-11" disabled={loading || exporting} onClick={() => void shareReport('json')}>.json を書き出し</button>
        {exporting && <span role="status" className="text-muted-foreground">レポートを処理中</span>}
      </div>
    </section>
  )
}

export function OpenXrDiagnostics() {
  const desktop = getPlatformCapabilities().openXrRuntime
  const { data, loading, error, refresh } = useResource(inspectOpenXrDiagnostics)
  const active = data?.active
  const unavailable = !desktop && <span className="measure-tag text-muted-foreground">デスクトップ版専用 / 未取得</span>
  return (
    <div className="stack [overflow-wrap:anywhere]">
      <section className="panel column gap-2 p-3" aria-label="OpenXR 診断">
        <div className="spread flex-wrap">
          <h2>アクティブランタイム</h2>
          <button disabled={!desktop || loading} title={desktop ? undefined : '診断はデスクトップ版専用です'}
            className={!desktop ? 'border-dashed text-muted-foreground' : undefined} onClick={refresh}>再診断</button>
        </div>
        {error ? <InlineError message={error} retry={refresh} /> :
          <div role="status">
            <StatusIndicator tone={active?.name ? 'ok' : desktop && !loading ? 'warn' : 'off'}>
              {!desktop ? 'デスクトップ版で診断できます' : loading ? '診断中' : active?.name ?? '未検出'}
            </StatusIndicator>
            {active?.source && <p className="num mt-2">{active.source} / {active.manifestPath}</p>}
          </div>}
        {!!data?.advice.length && <ul className="list-disc pl-5 space-y-1">{data.advice.map(note => <li key={note}>{note}</li>)}</ul>}
      </section>
      <OpenXrHealthPanel diagnostics={desktop ? data ?? null : null} isDesktop={desktop} loading={desktop && loading} />
      <section className="panel pad stack">
        <div className="spread flex-wrap"><h2>ランタイム候補</h2>{unavailable}</div>
        {data?.candidates.map(item => <div key={item.manifestPath}>
          <strong>{item.name}</strong>
          <p className="num text-muted-foreground">{item.manifestPath}</p>
        </div>)}
        {desktop && data && !data.candidates.length && <p>ランタイムの定義が見つかりません。</p>}
        {!desktop && <p>SteamVR、Meta Quest Link、VDXR、Monado などの設定ファイルを確認します。</p>}
      </section>
      <section className="panel pad stack">
        <div className="spread flex-wrap"><h2>OpenXR API Layer</h2>{unavailable}</div>
        <p className="text-muted-foreground">登録されたマニフェストを表示します。アプリで実際に読み込まれるレイヤーは設定によって異なります。</p>
        {data?.layers.map(layer => <div key={layer.manifestPath} className="border-t pt-3">
          <div className="spread flex-wrap">
            <strong>{layer.name}</strong>
            <span>{layer.kind}{layer.disabled && '（無効）'}</span>
          </div>
          <p className="num text-muted-foreground">{layer.manifestPath}</p>
        </div>)}
        {desktop && data && !data.layers.length && <p>API Layer は見つかりません。</p>}
      </section>
    </div>
  )
}
