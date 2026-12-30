import { AlertTriangle, Plus, Trash2 } from 'lucide-react'
import { useId } from 'react'
import { StatusIndicator } from '@/components/instruments/StatusIndicator'
import { unityEntry } from '@/core/unityDirectDeploy'
import { unityPackageStem } from '@/core/unityPackage'
import {
  evaluatePlayerData, generatePlayerDataBundle, PLAYER_DATA_LIMIT_BYTES, PLAYER_DATA_PRESETS,
  PLAYER_DATA_TYPES, type PlayerDataField,
} from '@/core/vrchatPlayerData'
import { exportBinaryZip } from '@/lib/tauriBridge'
import type { PlayerDataEditorProps } from './VrchatAssetStudioPanel'

const section = 'grid min-w-0 gap-2 border-t border-border pt-2'

function replace<T>(items: T[], index: number, value: T) {
  return items.map((item, i) => i === index ? value : item)
}

export function VrchatPlayerDataEditor({ input, change, tools }: PlayerDataEditorProps) {
  const meterLabelId = useId()
  const { Split, Files, fields, preset, nextName, packageAction, textEntries } = tools
  const f = fields(input, change)
  const report = evaluatePlayerData(input)
  const files = report.errors.length ? [] : generatePlayerDataBundle(input)
  const entries = () => textEntries(files)
  const stem = unityPackageStem(input.worldName, 'PlayerData')
  const dictionaryCount = input.fields.filter(item => item.type === 'DataDictionary').length
  const stats = [
    { label: 'フィールド数', value: report.fieldCount },
    { label: 'DataDictionary', value: dictionaryCount },
    { label: '推定容量', value: `${(report.totalBytes / 1024).toFixed(1)} KiB` },
    { label: '残り容量', value: `${(report.remainingBytes / 1024).toFixed(1)} KiB` },
  ]

  function addField() {
    const id = nextName('Field', input.fields.map(item => item.id))
    change({
      ...input,
      fields: [...input.fields, {
        id,
        key: nextName('field', input.fields.map(item => item.key)),
        type: 'String',
        defaultValue: '',
        maxStringBytes: 256,
        description: '',
        syncViaPlayerObject: false,
      }],
    })
  }

  return <Split controls={<div className="stack pb-6">
    {preset(PLAYER_DATA_PRESETS, input, change, p => p.worldName)}
    {f.text('worldName', 'ワールド名')}
    {f.number('schemaVersion', 'スキーマバージョン', 1, 999999, 1)}
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      {f.check('autoSaveOnChange', '変更時に自動保存')}
      {f.check('usePlayerObject', 'VRCPlayerObject を併用')}
    </div>

    <h2>フィールド（{input.fields.length}）</h2>
    {input.fields.map((field, i) => {
      const set = (value: PlayerDataField) => change({ ...input, fields: replace(input.fields, i, value) })
      const row = fields(field, set)
      return <fieldset className={section} key={typeof field.id === 'string' ? field.id : i}>
        <legend>フィールド {i + 1}</legend>
        {row.text('key', 'PlayerData キー')}
        {row.select('type', '値の型', PLAYER_DATA_TYPES)}
        {row.text('defaultValue', field.type === 'DataDictionary' ? '初期値（JSON オブジェクト）' : '初期値')}
        {(field.type === 'String' || field.type === 'DataDictionary') &&
          row.number('maxStringBytes', '最大文字列バイト数', 0, PLAYER_DATA_LIMIT_BYTES, 1)}
        {row.text('description', '説明')}
        {row.check('syncViaPlayerObject', 'VRCPlayerObject 側の同期値と連携')}
        <button className="destructive" aria-label={`フィールド ${i + 1}を削除`}
          onClick={() => change({ ...input, fields: input.fields.filter((_, index) => index !== i) })}>
          <Trash2 />削除
        </button>
      </fieldset>
    })}
    <button onClick={addField}><Plus />フィールドを追加</button>
  </div>}>
    <div className="@container min-w-0 rounded border bg-surface-0 p-3 text-sm">
      <div role="status" className="space-y-2">
        <div className="spread flex-wrap">
          <div className="flex flex-wrap items-center gap-2">
            <h3>Udon PlayerData（永続化）</h3>
            <span className="whitespace-nowrap rounded border bg-surface-2 px-2 text-xs">
              schema v{input.schemaVersion}
            </span>
          </div>
          <StatusIndicator tone={report.status === 'error' ? 'error' : report.status}>
            {report.status === 'error' ? '設定エラー' : report.status === 'warn' ? '要確認' : 'Quest 互換・上限内'}
          </StatusIndicator>
        </div>
        <div className="grid grid-cols-2 gap-2 text-xs tabular-nums @min-[34rem]:grid-cols-4">
          {stats.map(({ label, value }) => <span key={label} className="rounded border bg-surface-2 px-2 py-1 text-muted-foreground">
            <strong className="text-foreground">{label} {value}</strong>
          </span>)}
        </div>
        <div className="space-y-1">
          <div className="spread flex-wrap tabular-nums">
            <strong id={meterLabelId}>100 KiB / プレイヤー　{report.totalBytes.toLocaleString('ja-JP')} / {report.limitBytes.toLocaleString('ja-JP')} B</strong>
            <span className="text-muted-foreground">{report.usagePercent.toFixed(1)}%</span>
          </div>
          <div className="h-2 min-h-[8px] overflow-hidden rounded bg-surface-3" role="meter" aria-labelledby={meterLabelId}
            aria-valuemin={0} aria-valuemax={report.limitBytes} aria-valuenow={Math.min(report.totalBytes, report.limitBytes)}
            aria-valuetext={`${report.totalBytes} / ${report.limitBytes} B (${report.usagePercent.toFixed(1)}%)`}>
            <div className={`h-full ${report.status === 'error' ? 'bg-destructive' : report.status === 'warn' ? 'bg-warning' : 'bg-success'}`}
              style={{ width: Math.min(100, report.usagePercent) + '%' }} />
          </div>
        </div>
        {report.errors.map(message => <p className="text-destructive break-all" key={message}>エラー　{message}</p>)}
        {report.warnings.map(message => <p className="flex items-start gap-2 text-warning" key={message}>
          <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
          <span>注意　{message}</span>
        </p>)}
      </div>
      <details className="mt-2 border-t border-border">
        <summary className="cursor-pointer text-muted-foreground">容量・型・Quest 互換性を確認</summary>
        <ul className="space-y-1 pb-1 text-muted-foreground">
          {report.notes.map(message => <li key={message}>{message}</li>)}
        </ul>
      </details>
    </div>
    <Files files={files} actions={[
      packageAction('PlayerData', stem, entries),
      { label: 'ZIP 保存', message: 'Udon PlayerData 設計を保存しました', run: () => exportBinaryZip(stem, entries().map(unityEntry)) },
    ]} />
  </Split>
}
