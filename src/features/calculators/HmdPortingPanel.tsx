import { useState } from 'react'
import { ArrowLeftRight, Check, Copy, Download } from 'lucide-react'
import { StatusIndicator } from '@/components/instruments/StatusIndicator'
import { app, fail, toast } from '@/components/ui/common'
import { HEADSETS, type HeadsetId } from '@/core/headsets'
import {
  buildPortingPlan, compareHeadsets, comparisonMetrics, COMPARISON_PRESETS, difficultyLabels, formatPortingMarkdown,
} from '@/core/hmdPorting'
import { exportTextFile } from '@/lib/tauriBridge'

const tones = { low: 'ok', medium: 'warn', high: 'error' } as const
const devices = HEADSETS.filter(h => h.id !== 'custom' && h.width > 0 && h.height > 0)
const signed = (n: number) => (n > 0 ? '+' : '') + n.toFixed(2)
const initial = COMPARISON_PRESETS[0].ids

function direction(value: number | null, baseline: number, label: string) {
  if (value === null) return ''
  return value === baseline ? '同等' : label + (value > baseline ? '増' : '減')
}

const sourceBadge = <span className="w-fit rounded-chip bg-surface-0 px-2 text-[12px] text-muted-foreground">移植元</span>
const targetBadge = <span className="w-fit rounded-chip bg-accent px-2 text-[12px] text-on-accent">移植先</span>

export function HmdPortingPanel() {
  const [ids, setIds] = useState<readonly HeadsetId[]>(initial)
  const [source, setSource] = useState<HeadsetId>(initial[0])
  const [target, setTarget] = useState<HeadsetId>(initial[1])
  const [busy, setBusy] = useState<'copy' | 'save' | ''>('')
  const rows = compareHeadsets(ids)
  const plan = buildPortingPlan(source, target)
  const { deltas, difficulty, checklist } = plan
  const metrics = [
    ['画素数比', deltas.pixelRatio.toFixed(2) + '×', direction(deltas.pixelRatio, 1, '負荷')],
    ['平均 PPD 差', signed(deltas.ppdDelta), direction(deltas.ppdDelta, 0, '密度')],
    ['描画回数比', deltas.drawCallRatio === null ? '未設定' : deltas.drawCallRatio.toFixed(2) + '×', direction(deltas.drawCallRatio, 1, '予算')],
    ['メモリ予算差', deltas.memoryDeltaGb === null ? '未設定' : signed(deltas.memoryDeltaGb) + ' GB', direction(deltas.memoryDeltaGb, 0, '予算')],
  ]
  function toggle(id: HeadsetId) {
    const next = ids.includes(id) ? ids.filter(value => value !== id) : [...ids, id]
    setIds(next)
    if (!next.includes(source)) setSource(next.find(value => value !== target) ?? next[0])
    if (!next.includes(target)) setTarget(next.find(value => value !== source) ?? next[0])
  }
  async function exportPlan(action: 'copy' | 'save') {
    setBusy(action)
    try {
      const markdown = formatPortingMarkdown(plan, rows)
      if (action === 'copy') {
        await navigator.clipboard.writeText(markdown)
        toast('移植計画の Markdown をコピーしました')
      } else if (await exportTextFile('hmd-porting.md', markdown)) toast('移植計画の Markdown を保存しました')
    } catch (error) { fail(error) }
    finally { setBusy('') }
  }
  const options = rows.map(h => <option key={h.id} value={h.id}>{h.name}</option>)
  return <section className="panel scroll pad min-w-0" aria-label="HMD 比較・移植" tabIndex={0}>
    <div className="stack">
      <div className="spread flex-wrap">
        <h2>HMD 比較マトリクス</h2>
        <div className="actions flex-wrap">
          {COMPARISON_PRESETS.map(p => <button key={p.name} className="min-h-11 aria-pressed:border-accent aria-pressed:text-accent"
            aria-pressed={ids.length === p.ids.length && ids.every((id, i) => id === p.ids[i])}
            onClick={() => { setIds(p.ids); setSource(p.ids[0]); setTarget(p.ids[1]) }}>{p.name}</button>)}
        </div>
      </div>
      <details>
        <summary>比較する HMD を変更（{ids.length} / 6 台）</summary>
        <div className="flex flex-wrap gap-2 pt-2">
          {devices.map(({ id, name }) => {
            const active = ids.includes(id)
            return <button key={id} className="min-h-11" aria-pressed={active}
              disabled={active ? ids.length === 1 : ids.length >= 6} onClick={() => toggle(id)}>
              {active && <Check size={16} aria-hidden="true" />}{name}
            </button>
          })}
        </div>
      </details>
      <div className="max-h-96 overflow-x-auto rounded border" tabIndex={0} role="region" aria-label="HMD 仕様比較">
        <table>
          <thead><tr><th scope="col" className="left-0 z-20">項目</th>
            {rows.map(h => <th key={h.id} scope="col" className="z-10 min-w-44 text-right align-top">
              {h.name}
              {(h.id === source || h.id === target) && <div className="mt-1 flex justify-end gap-1">
                {h.id === source && sourceBadge}
                {h.id === target && targetBadge}
              </div>}
            </th>)}
          </tr></thead>
          <tbody>{comparisonMetrics.map(({ label, value, numeric }) => <tr key={label} className="hover:bg-surface-3">
            <th scope="row" className="sticky left-0 whitespace-nowrap bg-surface-1">{label}</th>
            {rows.map(h => <td key={h.id} className={numeric ? 'num text-right' : ''}>{value(h)}</td>)}
          </tr>)}</tbody>
        </table>
      </div>
      <p className="text-sm text-muted-foreground">90 Hz を優先した推定値です。予算と OpenXR 拡張は実機で確認してください。</p>
      <div className="spread flex-wrap">
        <h2>移植プランナー</h2>
        <div role="status"><StatusIndicator tone={tones[difficulty]}>推定難易度 {difficultyLabels[difficulty]}</StatusIndicator></div>
      </div>
      <div className="flex flex-wrap items-end gap-2">
        <label className="field min-w-0 flex-1 basis-48">{sourceBadge}
          <select className="min-h-11 w-full" value={source} onChange={e => setSource(e.target.value as HeadsetId)}>{options}</select>
        </label>
        <button className="min-h-11" disabled={source === target} onClick={() => { setSource(target); setTarget(source) }}>
          <ArrowLeftRight size={16} aria-hidden="true" />入れ替え
        </button>
        <label className="field min-w-0 flex-1 basis-48">{targetBadge}
          <select className="min-h-11 w-full" value={target} onChange={e => setTarget(e.target.value as HeadsetId)}>{options}</select>
        </label>
      </div>
      <dl className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        {metrics.map(([label, value, cue]) => <div key={label} className="rounded bg-surface-0 p-3">
          <dt className="text-sm text-muted-foreground">{label}</dt>
          <dd className="flex flex-wrap items-baseline gap-x-2">
            <span className="num text-lg">{value}</span>
            {cue && <span className="whitespace-nowrap text-[12px] text-muted-foreground">{cue}</span>}
          </dd>
        </div>)}
      </dl>
      {deltas.gainedExtensions.length > 0 && <p className="break-all">移植先で追加される拡張　{deltas.gainedExtensions.join('、')}</p>}
      <h3>移植チェックリスト（優先順）</h3>
      {!checklist.length && <p>同一機種のため移植作業はありません。</p>}
      <ol>
        {checklist.map(({ priority, title, detail, deepLink }) => <li key={title} className="spread flex-wrap border-t py-3">
          <div className="min-w-0 flex-1 basis-64">
            <strong><span className="num mr-2 text-accent">P{priority}</span>{title}</strong>
            <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">{detail}</p>
          </div>
          <button className="min-h-11" aria-label={title + 'のツールを開く'} onClick={() => app().openDeepLink(deepLink)}>ツールを開く</button>
        </li>)}
      </ol>
      <div className="spread flex-wrap border-t pt-4">
        <h3>Markdown 出力</h3>
        <div className="actions flex-wrap">
          <button className="min-h-11" disabled={!!busy} onClick={() => void exportPlan('copy')}><Copy size={16} aria-hidden="true" />{busy === 'copy' ? 'コピー中' : 'コピー'}</button>
          <button className="min-h-11" disabled={!!busy} onClick={() => void exportPlan('save')}><Download size={16} aria-hidden="true" />{busy === 'save' ? '保存中' : '保存'}</button>
        </div>
      </div>
    </div>
  </section>
}
