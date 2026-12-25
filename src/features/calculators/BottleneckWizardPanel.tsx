import { useState } from 'react'
import { Copy, Download } from 'lucide-react'
import { StatusIndicator } from '@/components/instruments/StatusIndicator'
import { app, copyCode, digits, fail, toast } from '@/components/ui/common'
import {
  BOTTLENECK_PRESETS, diagnoseBottleneck, formatBottleneckMarkdown, frameBudgetStatus, measurementLimits, msaaLevels,
  normalizeBottleneckInput, platforms, statusLabels, thermalStates, type BottleneckInput,
} from '@/core/bottleneckAdvisor'
import { REFRESH_RATES } from '@/core/optics'
import { exportTextFile } from '@/lib/tauriBridge'

const tones = { healthy: 'ok', warning: 'warn', critical: 'error' } as const
const frameBudgetStyles = {
  healthy: { fill: 'fill-success', label: '予算内' },
  warning: { fill: 'fill-warning', label: '注意 (80% 以上)' },
  critical: { fill: 'fill-destructive', label: '予算超過' },
}

type Measurement = keyof typeof measurementLimits

function FrameChart({ input, budget }: { input: ReturnType<typeof normalizeBottleneckInput>; budget: number }) {
  if (input.cpuFrameMs === null || input.gpuFrameMs === null) return null
  const scale = 200 / Math.max(budget * 1.2, input.cpuFrameMs, input.gpuFrameMs)
  const rows = [
    ['CPU', input.cpuFrameMs, frameBudgetStatus(input.cpuFrameMs, budget)],
    ['GPU', input.gpuFrameMs, frameBudgetStatus(input.gpuFrameMs, budget)],
    ['予算', budget, null],
  ] as const
  return <figure className="chart-section">
    <figcaption className="spread flex-wrap">フレーム時間と予算<span className="num">{input.targetHz} Hz</span></figcaption>
    <div className="rounded bg-surface-0 p-2">
      <svg className="w-full" viewBox="0 0 340 90" role="img"
        aria-label={rows.map(([label, ms]) => label + ' ' + ms.toFixed(2) + ' ms').join('、')}>
        {rows.map(([label, ms, state], index) => <g key={label} transform={`translate(0 ${index * 30})`}>
          <text y="20" fontSize="13" className="font-sans fill-muted-foreground">{label}</text>
          <rect x="42" y="8" width="200" height="14" rx="2" className="fill-surface-3" />
          <rect x="42" y="8" width={ms * scale} height="14" rx="2"
            className={state ? frameBudgetStyles[state].fill : 'fill-muted-foreground'} />
          <text x="338" y="20" textAnchor="end" fontSize="13" className="num fill-muted-foreground">{ms.toFixed(2)} ms</text>
        </g>)}
        <path d={`M${42 + budget * scale} 0V90`} strokeDasharray="4 3" strokeWidth="2" className="stroke-border-strong" />
      </svg>
      <div className="flex flex-wrap gap-x-4 text-[12px]">
        {rows.map(([label, , state]) => state && <StatusIndicator key={label} tone={tones[state]}>
          {label} {frameBudgetStyles[state].label}
        </StatusIndicator>)}
      </div>
    </div>
  </figure>
}

function ReportExport({ markdown }: { markdown: string }) {
  const [busy, setBusy] = useState<'copy' | 'save' | ''>('')
  async function exportReport(action: 'copy' | 'save') {
    setBusy(action)
    try {
      if (action === 'copy') await copyCode(markdown)
      else if (await exportTextFile('vr-bottleneck.md', markdown)) toast('診断レポートを保存しました')
    } catch (error) { fail(error) }
    finally { setBusy('') }
  }
  return <section className="stack border-t pt-4">
    <div className="spread flex-wrap">
      <h3>Markdown レポート</h3>
      <div className="actions">
        <button disabled={!!busy} onClick={() => void exportReport('copy')}><Copy size={16} aria-hidden="true" />{busy === 'copy' ? 'コピー中' : 'コピー'}</button>
        <button disabled={!!busy} onClick={() => void exportReport('save')}><Download size={16} aria-hidden="true" />{busy === 'save' ? '保存中' : '保存'}</button>
      </div>
    </div>
    <pre className="code-highlight max-h-64" tabIndex={0} aria-label="vr-bottleneck.md"><code>{markdown}</code></pre>
  </section>
}

export function BottleneckWizardPanel() {
  const [base, setBase] = useState<BottleneckInput>(BOTTLENECK_PRESETS[0])
  const [drafts, setDrafts] = useState<Partial<Record<Measurement, string>>>({})
  const raw = { ...base }
  for (const key of Object.keys(drafts) as Measurement[]) {
    const draft = drafts[key]
    raw[key] = draft?.trim() ? Number(draft) : NaN
  }
  const input = normalizeBottleneckInput(raw)
  const report = diagnoseBottleneck(input)
  const preset = BOTTLENECK_PRESETS.find(p => (Object.keys(input) as (keyof BottleneckInput)[]).every(k => p[k] === input[k]))
  function update(patch: Partial<BottleneckInput>) {
    setBase(current => ({ ...current, ...patch }))
  }
  function selectPreset(id: string) {
    setBase(BOTTLENECK_PRESETS.find(p => p.id === id) ?? BOTTLENECK_PRESETS[0])
    setDrafts({})
  }
  function field(key: Measurement, label: string) {
    const [min, max] = measurementLimits[key]
    const invalid = input[key] === null || input[key] !== raw[key]
    return <label className="field">{label}
      <input type="number" className="num" min={min} max={max} step={key === 'drawCalls' ? 1 : 'any'}
        value={drafts[key] ?? String(base[key])} aria-invalid={invalid}
        onChange={e => setDrafts({ ...drafts, [key]: e.target.value })} />
      {invalid && <span role="alert">{min}〜{max} の{key === 'drawCalls' ? '整数' : '数値'}を入力してください。</span>}
    </label>
  }
  return <div className="split">
    <section className="panel scroll pad">
      <div className="stack">
        <h2>ボトルネック診断</h2>
        <label className="field">プリセット
          <select value={preset?.id ?? ''} onChange={e => selectPreset(e.target.value)}>
            <option value="" disabled>カスタム</option>
            {BOTTLENECK_PRESETS.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        <label className="field">プラットフォーム
          <select value={input.platform} onChange={e => update({ platform: e.target.value as BottleneckInput['platform'] })}>
            {Object.entries(platforms).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
        </label>
        <label className="field">目標リフレッシュレート
          <select className="num" value={input.targetHz} onChange={e => update({ targetHz: REFRESH_RATES[e.target.selectedIndex] })}>
            {REFRESH_RATES.map(hz => <option key={hz} value={hz}>{hz} Hz</option>)}
          </select>
        </label>
        <h3>描画</h3>
        {field('cpuFrameMs', 'CPU 時間 (ms)')}
        {field('gpuFrameMs', 'GPU 時間 (ms)')}
        {field('drawCalls', 'ドローコール数')}
        <label className="field">MSAA
          <select className="num" value={input.msaa} onChange={e => update({ msaa: msaaLevels[e.target.selectedIndex] })}>
            {msaaLevels.map(n => <option key={n} value={n}>{n}×</option>)}
          </select>
        </label>
        <label className="row"><input type="checkbox" checked={input.foveationActive}
          onChange={e => update({ foveationActive: e.target.checked })} />フォービエーション有効</label>
        <label className="row"><input type="checkbox" checked={input.multiPass}
          onChange={e => update({ multiPass: e.target.checked })} />マルチパス描画</label>
        <h3>メモリ・熱</h3>
        {field('vramUsedMiB', 'VRAM 使用量 (MiB)')}
        {field('vramBudgetMiB', 'VRAM 予算 (MiB)')}
        {field('memoryBandwidthPct', 'メモリ帯域使用率 (%)')}
        <label className="field">温度状態
          <select value={input.thermalState} onChange={e => update({ thermalState: e.target.value as BottleneckInput['thermalState'] })}>
            {Object.entries(thermalStates).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
        </label>
        <h3>遅延・再投影</h3>
        {field('motionToPhotonMs', 'Motion-to-Photon (ms)')}
        {field('reprojectionPct', '再投影率 (%)')}
        {input.platform === 'pcvr-wireless' && field('networkRttMs', 'ネットワーク RTT (ms)')}
      </div>
    </section>
    <section className="panel scroll pad min-w-0" aria-label="診断結果" tabIndex={0}>
      <div className="stack">
        <div role="status" aria-atomic="true">
          <div className="spread flex-wrap"><h2>総合判定</h2><StatusIndicator tone={tones[report.status]}>{statusLabels[report.status]}</StatusIndicator></div>
          <div className="flex flex-wrap items-baseline gap-x-3">
            {report.headroomMs === null ? '予算の残りは算出できません' : <>
              {report.headroomMs < 0 ? '予算超過' : '予算の残り'}
              <span className="num"><span className="value">{Math.abs(report.headroomMs).toFixed(2)}</span> ms</span>
            </>}
          </div>
          {report.warnings.map(warning => <p key={warning}>{warning}</p>)}
          <p>主因候補　{report.primaryBound ? report.causes[0].title : 'なし'}</p>
        </div>
        <FrameChart input={input} budget={report.budgetMs} />
        <p className="text-sm text-muted-foreground">CPU と GPU の長い方を予算と比較します。スコアは推定値で、60 点以上は注意、85 点以上は要改善です。</p>
        <h3>原因候補 上位{report.causes.length}件</h3>
        {report.causes.map((cause, i) => <article key={cause.category} className="stack !gap-1 rounded bg-surface-0 p-2">
          <div className="spread flex-wrap">
            <h4>{i + 1}. {cause.title}</h4>
            <StatusIndicator tone={tones[cause.severity]}>{statusLabels[cause.severity]} <span className="num">{cause.score}/100</span></StatusIndicator>
          </div>
          <p>{digits(cause.evidence)}</p>
          <p className="text-sm text-muted-foreground">{cause.impact}</p>
        </article>)}
        <section className="stack border-t pt-4">
          <h3>優先対策と削減の目安</h3>
          <ol className="stack">
            {report.actions.map(({ title, estimatedSavings, deepLink }, i) => <li key={title} className="spread flex-wrap">
              <div><strong>{i + 1}. {title}</strong><p className="text-sm text-muted-foreground">{digits(estimatedSavings)}</p></div>
              {deepLink && <button aria-label={`ツールを開く（${title}）`} onClick={() => app().openDeepLink(deepLink)}>ツールを開く</button>}
            </li>)}
          </ol>
        </section>
        <ReportExport markdown={formatBottleneckMarkdown(input, report)} />
      </div>
    </section>
  </div>
}
