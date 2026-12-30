import { useState } from 'react'
import { AlertTriangle, Copy, Download } from 'lucide-react'
import { StatusIndicator } from '@/components/instruments/StatusIndicator'
import { copyCode, digits, fail, toast } from '@/components/ui/common'
import { unityEntry } from '@/core/unityDirectDeploy'
import { buildUnityPackage, unityPackageStem } from '@/core/unityPackage'
import {
  VRCHAT_ANIMATOR_LIMITS, VRCHAT_ANIMATOR_PRESETS, VRCHAT_ANIMATOR_STATUS_LABELS, VRCHAT_WRITE_DEFAULTS_LABELS,
  evaluateVrchatAnimatorAudit, generateVrchatAnimatorBundle, normalizeVrchatAnimatorInput,
  type VrchatAnimatorAuditInput, type VrchatAnimatorAuditReport, type VrchatWriteDefaultsMode,
} from '@/core/vrchatAnimatorAudit'
import { exportTextFile, exportUnityPackage } from '@/lib/tauriBridge'
import { CodeHighlight } from '../studio/CodeHighlight'

const tones = { ok: 'ok', warn: 'warn', over: 'error' } as const
const actions = ['Editor C# 保存', 'Markdown 保存', 'JSON 保存'] as const
const optimizations = {
  unifyWriteDefaults: 'Write Defaults を OFF に統一（混在を解消）',
  convertTogglesToDirectBlendTree: 'AnyState トグルを Direct BlendTree へ変換',
  compressIntToBool: '真偽値として使う同期 int を bool へ圧縮',
  trimUnusedMaParameters: '未使用 MA Parameters の同期ビットを削除',
} as const
const comparisonMetrics = [
  { key: 'effectiveLayers', label: '実効レイヤー数', unit: '層', format: (value: number) => String(value) },
  { key: 'totalSyncedBits', label: '同期パラメータ', unit: 'bit', format: (value: number) => String(value) },
  { key: 'anyStateTransitions', label: 'AnyState 遷移', unit: '件', format: (value: number) => String(value) },
  { key: 'estimatedEvalCostMs', label: 'PC 推定評価コスト', unit: 'ms', format: (value: number) => value.toFixed(3) },
  { key: 'questEstimatedEvalCostMs', label: 'Quest 推定評価コスト', unit: 'ms', format: (value: number) => value.toFixed(3) },
] as const

type NumberKey = Exclude<{
  [Key in keyof VrchatAnimatorAuditInput]: VrchatAnimatorAuditInput[Key] extends number ? Key : never
}[keyof VrchatAnimatorAuditInput], undefined>

function SyncedBitMeter({ report }: { report: VrchatAnimatorAuditReport }) {
  const { totalSyncedBits, syncedBitUsagePercent, metricStatuses } = report.after
  const status = metricStatuses.totalSyncedBits
  return <section className="stack rounded border bg-surface-0 p-3" aria-label="同期パラメータ 256 bit 使用率">
    <div className="spread flex-wrap gap-2">
      <h3>同期パラメータ 256 bit 使用率</h3>
      <span className="row">
        <StatusIndicator tone={tones[status]}>{VRCHAT_ANIMATOR_STATUS_LABELS[status]}</StatusIndicator>
        {status !== 'ok' && <AlertTriangle size={16} className="text-warning" aria-hidden="true" />}
      </span>
    </div>
    <div role="meter" aria-label="After 同期パラメータ 256 bit 使用率" aria-valuemin={0}
      aria-valuemax={VRCHAT_ANIMATOR_LIMITS.syncedBitsLimit}
      aria-valuenow={Math.min(VRCHAT_ANIMATOR_LIMITS.syncedBitsLimit, totalSyncedBits)}
      aria-valuetext={`${totalSyncedBits} / 256 bit、${syncedBitUsagePercent}%`}>
      <div className="h-2 w-full overflow-hidden rounded bg-surface-2" aria-hidden="true">
        <div className={`h-full ${status === 'ok' ? 'bg-success' : status === 'warn' ? 'bg-warning' : 'bg-destructive'}`}
          style={{ width: Math.min(100, syncedBitUsagePercent) + '%' }} />
      </div>
    </div>
    <p className="num text-sm tabular-nums">After {totalSyncedBits} / 256 bit（{syncedBitUsagePercent}%）</p>
    <p className="text-sm text-muted-foreground">192 bit 以上で警告、256 bit 超過で上限超過です。</p>
  </section>
}

function Comparison({ report }: { report: VrchatAnimatorAuditReport }) {
  const { before, after, reductions } = report
  return <section className="stack rounded border bg-surface-0 p-3" aria-label="Animator Before After 比較">
    <div className="spread flex-wrap gap-2">
      <h3>Before → After 指標比較</h3>
      <div className="row flex-wrap">
        <StatusIndicator tone={tones[before.status]}>Before {VRCHAT_ANIMATOR_STATUS_LABELS[before.status]}</StatusIndicator>
        <StatusIndicator tone={tones[after.status]}>After {VRCHAT_ANIMATOR_STATUS_LABELS[after.status]}</StatusIndicator>
      </div>
    </div>
    <div className="overflow-x-auto" role="region" aria-label="Animator Before After 比較表" tabIndex={0}>
      <table aria-label="Animator・MA の Before After 比較">
        <thead><tr>
          <th scope="col">指標</th><th scope="col" className="text-right">Before</th>
          <th scope="col" className="text-right">After</th><th scope="col" className="text-right">削減率</th>
        </tr></thead>
        <tbody>
          {comparisonMetrics.map(metric => {
            const item = reductions[metric.key]
            const warned = before.metricStatuses[metric.key] !== 'ok' || after.metricStatuses[metric.key] !== 'ok'
            return <tr key={metric.key}>
              <th scope="row"><span className="row">{metric.label}{warned &&
                <AlertTriangle size={16} className="text-warning" aria-hidden="true" />}</span></th>
              <td className="num text-right tabular-nums">{metric.format(item.before)} <small>{metric.unit}</small></td>
              <td className="num text-right tabular-nums">{metric.format(item.after)} <small>{metric.unit}</small></td>
              <td className={`num text-right tabular-nums ${item.amount > 0 ? 'text-success' : 'text-muted-foreground'}`}>
                {item.percent > 0 ? '-' : item.percent < 0 ? '+' : ''}{Math.abs(item.percent)}%
              </td>
            </tr>
          })}
          <tr>
            <th scope="row"><span className="row">Write Defaults{(before.wdMixed || after.wdMixed) &&
              <AlertTriangle size={16} className="text-warning" aria-hidden="true" />}</span></th>
            <td className="text-right">{before.wdMixed ? 'ON / OFF 混在' : '統一'}</td>
            <td className="text-right">{after.wdMixed ? 'ON / OFF 混在' : '統一'}</td>
            <td className="text-right text-muted-foreground">-</td>
          </tr>
        </tbody>
      </table>
    </div>
    <p className="text-sm text-muted-foreground">実効ステート数: <span className="num tabular-nums">{before.effectiveStates} → {after.effectiveStates}</span></p>
  </section>
}

export function VrchatAnimatorAuditExport({ report }: { report: VrchatAnimatorAuditReport }) {
  const [preview, setPreview] = useState(0)
  const [busy, setBusy] = useState('')
  const files = generateVrchatAnimatorBundle(report.input, report)
  const file = files[preview] ?? files[0]

  async function run(action: string) {
    setBusy(action)
    try {
      if (action === 'コピー') {
        await copyCode(file.content)
      } else if (action === '.unitypackage 保存') {
        const stem = unityPackageStem(report.input.avatarName, 'AnimatorAudit')
        const entries = files.map(({ filename, content }) => unityEntry({ relativePath: filename, content }))
        const pkg = buildUnityPackage(entries, { rootFolder: 'Assets/VRForge/AnimatorAudit/' + stem })
        if (await exportUnityPackage(stem + '_AnimatorAudit.unitypackage', pkg.bytes)) toast('Unity パッケージを保存しました')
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
    <p className="text-sm text-muted-foreground">Editor スクリプトは Project ウィンドウで選択した FX / Gesture / Action AnimatorController の WD・レイヤー・ステート・AnyState・パラメータを監査します。</p>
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

export function VrchatAnimatorAuditPanel({ initialPresetId, initialInput }: {
  initialPresetId?: string
  initialInput?: VrchatAnimatorAuditInput
}) {
  const seedPreset = VRCHAT_ANIMATOR_PRESETS.find(item => item.id === (initialInput ? initialInput.id : initialPresetId))
    ?? (!initialInput ? VRCHAT_ANIMATOR_PRESETS[0] : undefined)
  const [input, setInput] = useState(() => normalizeVrchatAnimatorInput(initialInput ?? seedPreset))
  const [preset, setPreset] = useState(seedPreset?.id ?? '')
  const report = evaluateVrchatAnimatorAudit(input)
  const normalized = report.input

  function update(patch: Partial<VrchatAnimatorAuditInput>) {
    setPreset('')
    setInput(current => ({ ...current, id: undefined, label: undefined, ...patch }))
  }
  function updateOptimize(patch: Partial<VrchatAnimatorAuditInput['optimize']>) {
    setPreset('')
    setInput(current => ({ ...current, id: undefined, label: undefined, optimize: { ...current.optimize, ...patch } }))
  }
  function numberField(label: string, key: NumberKey, max: number) {
    return <label className="field min-w-0" key={key}>{label}
      <input type="number" className="num tabular-nums" min={0} max={max} step={1}
        value={Number.isFinite(input[key]) ? input[key] : ''}
        onChange={event => update({ [key]: event.target.valueAsNumber })}
        onBlur={() => setInput(normalized)} />
    </label>
  }

  return <div className="split">
    <section className="panel scroll pad min-w-0" aria-label="Animator・MA 監査の入力">
      <div className="stack">
        <h2>VRChat Animator・MA 監査</h2>
        <label className="field">プリセット
          <select value={preset} onChange={event => {
            const selected = VRCHAT_ANIMATOR_PRESETS.find(item => item.id === event.target.value)
            if (selected) {
              setInput(normalizeVrchatAnimatorInput(selected))
              setPreset(selected.id)
            }
          }}>
            <option value="" disabled>カスタム</option>
            {VRCHAT_ANIMATOR_PRESETS.map(item => <option value={item.id} key={item.id}>{item.label}</option>)}
          </select>
        </label>
        <label className="field">アバター名
          <input value={input.avatarName} placeholder="VRChatAvatar" onChange={event => update({ avatarName: event.target.value })} />
        </label>
        <label className="field">Write Defaults 構成
          <select value={normalized.writeDefaultsMode}
            onChange={event => update({ writeDefaultsMode: event.target.value as VrchatWriteDefaultsMode })}>
            {(Object.keys(VRCHAT_WRITE_DEFAULTS_LABELS) as VrchatWriteDefaultsMode[]).map(mode =>
              <option value={mode} key={mode}>{VRCHAT_WRITE_DEFAULTS_LABELS[mode]}</option>)}
          </select>
        </label>

        <h3 className="border-t pt-3">FX / Gesture / Action 構成</h3>
        <div className="grid grid-cols-2 gap-2">
          {numberField('基本レイヤー数', 'baseLayers', 256)}
          {numberField('総ステート数', 'totalStates', 100000)}
          {numberField('AnyState 遷移数', 'anyStateTransitions', 100000)}
          {numberField('BlendTree 数', 'blendTreeCount', 100000)}
        </div>

        <h3 className="border-t pt-3">Modular Avatar 構成</h3>
        <div className="grid grid-cols-2 gap-2">
          {numberField('MA Merge Animator 統合数', 'maMergedControllers', 1024)}
          {numberField('追加レイヤー / 統合', 'maExtraLayersPerController', 256)}
          {numberField('MA 追加同期ビット', 'maExtraSyncedBits', 1000000)}
        </div>

        <h3 className="border-t pt-3">同期パラメータ</h3>
        <div className="grid grid-cols-2 gap-2">
          {numberField('bool 数（1 bit）', 'syncedBoolCount', 4096)}
          {numberField('int 数（8 bit）', 'syncedIntCount', 4096)}
          {numberField('float 数（8 bit）', 'syncedFloatCount', 4096)}
        </div>

        <h3 className="border-t pt-3">最適化レバー（After）</h3>
        {(Object.keys(optimizations) as (keyof typeof optimizations)[]).map(key =>
          <label key={key} className="row"><input type="checkbox" checked={input.optimize[key]}
            onChange={event => updateOptimize({ [key]: event.target.checked })} />{optimizations[key]}</label>)}
      </div>
    </section>

    <section className="panel scroll pad min-w-0" aria-label="Animator・MA 監査の評価" tabIndex={0}>
      <div className="stack">
        <div className="spread flex-wrap gap-2" role="status">
          <h2>Animator・MA 構造診断</h2>
          <span className="row">
            <StatusIndicator tone={tones[report.status]}>After {VRCHAT_ANIMATOR_STATUS_LABELS[report.status]}</StatusIndicator>
            {report.status !== 'ok' && <AlertTriangle size={16} className="text-warning" aria-hidden="true" />}
          </span>
        </div>

        <SyncedBitMeter report={report} />
        <Comparison report={report} />

        <h3>警告</h3>
        {report.warnings.length
          ? <ul role="list" className="stack list-none">{report.warnings.map(warning => <li key={warning} className="text-warning">
            <span className="flex items-start gap-2">
              <AlertTriangle size={16} className="mt-1 shrink-0" aria-hidden="true" />
              <span>{digits(warning)}</span>
            </span>
          </li>)}</ul>
          : <p className="text-sm text-muted-foreground">現在の設定に警告はありません。</p>}
        <h3>改善提案</h3>
        <ol className="list-decimal space-y-1 pl-5">{report.recommendations.map(action => <li key={action}>{digits(action)}</li>)}</ol>
        <p className="text-sm text-muted-foreground">{report.assumption}</p>
        <VrchatAnimatorAuditExport report={report} />
      </div>
    </section>
  </div>
}
