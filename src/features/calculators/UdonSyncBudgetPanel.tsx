import { useRef, useState } from 'react'
import { Copy, Download, Plus } from 'lucide-react'
import { StatusIndicator } from '@/components/instruments/StatusIndicator'
import { copyCode, digits, fail, toast } from '@/components/ui/common'
import { unityEntry } from '@/core/unityDirectDeploy'
import { buildUnityPackage, unityPackageStem } from '@/core/unityPackage'
import {
  createUdonSyncChannel, evaluateUdonSyncBudget, generateUdonSyncBudgetBundle,
  normalizeUdonSyncBudgetInput, UDON_FIELD_TYPES, UDON_OWNER_SCOPES, UDON_OWNER_SCOPE_LABELS,
  UDON_SYNC_LIMITS, UDON_SYNC_MODES, UDON_SYNC_MODE_LABELS, UDON_SYNC_PRESETS,
  UDON_SYNC_STATUS_LABELS, udonSyncAssumption, VRCHAT_UDON_CONTINUOUS_MAX_BYTES,
  VRCHAT_UDON_MANUAL_MAX_BYTES,
  type UdonFieldType, type UdonOwnerScope, type UdonSyncBudgetInput, type UdonSyncBudgetReport,
  type UdonSyncChannel, type UdonSyncMode, type UdonSyncOptimizations,
} from '@/core/vrchatUdonSyncBudget'
import { exportTextFile, exportUnityPackage } from '@/lib/tauriBridge'
import { CodeHighlight } from '../studio/CodeHighlight'

const tones = { ok: 'ok', warn: 'warn', over: 'error' } as const
const statusColors = { ok: 'text-success', warn: 'text-warning', over: 'text-destructive' } as const
const actions = ['.unitypackage 保存', 'UdonSharp C# 保存', 'Markdown 保存', 'コピー'] as const

const displayNumber = (value: number) => {
  const n = Math.round((Number.isFinite(value) ? value : 0) * 100) / 100
  return (n || 0).toLocaleString('ja-JP', { maximumFractionDigits: 2 })
}

function UdonSyncExport({ input, report }: { input: UdonSyncBudgetInput; report: UdonSyncBudgetReport }) {
  const [preview, setPreview] = useState(0)
  const [busy, setBusy] = useState('')
  const files = generateUdonSyncBudgetBundle(report)
  const file = files[preview]

  async function run(action: typeof actions[number]) {
    setBusy(action)
    try {
      if (action === 'コピー') return await copyCode(file.content)
      if (action === '.unitypackage 保存') {
        const stem = unityPackageStem(input.worldName, 'UdonSync')
        const rootFolder = 'Assets/VRForge/UdonSync/' + stem
        const entries = files.map(({ filename, content }) => unityEntry({ relativePath: filename, content }))
        const pkg = buildUnityPackage(entries, { rootFolder })
        if (await exportUnityPackage(stem + '_UdonSync.unitypackage', pkg.bytes)) {
          toast('Unity パッケージを保存しました')
        }
      } else {
        const selected = files[action === 'UdonSharp C# 保存' ? 0 : 1]
        if (await exportTextFile(selected.filename, selected.content)) {
          toast(selected.filename + ' を保存しました')
        }
      }
    } catch (error) { fail(error) }
    finally { setBusy('') }
  }

  return <section className="stack border-t pt-4">
    <h3>Unity 用に書き出し</h3>
    <p className="text-sm text-muted-foreground">
      Manual 同期とクールダウン付き RequestSerialization() の UdonSharp テンプレート、改善レポート、JSON を書き出します。
    </p>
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

type NumericChannelKey = 'count' | 'avgStringBytes' | 'updatesPerSec' | 'behaviorCount'
const numericFields: Record<NumericChannelKey, { label: string; step: number }> = {
  count: { label: 'フィールド数', step: 1 },
  updatesPerSec: { label: '更新頻度 Hz', step: 0.1 },
  behaviorCount: { label: 'Behaviour 数', step: 1 },
  avgStringBytes: { label: '平均文字列バイト', step: 1 },
}

function ChannelFields({ item, normalized, update, remove }: {
  item: UdonSyncChannel
  normalized: UdonSyncChannel
  update: (patch: Partial<UdonSyncChannel>) => void
  remove: () => void
}) {
  function numberField(key: NumericChannelKey) {
    const [min, max] = UDON_SYNC_LIMITS[key]
    const field = numericFields[key]
    return <label key={key} className="field min-w-0">{field.label}
      <input className="num" type="number" min={min} max={max} step={field.step}
        value={Number.isFinite(item[key]) ? item[key] : ''}
        onChange={e => update({ [key]: e.target.valueAsNumber })}
        onBlur={() => { if (item[key] !== normalized[key]) update({ [key]: normalized[key] }) }} />
    </label>
  }
  return <fieldset className="min-w-0 rounded border bg-surface-0 p-3">
    <legend className="px-1 font-semibold [overflow-wrap:anywhere]">{item.name || item.id}</legend>
    <div className="stack">
      <div className="spread flex-wrap gap-2">
        <span className="text-sm text-muted-foreground">チャンネル {item.id}</span>
        <button type="button" onClick={remove} aria-label={(item.name || item.id) + ' を削除'}>削除</button>
      </div>
      <label className="field">チャンネル名
        <input value={item.name} placeholder="プレイヤー移動" onChange={e => update({ name: e.target.value })} />
      </label>
      <div className="grid grid-cols-2 gap-2">
        <label className="field min-w-0">同期方式
          <select value={item.syncMode} onChange={e => update({ syncMode: e.target.value as UdonSyncMode })}>
            {UDON_SYNC_MODES.map(mode => <option key={mode} value={mode}>{UDON_SYNC_MODE_LABELS[mode]}</option>)}
          </select>
        </label>
        <label className="field min-w-0">型
          <select value={item.fieldType} onChange={e => update({ fieldType: e.target.value as UdonFieldType })}>
            {UDON_FIELD_TYPES.map(type => <option key={type} value={type}>{type}</option>)}
          </select>
        </label>
      </div>
      <label className="field">オーナー範囲
        <select value={item.ownerScope} onChange={e => update({ ownerScope: e.target.value as UdonOwnerScope })}>
          {UDON_OWNER_SCOPES.map(scope => <option key={scope} value={scope}>{UDON_OWNER_SCOPE_LABELS[scope]}</option>)}
        </select>
      </label>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,8rem),1fr))] gap-2">
        {(['count', 'updatesPerSec', 'behaviorCount'] as NumericChannelKey[]).map(numberField)}
        {item.fieldType === 'string' && numberField('avgStringBytes')}
      </div>
    </div>
  </fieldset>
}

export function UdonSyncBudgetPanel() {
  const [input, setInput] = useState<UdonSyncBudgetInput>(() => normalizeUdonSyncBudgetInput(UDON_SYNC_PRESETS[0]))
  const [preset, setPreset] = useState(UDON_SYNC_PRESETS[0].id)
  const nextChannelId = useRef(1)
  const addButton = useRef<HTMLButtonElement>(null)
  const normalized = normalizeUdonSyncBudgetInput(input)
  const report = evaluateUdonSyncBudget(normalized)

  function update(patch: Partial<UdonSyncBudgetInput>) {
    setPreset('')
    setInput(current => ({ ...current, ...patch }))
  }
  function updateOptimizations(patch: Partial<UdonSyncOptimizations>) {
    setPreset('')
    setInput(current => ({ ...current, optimizations: { ...current.optimizations, ...patch } }))
  }

  const sendBytes = report.after.peakSenderBytesPerSec
  const utilization = sendBytes / report.limitBytesPerSec * 100
  const over = sendBytes > report.limitBytesPerSec
  const barColor = over ? 'bg-destructive' : sendBytes >= report.warnBytesPerSec ? 'bg-warning' : 'bg-success'
  const receiveBytes = report.after.instanceReceiveBytesPerSec
  const maxPlayers = UDON_SYNC_LIMITS.playerCount[1]
  const maxPlayersReceive = report.scalingTable.find(row => row.playerCount === maxPlayers)?.instanceReceiveBytesPerSec ?? 0
  const receiveRatio = maxPlayersReceive > 0 ? receiveBytes / maxPlayersReceive * 100 : 0
  const summary = [
    { title: '送信帯域削減', item: report.reductions.peakSender, unit: 'B/s' },
    { title: '受信帯域削減', item: report.reductions.instanceReceive, unit: 'B/s' },
  ]
  const throttle = normalized.optimizations.throttleRateHz
  const throttleText = throttle > 0 ? displayNumber(throttle) + ' Hz' : '制限なし'

  return <div className="split">
    <section className="panel scroll pad min-w-0">
      <div className="stack">
        <h2>Udon 同期設定</h2>
        <label className="field">プリセット
          <select value={preset} onChange={e => {
            const selected = UDON_SYNC_PRESETS.find(p => p.id === e.target.value)
            if (selected) {
              setInput(normalizeUdonSyncBudgetInput(selected))
              setPreset(selected.id)
            }
          }}>
            <option value="" disabled>カスタム</option>
            {UDON_SYNC_PRESETS.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        <label className="field">ワールド名
          <input value={input.worldName} placeholder="UdonWorld" onChange={e => update({ worldName: e.target.value })} />
        </label>
        <label className="field">
          <span className="spread">インスタンス人数
            <span className="num tabular-nums">{normalized.playerCount} 人</span></span>
          <input type="range" min={UDON_SYNC_LIMITS.playerCount[0]} max={UDON_SYNC_LIMITS.playerCount[1]}
            step={1} value={normalized.playerCount} aria-label="インスタンス人数"
            aria-valuetext={normalized.playerCount + ' 人'}
            onChange={e => update({ playerCount: e.target.valueAsNumber })} />
        </label>

        <h3 className="border-t pt-3">最適化レバー</h3>
        <label className="row"><input type="checkbox" checked={normalized.optimizations.convertContinuousToManual}
          onChange={e => updateOptimizations({ convertContinuousToManual: e.target.checked })} />
          Continuous を Manual 化（更新頻度を抑制）</label>
        <label className="field">
          <span className="spread">更新頻度上限
            <span className="num tabular-nums">{throttleText}</span></span>
          <input type="range" min={UDON_SYNC_LIMITS.throttleRateHz[0]} max={120}
            step={1} value={throttle} aria-label="更新頻度上限"
            aria-valuetext={throttleText}
            onChange={e => updateOptimizations({ throttleRateHz: e.target.valueAsNumber })} />
        </label>
        <label className="row"><input type="checkbox" checked={normalized.optimizations.packBooleansToBitmask}
          onChange={e => updateOptimizations({ packBooleansToBitmask: e.target.checked })} />
          bool をビットマスク化（8 個 = 1 B）</label>
        <label className="row"><input type="checkbox" checked={normalized.optimizations.quantizeFloatsToShort}
          onChange={e => updateOptimizations({ quantizeFloatsToShort: e.target.checked })} />
          float / Vector3 / Quaternion を short 量子化（2 B）</label>

        <div className="spread flex-wrap gap-2 border-t pt-3">
          <h3>同期チャンネル</h3>
          <button ref={addButton} type="button" onClick={() => {
            const next = nextChannelId.current++
            update({ channels: [...input.channels, createUdonSyncChannel('channel-' + next, 'チャンネル ' + next)] })
          }}><Plus size={16} aria-hidden />チャンネルを追加</button>
        </div>
        {!input.channels.length && <p className="text-sm text-muted-foreground">
          チャンネルはありません。「チャンネルを追加」で試算を始められます。
        </p>}
        {input.channels.map((item, i) => <ChannelFields key={item.id} item={item} normalized={normalized.channels[i]}
          update={patch => update({ channels: input.channels.map(c => c.id === item.id ? { ...c, ...patch } : c) })}
          remove={() => {
            update({ channels: input.channels.filter(c => c.id !== item.id) })
            addButton.current?.focus()
          }} />)}
      </div>
    </section>

    <section className="panel scroll pad min-w-0" aria-label="Udon 同期帯域の評価" tabIndex={0}>
      <div className="stack">
        <div className="stack" role="status">
          <div className="spread flex-wrap gap-2">
            <h2>Udon 同期帯域</h2>
            <StatusIndicator tone={tones[report.status]}>{UDON_SYNC_STATUS_LABELS[report.status]}</StatusIndicator>
          </div>
          <p className="text-sm text-muted-foreground">
            インスタンス {normalized.playerCount} 人 / チャンネル {normalized.channels.length} 件 /
            Continuous 上限 {displayNumber(VRCHAT_UDON_CONTINUOUS_MAX_BYTES)} B / Manual 上限 {displayNumber(VRCHAT_UDON_MANUAL_MAX_BYTES)} B
          </p>
        </div>

        <dl className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,11rem),1fr))] gap-2">
          <div className="rounded border bg-surface-0 p-3">
            <dt className="spread gap-2 text-sm text-muted-foreground">
              <span>最大送信帯域</span>
              <span className="shrink-0 tabular-nums">{Math.round(utilization)}%</span>
            </dt>
            <dd className="num tabular-nums">
              <span className="value">{displayNumber(sendBytes)}</span> / {displayNumber(report.limitBytesPerSec)} B/s
              {over && <span className="ml-2 text-sm text-destructive">
                +{displayNumber(sendBytes - report.limitBytesPerSec)} 超過
              </span>}
              <div className="mt-2 h-1.5 w-full rounded bg-surface-2 overflow-hidden" aria-hidden="true">
                <div className={'h-full rounded ' + barColor}
                  style={{ width: Math.min(utilization, 100) + '%' }} />
              </div>
            </dd>
          </div>
          <div className="rounded border bg-surface-0 p-3">
            <dt className="text-sm text-muted-foreground">受信帯域</dt>
            <dd className="num tabular-nums">
              <span className="value">{displayNumber(receiveBytes)}</span> B/s
              {maxPlayersReceive > 0 && <span className="ml-2 text-sm text-muted-foreground">
                （{maxPlayers} 人時の推定値の {Math.round(receiveRatio)}%）
              </span>}
              <div className="mt-2 h-1.5 w-full rounded bg-surface-2 overflow-hidden" aria-hidden="true">
                <div className="h-full rounded bg-border-strong" style={{ width: receiveRatio + '%' }} />
              </div>
            </dd>
          </div>
        </dl>
        <p className="text-sm text-muted-foreground">
          Continuous 上限超過 {report.after.continuousPayloadViolations.length} 件 /
          Manual 上限超過 {report.after.manualPayloadViolations.length} 件
        </p>

        <h3>Before → After 削減</h3>
        <dl className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,11rem),1fr))] gap-2">
          {summary.map(({ title, item, unit }) => <div key={title} className="rounded border bg-surface-0 p-3">
            <dt className="text-sm text-muted-foreground">{title}</dt>
            <dd className="num tabular-nums">
              <span>{displayNumber(item.before)} → {displayNumber(item.after)}</span>{' '}
              <span className="text-muted-foreground">{unit}</span>
              <div className={`mt-1 text-sm ${item.amount > 0 ? 'text-success' : 'text-muted-foreground'}`}>
                {displayNumber(-item.amount)} {unit}（{displayNumber(-item.percent)}%）
              </div>
            </dd>
          </div>)}
        </dl>

        <h3>人数スケーリング</h3>
        <div className="overflow-x-auto" role="region" aria-label="人数スケーリング" tabIndex={0}>
          <table aria-label="人数別の Udon 同期帯域">
            <thead><tr>
              <th scope="col">人数</th>
              <th scope="col" className="text-right">最大送信 B/s</th>
              <th scope="col" className="text-right">受信 B/s</th>
              <th scope="col">判定</th>
            </tr></thead>
            <tbody>
              {report.scalingTable.map(row => <tr key={row.playerCount}>
                <th scope="row" className="num tabular-nums">{row.playerCount} 人</th>
                <td className="num text-right tabular-nums">{displayNumber(row.peakSenderBytesPerSec)}</td>
                <td className="num text-right tabular-nums">{displayNumber(row.instanceReceiveBytesPerSec)}</td>
                <td className={statusColors[row.status]}>{UDON_SYNC_STATUS_LABELS[row.status]}</td>
              </tr>)}
            </tbody>
          </table>
        </div>

        <h3>チャンネル別ペイロード上限判定</h3>
        <div className="overflow-x-auto" role="region" aria-label="チャンネル別ペイロード上限判定" tabIndex={0}>
          <table aria-label="チャンネル別の Udon 同期ペイロード">
            <thead><tr>
              <th scope="col">チャンネル</th>
              <th scope="col">同期方式</th>
              <th scope="col">型</th>
              <th scope="col" className="text-right">ペイロード</th>
              <th scope="col" className="text-right">上限</th>
              <th scope="col">判定</th>
            </tr></thead>
            <tbody>
              {report.channels.map(item => <tr key={item.id}>
                <th scope="row" className="[overflow-wrap:anywhere]">{item.name || item.id}</th>
                <td>{UDON_SYNC_MODE_LABELS[item.syncMode]}</td>
                <td>{item.fieldType}</td>
                <td className="num text-right tabular-nums">
                  {displayNumber(item.beforeBytesPerPayload)} → {displayNumber(item.afterBytesPerPayload)} B
                </td>
                <td className="num text-right tabular-nums">{displayNumber(item.afterPayloadLimit)} B</td>
                <td className={item.afterPayloadStatus === 'over' ? 'text-destructive' : 'text-success'}>
                  {item.afterPayloadStatus === 'over'
                    ? '超過 +' + displayNumber(item.excessBytes) + ' B' : 'OK'}
                </td>
              </tr>)}
              {!report.channels.length && <tr><td colSpan={6}>チャンネルはありません。</td></tr>}
            </tbody>
          </table>
        </div>

        <h3>改善提案</h3>
        {report.recommendations.length === 1
          ? <p className="rounded border bg-surface-0 p-3">{digits(report.recommendations[0])}</p>
          : <ol className="list-decimal space-y-1 pl-5">{report.recommendations.map(tip =>
            <li key={tip}>{digits(tip)}</li>)}</ol>}
        <p className="text-sm text-muted-foreground">{udonSyncAssumption}</p>

        <UdonSyncExport input={normalized} report={report} />
      </div>
    </section>
  </div>
}
