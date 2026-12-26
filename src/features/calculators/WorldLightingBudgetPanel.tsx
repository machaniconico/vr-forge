import { useState } from 'react'
import { Copy, Download } from 'lucide-react'
import { StatusIndicator } from '@/components/instruments/StatusIndicator'
import { copyCode, digits, fail, toast } from '@/components/ui/common'
import { unityEntry } from '@/core/unityDirectDeploy'
import { buildUnityPackage, unityPackageStem } from '@/core/unityPackage'
import {
  ATLAS_SIZES, COMPRESSION, COUNT_LIMITS, LIGHTING_PRESETS, PROBE_SIZES,
  drawAssumption, evaluateLightingBudget, generateLightingUnityBundle, lightingRows, lightingStatus,
  normalizeLightingInput, type LightingBudgetInput, type LightingReport,
} from '@/core/vrchatLightingBudget'
import { exportTextFile, exportUnityPackage } from '@/lib/tauriBridge'
import { CodeHighlight } from '../studio/CodeHighlight'

const tones = { ok: 'ok', warn: 'warn', critical: 'error' } as const
const actions = ['.unitypackage 保存', 'C# 保存', 'Markdown 保存', 'コピー'] as const

function LightingRow({ label, value, remaining }: { label: string; value: string; remaining?: boolean }) {
  const [amount, unit] = value.split(/ (?=\S+$)/)
  return <tr className={remaining ? 'border-t bg-surface-0 font-semibold [&>th]:font-semibold [&>th]:text-foreground' : undefined}>
    <th scope="row">{label}</th>
    <td className="num text-right tabular-nums">
      <span className="inline-grid grid-cols-[auto_3ch] gap-1 whitespace-nowrap">
        <span>{amount}</span>{' '}<span className="text-left text-muted-foreground">{unit}</span>
      </span>
    </td>
  </tr>
}

function LightingExport({ input, report }: { input: LightingBudgetInput; report: LightingReport }) {
  const [preview, setPreview] = useState(0)
  const [busy, setBusy] = useState('')
  const files = generateLightingUnityBundle(input, report)
  const file = files[preview]
  async function run(action: typeof actions[number]) {
    setBusy(action)
    try {
      if (action === 'コピー') return await copyCode(file.content)
      if (action === '.unitypackage 保存') {
        const stem = unityPackageStem(input.worldName, 'WorldLighting')
        const entries = files.map(({ filename, content }) => unityEntry({ relativePath: filename, content }))
        const pkg = buildUnityPackage(entries, { rootFolder: 'Assets/VRForge/Lighting/' + stem })
        if (await exportUnityPackage(stem + '_Lighting.unitypackage', pkg.bytes)) toast('Unity パッケージを保存しました')
      } else {
        const selected = files[action === 'C# 保存' ? 0 : 1]
        if (await exportTextFile(selected.filename, selected.content)) toast(selected.filename + ' を保存しました')
      }
    } catch (error) { fail(error) }
    finally { setBusy('') }
  }
  return <section className="stack border-t pt-4">
    <h3>Unity 用に書き出し</h3>
    <label className="field">プレビュー・コピー対象
      <select value={preview} onChange={e => setPreview(e.target.selectedIndex)}>
        {files.map((f, i) => <option key={i} value={i}>{f.filename}</option>)}
      </select>
    </label>
    <div className="actions">
      {actions.map((action, i) => <button key={action} className={i === 0 ? 'primary' : ''} disabled={!!busy}
        onClick={() => void run(action)}>
        {action === 'コピー' ? <Copy size={16} aria-hidden /> : <Download size={16} aria-hidden />}
        {busy === action ? action + '中' : action}
      </button>)}
    </div>
    <CodeHighlight code={file.content} language={file.language} label={file.filename} />
  </section>
}

export function WorldLightingBudgetPanel() {
  const [input, setInput] = useState(() => normalizeLightingInput(LIGHTING_PRESETS[0]))
  const report = evaluateLightingBudget(input)
  const { budget } = report
  const preset = LIGHTING_PRESETS.find(p =>
    (Object.keys(input) as (keyof LightingBudgetInput)[]).every(key => key === 'worldName' || input[key] === p[key]))
  function update(patch: Partial<LightingBudgetInput>) {
    setInput(current => normalizeLightingInput({ ...current, ...patch }))
  }
  function range(key: keyof typeof COUNT_LIMITS, label: string, disabled = false) {
    const [min, max] = COUNT_LIMITS[key]
    return <label className="field">
      <span className="spread">{label}<span className="num">{input[key]}</span></span>
      <input className="w-full h-8" type="range" min={min} max={max} disabled={disabled}
        value={input[key]} aria-label={label} onChange={e => update({ [key]: e.target.valueAsNumber })} />
    </label>
  }
  function select<K extends 'targetPlatform' | 'lightmapResolution' | 'directionalMode' | 'compression' | 'shadowResolution' | 'reflectionProbeSize'>(
    key: K, label: string, values: readonly LightingBudgetInput[K][], labels?: string[],
  ) {
    return <label className="field">{label}
      <select value={input[key]} onChange={e => update({ [key]: values[e.target.selectedIndex] })}>
        {values.map((value, i) => <option key={value} value={value}>{labels?.[i] ?? value + ' px'}</option>)}
      </select>
    </label>
  }
  const rows = lightingRows(report)
  const remaining = rows.pop()
  const metrics = [
    { title: 'ライトマップ VRAM', value: report.lightmapVramMiB.toFixed(2), unit: '/ ' + budget.lightmapMiB + ' MiB',
      utilization: report.lightmapVramMiB / budget.lightmapMiB },
    { title: '合計ライティング VRAM', value: report.totalVramMiB.toFixed(2), unit: 'MiB' },
    { title: '推定 GPU 負荷', value: report.estimatedGpuMs.toFixed(2), unit: '/ ' + report.frameBudgetMs.toFixed(2) + ' ms',
      utilization: report.estimatedGpuMs / report.frameBudgetMs },
    { title: 'リアルタイム影ライト数', value: input.realtimeShadowLights, unit: '/ ' + budget.shadowLights + ' 灯',
      utilization: input.realtimeShadowLights / budget.shadowLights },
  ]
  return <div className="split">
    <section className="panel scroll pad">
      <div className="stack">
        <h2>ワールド照明設定</h2>
        <label className="field">プリセット
          <select value={preset?.id ?? ''} onChange={e => {
            const next = LIGHTING_PRESETS.find(p => p.id === e.target.value)
            if (next) update({ ...next, worldName: input.worldName })
          }}>
            <option value="" disabled>カスタム</option>
            {LIGHTING_PRESETS.map(p => <option value={p.id} key={p.id}>{p.name}</option>)}
          </select>
        </label>
        <label className="field">ワールド名
          <input value={input.worldName} placeholder="WorldLighting" onChange={e => update({ worldName: e.target.value })} />
        </label>
        {select('targetPlatform', '対象機種', ['quest', 'pc'], ['Quest · 72 Hz', 'PC · 90 Hz'])}
        <h3 className="border-t pt-3">ライトマップ</h3>
        {select('lightmapResolution', '解像度', ATLAS_SIZES)}
        {range('lightmapCount', 'アトラス枚数')}
        {select('directionalMode', '指向性', ['non-directional', 'directional'], ['非指向性', '指向性（カラー＋方向）'])}
        {select('compression', '圧縮強度', COMPRESSION, ['なし', '低', '標準', '高'])}
        <h3 className="border-t pt-3">光源と反射</h3>
        {range('bakedLights', 'ベイク済みライト')}
        {range('realtimeLights', 'リアルタイムライト')}
        {range('realtimeShadowLights', 'うち影付きライト')}
        {select('shadowResolution', '影の解像度', ATLAS_SIZES)}
        {range('reflectionProbes', '反射プローブ数')}
        {select('reflectionProbeSize', 'プローブの解像度', PROBE_SIZES)}
        <h3 className="border-t pt-3">演出</h3>
        <label className="row"><input type="checkbox" checked={input.audioLinkEnabled}
          onChange={e => update({ audioLinkEnabled: e.target.checked })} />AudioLink</label>
        {range('audioLinkReceivers', '受信数', !input.audioLinkEnabled)}
        <label className="row"><input type="checkbox" checked={input.postProcessingBloom}
          onChange={e => update({ postProcessingBloom: e.target.checked })} />Bloom</label>
      </div>
    </section>
    <section className="panel scroll pad min-w-0" aria-label="ライティング予算の評価" tabIndex={0}>
      <div className="stack">
        <div role="status" className="spread flex-wrap">
          <h2>{input.targetPlatform === 'quest' ? 'Quest' : 'PC'} · {budget.hz} Hz</h2>
          <StatusIndicator tone={tones[report.status]}>{lightingStatus[report.status]}</StatusIndicator>
        </div>
        <dl className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,13rem),1fr))] gap-2">
          {metrics.map(({ title, value, unit, utilization }) => <div key={title} className="rounded border bg-surface-0 p-3">
            <dt className="text-sm text-muted-foreground">{title}</dt>
            <dd className="num">
              <span className="value">{value}</span> {unit}
              {utilization !== undefined && <div className="mt-2 h-1.5 w-full rounded bg-surface-2 overflow-hidden" aria-hidden="true">
                <div className={utilization > 1 ? 'h-full rounded bg-destructive' : 'h-full rounded bg-accent'}
                  style={{ width: Math.min(utilization, 1) * 100 + '%' }} />
              </div>}
            </dd>
          </div>)}
        </dl>
        <h3>優先順に確認</h3>
        {report.recommendations.length === 1 ? <p className="rounded border bg-surface-0 p-3">
          {digits(report.recommendations[0])}
        </p> : <ol className="list-decimal pl-5 space-y-1">
          {report.recommendations.map(tip => <li key={tip}>{digits(tip)}</li>)}
        </ol>}
        <table aria-label="メモリと描画負荷の内訳">
          <tbody>{rows.map(([label, value]) => <LightingRow key={label} label={label} value={value} />)}</tbody>
          {remaining && <tfoot><LightingRow label={remaining[0]} value={remaining[1]} remaining /></tfoot>}
        </table>
        <p className="text-sm text-muted-foreground">GPU 負荷は照明分のみの概算です。{drawAssumption}
          配信容量はライトマップの {report.downloadRatio * 100}% と仮定しています。</p>
        <LightingExport input={input} report={report} />
      </div>
    </section>
  </div>
}
