import { useRef, useState } from 'react'
import { Copy, Download, Plus } from 'lucide-react'
import { StatusIndicator } from '@/components/instruments/StatusIndicator'
import { copyCode, digits, fail, toast } from '@/components/ui/common'
import { unityEntry } from '@/core/unityDirectDeploy'
import { buildUnityPackage, unityPackageStem } from '@/core/unityPackage'
import {
  AREA_LIMITS, MIRROR_LABELS, MIRROR_MODES, WORLD_RENDER_COUNT_LIMITS, WORLD_RENDER_PRESETS,
  createWorldRenderArea, evaluateWorldRenderBudget, generateWorldRenderUnityBundle,
  normalizeWorldRenderInput, worldRenderAssumption, worldRenderStatus,
  type MirrorMode, type WorldRenderArea, type WorldRenderBudgetInput, type WorldRenderBudgetReport,
  type WorldRenderOptimizations,
} from '@/core/vrchatWorldRenderBudget'
import { exportTextFile, exportUnityPackage } from '@/lib/tauriBridge'
import { CodeHighlight } from '../studio/CodeHighlight'

const tones = { ok: 'ok', warn: 'warn', over: 'error' } as const
const actions = ['.unitypackage 保存', 'C# 保存', 'Markdown 保存', 'コピー'] as const
const areaNumberFields = {
  meshRenderers: 'MeshRenderer',
  uniqueMaterials: '固有マテリアル',
  skinnedMeshes: 'SkinnedMesh',
  transparentRenderers: '透過レンダラー',
  realtimeLights: 'リアルタイムライト',
  instancedGroups: 'Instancing 群',
} as const

const displayNumber = (value: number) => {
  const n = Number.isFinite(value) ? value : 0
  return Number.isInteger(n) ? String(n) : n.toFixed(1)
}

function WorldRenderExport({ input, report }: { input: WorldRenderBudgetInput; report: WorldRenderBudgetReport }) {
  const [preview, setPreview] = useState(0)
  const [busy, setBusy] = useState('')
  const files = generateWorldRenderUnityBundle(input, report)
  const file = files[preview]

  async function run(action: typeof actions[number]) {
    setBusy(action)
    try {
      if (action === 'コピー') return await copyCode(file.content)
      if (action === '.unitypackage 保存') {
        const stem = unityPackageStem(input.worldName, 'WorldRender')
        const rootFolder = 'Assets/VRForge/Render/' + stem
        const entries = files.map(({ filename, content }) => unityEntry({ relativePath: filename, content }))
        const pkg = buildUnityPackage(entries, { rootFolder })
        if (await exportUnityPackage(stem + '_WorldRender.unitypackage', pkg.bytes)) {
          toast('Unity パッケージを保存しました')
        }
      } else {
        const selected = files[action === 'C# 保存' ? 0 : 1]
        if (await exportTextFile(selected.filename, selected.content)) {
          toast(selected.filename + ' を保存しました')
        }
      }
    } catch (error) { fail(error) }
    finally { setBusy('') }
  }

  return <section className="stack border-t pt-4">
    <h3>Unity 用に書き出し</h3>
    <p className="text-sm text-muted-foreground">Unity の Edit モードでオブジェクトを選択するか、シーン全体を対象に
      VRForge/Render の監査メニューを実行します。MeshRenderer、StaticEditorFlags、OcclusionArea、ReflectionProbe、Mirror を確認します。</p>
    <label className="field">プレビュー・コピー対象
      <select value={preview} onChange={e => setPreview(e.target.selectedIndex)}>
        {files.map((f, i) => <option key={f.filename} value={i}>{f.filename}</option>)}
      </select>
    </label>
    <div className="actions">
      {actions.map((action, i) => <button key={action} type="button" className={i === 0 ? 'primary' : ''} disabled={!!busy}
        onClick={() => void run(action)}>
        {action === 'コピー' ? <Copy size={16} aria-hidden /> : <Download size={16} aria-hidden />}
        {busy === action ? action + '中' : action}
      </button>)}
    </div>
    <CodeHighlight code={file.content} language={file.language} label={file.filename} />
  </section>
}

function AreaFields({ item, normalized, update, remove }: {
  item: WorldRenderArea
  normalized: WorldRenderArea
  update: (patch: Partial<WorldRenderArea>) => void
  remove: () => void
}) {
  function numberField(key: keyof typeof areaNumberFields, label: string) {
    const [min, max] = AREA_LIMITS[key]
    return <label key={key} className="field min-w-0">{label}
      <input className="num" type="number" min={min} max={max} step={1}
        value={Number.isFinite(item[key]) ? item[key] : ''}
        onChange={e => update({ [key]: e.target.valueAsNumber })}
        onBlur={() => { if (item[key] !== normalized[key]) update({ [key]: normalized[key] }) }} />
    </label>
  }
  const staticPercent = Math.round((Number.isFinite(item.staticRatio) ? item.staticRatio : 0) * 100)

  return <fieldset className="min-w-0 rounded border bg-surface-0 p-3">
    <legend className="px-1 font-semibold [overflow-wrap:anywhere]">{item.name || item.id}</legend>
    <div className="stack">
      <div className="spread flex-wrap gap-2">
        <span className="text-sm text-muted-foreground">エリア {item.id}</span>
        <button type="button" onClick={remove} aria-label={(item.name || item.id) + ' を削除'}>削除</button>
      </div>
      <label className="field">エリア名
        <input value={item.name} placeholder="メインルーム" onChange={e => update({ name: e.target.value })} />
      </label>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,8rem),1fr))] gap-2">
        {(Object.keys(areaNumberFields) as (keyof typeof areaNumberFields)[]).map(key =>
          numberField(key, areaNumberFields[key]))}
      </div>
      <label className="field">
        <span className="spread">静的比率 <span className="num tabular-nums">{staticPercent}%</span></span>
        <input type="range" min={0} max={100} step={5} value={Math.max(0, Math.min(100, staticPercent))}
          aria-label="静的比率" aria-valuetext={staticPercent + '%'}
          onChange={e => update({ staticRatio: e.target.valueAsNumber / 100 })} />
      </label>
    </div>
  </fieldset>
}

export function WorldRenderBudgetPanel() {
  const [input, setInput] = useState<WorldRenderBudgetInput>(() => normalizeWorldRenderInput(WORLD_RENDER_PRESETS[0]))
  const [preset, setPreset] = useState(WORLD_RENDER_PRESETS[0].id)
  const nextAreaId = useRef(1)
  const addButton = useRef<HTMLButtonElement>(null)
  const normalized = normalizeWorldRenderInput(input)
  const report = evaluateWorldRenderBudget(normalized)

  function update(patch: Partial<WorldRenderBudgetInput>) {
    setPreset('')
    setInput(current => ({ ...current, ...patch }))
  }
  function updateOptimizations(patch: Partial<WorldRenderOptimizations>) {
    setPreset('')
    setInput(current => ({ ...current, optimizations: { ...current.optimizations, ...patch } }))
  }

  function range(key: 'postProcessPasses' | 'activePlayers' | 'occlusionVisibilityRatio' | 'meshCombineGroups' | 'textureAtlasMergeCount',
    label: string, step: number, display: (value: number) => string) {
    const [min, max] = WORLD_RENDER_COUNT_LIMITS[key]
    const value = key === 'occlusionVisibilityRatio'
      ? normalized.optimizations.occlusionVisibilityRatio
      : key === 'postProcessPasses' || key === 'activePlayers' ? normalized[key] : normalized.optimizations[key]
    return <label className="field">
      <span className="spread">{label}<span className="num tabular-nums">{display(value)}</span></span>
      <input type="range" min={min} max={max} step={step} value={value}
        aria-label={label} aria-valuetext={display(value)}
        onChange={e => {
          if (key === 'postProcessPasses' || key === 'activePlayers') update({ [key]: e.target.valueAsNumber })
          else updateOptimizations({ [key]: e.target.valueAsNumber })
        }} />
    </label>
  }

  const summary = [
    { title: 'SetPass 削減', item: report.reductions.setPass, unit: '回' },
    { title: 'Batches 削減', item: report.reductions.batches, unit: '回' },
    { title: 'GPU 削減', item: report.reductions.gpuMs, unit: 'ms' },
    { title: 'DrawCall 負荷削減', item: report.reductions.drawCallOverheadMs, unit: 'ms' },
  ]

  return <div className="split">
    <section className="panel scroll pad min-w-0">
      <div className="stack">
        <h2>ワールド描画設定</h2>
        <label className="field">プリセット
          <select value={preset} onChange={e => {
            const selected = WORLD_RENDER_PRESETS.find(p => p.id === e.target.value)
            if (selected) {
              setInput(normalizeWorldRenderInput(selected))
              setPreset(selected.id)
            }
          }}>
            <option value="" disabled>カスタム</option>
            {WORLD_RENDER_PRESETS.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        <label className="field">ワールド名
          <input value={input.worldName} placeholder="WorldRender" onChange={e => update({ worldName: e.target.value })} />
        </label>
        <div className="grid grid-cols-2 gap-2">
          <label className="field min-w-0">対象機種
            <select value={input.target} onChange={e => update({ target: e.target.value === 'pc' ? 'pc' : 'quest' })}>
              <option value="quest">Quest · 72 Hz</option>
              <option value="pc">PC · 90 Hz</option>
            </select>
          </label>
          <label className="field min-w-0">ミラー
            <select value={input.mirrorMode} onChange={e => update({ mirrorMode: e.target.value as MirrorMode })}>
              {MIRROR_MODES.map(mode => <option key={mode} value={mode}>{MIRROR_LABELS[mode]}</option>)}
            </select>
          </label>
        </div>
        {range('postProcessPasses', 'ポストプロセス パス数', 1, value => value + ' パス')}
        {range('activePlayers', '想定人数', 1, value => value + ' 人')}

        <h3 className="border-t pt-3">最適化レバー</h3>
        <label className="row"><input type="checkbox" checked={input.optimizations.staticBatching}
          onChange={e => updateOptimizations({ staticBatching: e.target.checked })} />Static Batching</label>
        <label className="row"><input type="checkbox" checked={input.optimizations.gpuInstancing}
          onChange={e => updateOptimizations({ gpuInstancing: e.target.checked })} />GPU Instancing</label>
        <label className="row"><input type="checkbox" checked={input.optimizations.occlusionCulling}
          onChange={e => updateOptimizations({ occlusionCulling: e.target.checked })} />Occlusion Culling</label>
        {range('occlusionVisibilityRatio', 'Occlusion 可視率', 0.05,
          value => Math.round(value * 100) + '%')}
        {range('meshCombineGroups', 'Mesh Combine グループ', 1, value => value + ' 群')}
        {range('textureAtlasMergeCount', 'アトラス統合数', 1, value => value + ' 件')}
        <label className="row"><input type="checkbox" checked={input.optimizations.disableMirrorShadow}
          onChange={e => updateOptimizations({ disableMirrorShadow: e.target.checked })} />ミラーの影を無効化</label>

        <div className="spread flex-wrap gap-2 border-t pt-3">
          <h3>エリア</h3>
          <button ref={addButton} type="button" onClick={() => {
            const next = nextAreaId.current++
            update({ areas: [...input.areas, createWorldRenderArea('area-' + next, 'エリア ' + next)] })
          }}><Plus size={16} aria-hidden />エリアを追加</button>
        </div>
        {!input.areas.length && <p className="text-sm text-muted-foreground">エリアはありません。「エリアを追加」で試算を始められます。</p>}
        {input.areas.map((item, i) => <AreaFields key={item.id} item={item} normalized={normalized.areas[i]}
          update={patch => update({ areas: input.areas.map(a => a.id === item.id ? { ...a, ...patch } : a) })}
          remove={() => {
            update({ areas: input.areas.filter(a => a.id !== item.id) })
            addButton.current?.focus()
          }} />)}
      </div>
    </section>

    <section className="panel scroll pad min-w-0" aria-label="描画・Occlusion 予算の評価" tabIndex={0}>
      <div className="stack">
        <div className="stack" role="status">
          <div className="spread flex-wrap gap-2">
            <h2>{normalized.target === 'quest' ? 'Quest' : 'PC'} · {report.budget.hz} Hz</h2>
            <StatusIndicator tone={tones[report.status]}>{worldRenderStatus[report.status]}</StatusIndicator>
          </div>
          <p className="text-sm text-muted-foreground">
            ミラー {MIRROR_LABELS[normalized.mirrorMode]}（{report.after.estimatedTrianglesPassMultiplier}x） /
            エリア {report.totals.areaCount} 個 / 想定 {normalized.activePlayers} 人
          </p>
        </div>

        <dl className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,11rem),1fr))] gap-2">
          {report.metrics.map(m => {
            const over = m.status === 'over'
            const barColor = over ? 'bg-destructive' : m.utilization >= 85 ? 'bg-warning' : 'bg-success'
            return <div key={m.key} className="rounded border bg-surface-0 p-3">
              <dt className="spread gap-2 text-sm text-muted-foreground">
                <span>{m.label}</span>
                <span className="shrink-0 tabular-nums">{Math.round(m.utilization)}%</span>
              </dt>
              <dd className="num tabular-nums">
                <span className="value">{displayNumber(m.value)}</span> / {m.limit} {m.unit}
                {over && <span className="ml-2 text-sm text-destructive">+{displayNumber(m.value - m.limit)} 超過</span>}
                <div className="mt-2 h-1.5 w-full rounded bg-surface-2 overflow-hidden" aria-hidden="true">
                  <div className={'h-full rounded ' + barColor}
                    style={{ width: Math.min(m.utilization, 100) + '%' }} />
                </div>
              </dd>
            </div>
          })}
        </dl>

        <h3>Before → After 削減</h3>
        <dl className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,11rem),1fr))] gap-2">
          {summary.map(({ title, item, unit }) => <div key={title} className="rounded border bg-surface-0 p-3">
            <dt className="text-sm text-muted-foreground">{title}</dt>
            <dd className="num tabular-nums">
              <span>{displayNumber(item.before)} → {displayNumber(item.after)}</span>{' '}
              <span className="text-muted-foreground">{unit}</span>
              <div className={`mt-1 text-sm ${item.amount > 0 ? 'text-success' : 'text-muted-foreground'}`}>
                -{displayNumber(item.amount)} {unit}（-{displayNumber(item.percent)}%）
              </div>
            </dd>
          </div>)}
        </dl>

        <h3>改善提案</h3>
        {report.recommendations.length === 1
          ? <p className="rounded border bg-surface-0 p-3">{digits(report.recommendations[0])}</p>
          : <ol className="list-decimal space-y-1 pl-5">{report.recommendations.map(tip =>
            <li key={tip}>{digits(tip)}</li>)}</ol>}

        <h3>エリア別の内訳</h3>
        <div className="overflow-x-auto" role="region" aria-label="エリア別の内訳" tabIndex={0}>
          <table aria-label="エリア別の描画内訳">
            <thead><tr>
              <th scope="col">エリア</th>
              <th scope="col" className="text-right">Mesh</th>
              <th scope="col" className="text-right">固有 Material</th>
              <th scope="col" className="text-right">Before Batches</th>
              <th scope="col" className="text-right">After Batches</th>
            </tr></thead>
            <tbody>
              {report.areaBreakdown.map(item => <tr key={item.id}>
                <th scope="row" className="[overflow-wrap:anywhere]">{item.name || item.id}</th>
                <td className="num text-right tabular-nums">{item.meshRenderers}</td>
                <td className="num text-right tabular-nums">{item.uniqueMaterials}</td>
                <td className="num text-right tabular-nums">{displayNumber(item.beforeBatches)}</td>
                <td className="num text-right tabular-nums">{displayNumber(item.afterBatches)}</td>
              </tr>)}
              {!report.areaBreakdown.length && <tr><td colSpan={5}>エリアはありません。</td></tr>}
            </tbody>
          </table>
        </div>
        <p className="text-sm text-muted-foreground">{worldRenderAssumption}</p>

        <WorldRenderExport input={normalized} report={report} />
      </div>
    </section>
  </div>
}
