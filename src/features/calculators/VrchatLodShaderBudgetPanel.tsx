import { useState } from 'react'
import { AlertTriangle, Copy, Download } from 'lucide-react'
import { StatusIndicator } from '@/components/instruments/StatusIndicator'
import { copyCode, digits, fail, toast } from '@/components/ui/common'
import { unityEntry } from '@/core/unityDirectDeploy'
import { buildUnityPackage, unityPackageStem } from '@/core/unityPackage'
import {
  VRCHAT_FALLBACK_TAGS, VRCHAT_LOD_SHADER_KIND_LABELS, VRCHAT_LOD_SHADER_PLATFORM_LABELS,
  VRCHAT_LOD_SHADER_PRESETS, VRCHAT_LOD_SHADER_STATUS_LABELS, VRCHAT_SHADER_FAMILIES, VRCHAT_SHADER_LABELS,
  evaluateVrchatLodShaderBudget, generateVrchatLodShaderBundle, normalizeVrchatLodShaderInput,
  type VrchatLodDistanceField, type VrchatLodShaderBudgetInput, type VrchatLodShaderBudgetReport,
} from '@/core/vrchatLodShaderBudget'
import { exportTextFile, exportUnityPackage } from '@/lib/tauriBridge'
import { CodeHighlight } from '../studio/CodeHighlight'

const tones = { ok: 'ok', warn: 'warn', over: 'error' } as const
const actions = ['Editor C# 保存', 'Markdown 保存', 'JSON 保存'] as const
const optimizations = {
  enableLodGroup: 'LODGroup（LOD1 / LOD2 / Cull）を適用',
  enforceQuestMobileShader: 'Quest を VRChat/Mobile 系シェーダーへ置換',
  mergeMaterialSlots: 'マテリアルスロットを統合（半数と仮定）',
  tightenCullDistance: 'Cull 距離を短縮（65% と仮定）',
} as const
const comparisonMetrics = [
  { key: 'effectiveTriangles', label: '実効三角形数', unit: '三角形', format: (value: number) => value.toLocaleString('en-US') },
  { key: 'setPassCalls', label: 'SetPass', unit: '回', format: (value: number) => String(value) },
  { key: 'estimatedGpuMs', label: '推定 GPU', unit: 'ms', format: (value: number) => value.toFixed(3) },
] as const

type Comparison = VrchatLodShaderBudgetReport['comparisons'][number]

function ComparisonCard({ comparison }: { comparison: Comparison }) {
  const { platform, before, after, reductions } = comparison
  const name = VRCHAT_LOD_SHADER_PLATFORM_LABELS[platform]
  return <section className="stack rounded border border-border bg-surface-0 p-3" aria-label={name + ' LOD・Shader 予算'}>
    <div className="spread flex-wrap gap-2">
      <h3>{name} Before → After</h3>
      <div className="row flex-wrap">
        <StatusIndicator tone={tones[before.status]}>Before {VRCHAT_LOD_SHADER_STATUS_LABELS[before.status]}</StatusIndicator>
        <StatusIndicator tone={tones[after.status]}>After {VRCHAT_LOD_SHADER_STATUS_LABELS[after.status]}</StatusIndicator>
      </div>
    </div>
    <p className="text-sm text-muted-foreground tabular-nums">
      観察距離 {before.distanceM} m / {before.lodLevel} → {after.lodLevel}
    </p>
    <div className="overflow-x-auto" role="region" aria-label={name + ' Before / After 比較'} tabIndex={0}>
      <table aria-label={name + ' の LOD・Shader Before After 比較'}>
        <thead><tr>
          <th scope="col">指標</th><th scope="col" className="text-right">Before</th>
          <th scope="col" className="text-right">After</th><th scope="col" className="text-right">削減率</th>
        </tr></thead>
        <tbody>{comparisonMetrics.map(metric => {
          const item = reductions[metric.key]
          return <tr key={metric.key}>
            <th scope="row">{metric.label}</th>
            <td className="num text-right tabular-nums">{metric.format(item.before)} <small>{metric.unit}</small></td>
            <td className="num text-right tabular-nums">{metric.format(item.after)} <small>{metric.unit}</small></td>
            <td className={`num text-right tabular-nums ${item.amount > 0 ? 'text-success' : 'text-muted-foreground'}`}>
              {item.percent > 0 ? '-' : item.percent < 0 ? '+' : ''}{Math.abs(item.percent)}%
            </td>
          </tr>
        })}</tbody>
      </table>
    </div>
  </section>
}

function DistanceLoad({ comparison }: { comparison: Comparison }) {
  const name = VRCHAT_LOD_SHADER_PLATFORM_LABELS[comparison.platform]
  const scale = Math.max(1, ...comparison.before.distanceProfile.flatMap((row, index) => [
    row.effectiveTriangles, comparison.after.distanceProfile[index].effectiveTriangles,
  ]))
  return <figure className="stack rounded border bg-surface-0 p-3">
    <figcaption className="spread flex-wrap gap-2">
      <span>{name} の距離別 LOD 負荷</span>
      <span className="num text-sm text-muted-foreground tabular-nums">共通スケール 0–{scale.toLocaleString('en-US')} 三角形</span>
    </figcaption>
    <div className="row flex-wrap text-sm text-muted-foreground" aria-hidden="true">
      <span className="row"><span className="size-2 rounded bg-border-strong" />上段 Before</span>
      <span className="row"><span className="size-2 rounded bg-accent" />下段 After</span>
    </div>
    <div className="overflow-x-auto" role="region" aria-label={name + ' 距離別 LOD 負荷'} tabIndex={0}>
      <table aria-label={name + ' の距離別描画負荷'}>
        <thead><tr>
          <th scope="col">距離</th><th scope="col">Before / After</th>
          <th scope="col" className="text-right">After 三角形</th><th scope="col" className="text-right">SetPass</th>
          <th scope="col" className="text-right">GPU</th>
        </tr></thead>
        <tbody>{comparison.after.distanceProfile.map((after, index) => {
          const before = comparison.before.distanceProfile[index]
          return <tr key={after.distanceM}>
            <th scope="row" className="num tabular-nums">{after.distanceM} m</th>
            <td className="min-w-48">
              <div className="mb-1 flex justify-between gap-2 text-xs tabular-nums">
                <span>{before.lodLevel} → {after.lodLevel}</span>
                <span className="num">{before.effectiveTriangles.toLocaleString('en-US')} → {after.effectiveTriangles.toLocaleString('en-US')}</span>
              </div>
              <div className="grid gap-1" aria-hidden="true">
                <div className="h-1.5 w-full overflow-hidden rounded bg-surface-2">
                  <div className="h-full bg-border-strong" style={{ width: before.effectiveTriangles / scale * 100 + '%' }} />
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded bg-surface-2">
                  <div className="h-full bg-accent" style={{ width: after.effectiveTriangles / scale * 100 + '%' }} />
                </div>
              </div>
            </td>
            <td className="num text-right tabular-nums">{after.effectiveTriangles.toLocaleString('en-US')}</td>
            <td className="num text-right tabular-nums">{after.setPassCalls}</td>
            <td className="num text-right tabular-nums">{after.estimatedGpuMs.toFixed(3)} ms</td>
          </tr>
        })}</tbody>
      </table>
    </div>
  </figure>
}

export function VrchatLodShaderExport({ report }: { report: VrchatLodShaderBudgetReport }) {
  const [preview, setPreview] = useState(0)
  const [busy, setBusy] = useState('')
  const files = generateVrchatLodShaderBundle(report.input, report)
  const file = files[preview] ?? files[0]

  async function run(action: string) {
    setBusy(action)
    try {
      if (action === 'コピー') {
        await copyCode(file.content)
      } else if (action === '.unitypackage 保存') {
        const stem = unityPackageStem(report.input.assetName, 'LodShaderBudget')
        const entries = files.map(({ filename, content }) => unityEntry({ relativePath: filename, content }))
        const pkg = buildUnityPackage(entries, { rootFolder: 'Assets/VRForge/LodShader/' + stem })
        if (await exportUnityPackage(stem + '_LodShader.unitypackage', pkg.bytes)) toast('Unity パッケージを保存しました')
      } else {
        const selected = files[actions.findIndex(label => label === action)]
        const filename = selected.filename.slice(selected.filename.lastIndexOf('/') + 1)
        if (await exportTextFile(filename, selected.content)) toast(filename + ' を保存しました')
      }
    } catch (error) { fail(error) }
    finally { setBusy('') }
  }

  return <section className="stack border-t pt-4">
    <h3>Unity 用に書き出し</h3>
    <p className="text-sm text-muted-foreground">Editor スクリプトは選択中のオブジェクト、未選択時はシーン全体の LODGroup・マテリアル・VRCFallback を監査します。</p>
    <label className="field min-w-0">プレビュー・コピー対象
      <select value={file.filename} onChange={event => setPreview(event.target.selectedIndex)}>
        {files.map(item => <option key={item.filename}>{item.filename}</option>)}
      </select>
    </label>
    <div className="actions">
      {['.unitypackage 保存', ...actions, 'コピー'].map((action, index) =>
        <button key={action} type="button" className={index === 0 ? 'primary' : ''} disabled={!!busy} onClick={() => void run(action)}>
          {action === 'コピー' ? <Copy size={16} aria-hidden /> : <Download size={16} aria-hidden />}
          {busy === action ? action + '中' : action}
        </button>)}
    </div>
    <CodeHighlight code={file.content} language={file.language} label={file.filename} />
  </section>
}

function ChoiceField<T extends string>({ label, value, options, onChange }: {
  label: string
  value: T
  options: readonly (readonly [T, string])[]
  onChange: (value: T) => void
}) {
  return <label className="field min-w-0">{label}
    <select value={value} onChange={event => onChange(options[event.target.selectedIndex][0])}>
      {options.map(([key, name]) => <option value={key} key={key}>{name}</option>)}
    </select>
  </label>
}

export function VrchatLodShaderBudgetPanel({ initialPresetId, initialInput }: {
  initialPresetId?: string
  initialInput?: VrchatLodShaderBudgetInput
}) {
  const seedPreset = VRCHAT_LOD_SHADER_PRESETS.find(item => item.id === (initialInput ? initialInput.id : initialPresetId))
    ?? (!initialInput ? VRCHAT_LOD_SHADER_PRESETS[0] : undefined)
  const [input, setInput] = useState(() => normalizeVrchatLodShaderInput(initialInput ?? seedPreset))
  const [preset, setPreset] = useState(seedPreset?.id ?? '')
  const [distanceEdit, setDistanceEdit] = useState<{ key: VrchatLodDistanceField; value: number } | null>(null)
  const report = distanceEdit && Number.isFinite(distanceEdit.value)
    ? evaluateVrchatLodShaderBudget({ ...input, id: undefined, label: undefined, [distanceEdit.key]: distanceEdit.value }, distanceEdit.key)
    : evaluateVrchatLodShaderBudget(input)
  const normalized = report.input
  const selectedComparison = report.comparisons.find(item => item.platform === normalized.platform) ?? report.comparisons[0]

  function update(patch: Partial<VrchatLodShaderBudgetInput>) {
    setPreset('')
    setInput(current => ({ ...current, id: undefined, label: undefined, ...patch }))
  }
  function updateOptimize(patch: Partial<VrchatLodShaderBudgetInput['optimize']>) {
    setPreset('')
    setInput(current => ({ ...current, id: undefined, label: undefined, optimize: { ...current.optimize, ...patch } }))
  }
  function numberField(label: string, key: 'baseTriangles' | 'instanceCount' | 'materialSlots' | 'transparentMaterials'
    | 'lod1Ratio' | 'lod2Ratio' | VrchatLodDistanceField | 'viewDistanceM',
    min: number, max: number, step = 1) {
    const isLodDistance = key === 'lod1DistanceM' || key === 'lod2DistanceM' || key === 'cullDistanceM'
    const edit = distanceEdit?.key === key ? distanceEdit : null
    const raw = edit?.value ?? (isLodDistance ? normalized[key] : input[key])
    return <label className="field min-w-0" key={key}>{label}
      <input type="number" className="num tabular-nums" min={min} max={max} step={step}
        value={Number.isFinite(raw) ? raw : ''}
        onChange={event => {
          const value = event.target.valueAsNumber
          if (isLodDistance) {
            setPreset('')
            setDistanceEdit({ key, value })
          } else update({ [key]: value })
        }}
        onBlur={() => {
          if (edit) {
            if (Number.isFinite(edit.value)) {
              const { lod1DistanceM, lod2DistanceM, cullDistanceM } = normalized
              update({ lod1DistanceM, lod2DistanceM, cullDistanceM })
            }
            setDistanceEdit(null)
          } else if (!isLodDistance) {
            setInput({ ...normalized, assetName: input.assetName })
          }
        }} />
    </label>
  }

  return <div className="split">
    <section className="panel scroll pad min-w-0" aria-label="Shader Fallback・LOD 予算の入力">
      <div className="stack">
        <h2>VRChat LOD・Shader 設計</h2>
        <label className="field">プリセット
          <select value={preset} onChange={event => {
            const selected = VRCHAT_LOD_SHADER_PRESETS.find(item => item.id === event.target.value)
            if (selected) {
              setInput(normalizeVrchatLodShaderInput(selected))
              setPreset(selected.id)
              setDistanceEdit(null)
            }
          }}>
            <option value="" disabled>カスタム</option>
            {VRCHAT_LOD_SHADER_PRESETS.map(item => <option value={item.id} key={item.id}>{item.label}</option>)}
          </select>
        </label>
        <label className="field">アセット名
          <input value={input.assetName} placeholder="VRChatAsset" onChange={event => update({ assetName: event.target.value })} />
        </label>
        <div className="grid grid-cols-2 items-end gap-2">
          <ChoiceField label="対象種別" value={normalized.kind} options={[
            ['avatar', VRCHAT_LOD_SHADER_KIND_LABELS.avatar], ['world', VRCHAT_LOD_SHADER_KIND_LABELS.world],
          ]} onChange={kind => update({ kind })} />
          <ChoiceField label="主対象" value={normalized.platform} options={[
            ['pc', 'PC'], ['quest', 'Quest'],
          ]} onChange={platform => update({ platform })} />
          <ChoiceField label="シェーダー種別" value={normalized.shaderFamily}
            options={VRCHAT_SHADER_FAMILIES.map(family => [family, VRCHAT_SHADER_LABELS[family]])}
            onChange={shaderFamily => update({ shaderFamily })} />
          <ChoiceField label="VRCFallback" value={normalized.fallbackTag}
            options={VRCHAT_FALLBACK_TAGS.map(tag => [tag, tag === 'none' ? 'none（未設定）' : tag])}
            onChange={fallbackTag => update({ fallbackTag })} />
        </div>

        <h3 className="border-t pt-3">描画構成</h3>
        <div className="grid grid-cols-2 items-end gap-2">
          {numberField('LOD0 基本三角形数', 'baseTriangles', 0, 100000000)}
          {numberField('同時描画数', 'instanceCount', 0, 10000)}
          {numberField('マテリアル数', 'materialSlots', 0, 4096)}
          {numberField('透過マテリアル / 個体', 'transparentMaterials', 0, 4096)}
        </div>

        <h3 className="border-t pt-3">LOD 比率・距離</h3>
        <div className="grid grid-cols-2 items-end gap-2">
          {numberField('LOD1 三角形比率', 'lod1Ratio', 0.1, 1, 0.05)}
          {numberField('LOD2 三角形比率', 'lod2Ratio', 0.05, 1, 0.05)}
          {numberField('LOD1 開始距離 (m)', 'lod1DistanceM', 0.1, 999, 0.5)}
          {numberField('LOD2 開始距離 (m)', 'lod2DistanceM', 0.6, 999.5, 0.5)}
          {numberField('Cull 距離 (m)', 'cullDistanceM', 1.1, 1000, 0.5)}
          {numberField('観察距離 (m)', 'viewDistanceM', 0, 1000, 0.5)}
        </div>

        <h3 className="border-t pt-3">最適化レバー（After）</h3>
        {(Object.keys(optimizations) as (keyof typeof optimizations)[]).map(key =>
          <label key={key} className="row"><input type="checkbox" checked={input.optimize[key]}
            onChange={event => updateOptimize({ [key]: event.target.checked })} />{optimizations[key]}</label>)}
      </div>
    </section>

    <section className="panel scroll pad min-w-0" aria-label="Shader Fallback・LOD 予算の評価" tabIndex={0}>
      <div className="stack">
        <div className="spread flex-wrap gap-2" role="status">
          <h2>Shader Fallback・LOD 予算</h2>
          <div role="group" className="flex flex-wrap gap-2 text-xs" aria-label="After の予算判定">
            {report.comparisons.map(({ platform, after }) => <span key={platform} className="rounded border bg-surface-0 px-2 py-1">
              <StatusIndicator tone={tones[after.status]}>
                {VRCHAT_LOD_SHADER_PLATFORM_LABELS[platform]}: {VRCHAT_LOD_SHADER_STATUS_LABELS[after.status]}
              </StatusIndicator>
            </span>)}
          </div>
        </div>

        <h3>PC / Quest Before → After 比較</h3>
        {report.comparisons.map(comparison => <ComparisonCard key={comparison.platform} comparison={comparison} />)}

        <h3>距離別 LOD 負荷</h3>
        <DistanceLoad comparison={selectedComparison} />

        <section className="stack rounded border bg-surface-0 p-3" aria-label="Quest シェーダー互換性診断">
          <h3>Quest 互換性診断</h3>
          {(['before', 'after'] as const).map(stage => {
            const result = report[stage].quest
            const compatibility = result.questCompatibility
            return <div key={stage} className="stack">
              <StatusIndicator tone={compatibility.compatible ? 'ok' : 'error'}>
                {stage === 'before' ? 'Before' : 'After'} {compatibility.compatible ? '互換' : '非互換'}
              </StatusIndicator>
              <p className="text-sm">{digits(compatibility.message)}</p>
              <p className="num text-sm text-muted-foreground">実効シェーダー: {VRCHAT_SHADER_LABELS[compatibility.shaderFamily]}</p>
            </div>
          })}
        </section>

        <h3>警告</h3>
        {report.warnings.length
          ? <ul role="list" className="stack list-none">{report.warnings.map(warning => <li key={warning} className="text-warning">
            <span className="flex items-start gap-2">
              <AlertTriangle size={16} className="mt-1 shrink-0" aria-hidden="true" />
              <span>{digits(warning)}</span>
            </span>
          </li>)}</ul>
          : <p className="text-sm text-muted-foreground">現在の設定に警告はありません。</p>}
        <h3>改善アクション</h3>
        <ol className="list-decimal space-y-1 pl-5">{report.recommendations.map(action => <li key={action}>{digits(action)}</li>)}</ol>
        <p className="text-sm text-muted-foreground">{report.assumption}</p>
        <VrchatLodShaderExport report={report} />
      </div>
    </section>
  </div>
}
