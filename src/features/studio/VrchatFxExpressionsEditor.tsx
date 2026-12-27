import { Plus, Radio, Trash2 } from 'lucide-react'
import { useId, useState } from 'react'
import { StatusIndicator } from '@/components/instruments/StatusIndicator'
import { unityEntry } from '@/core/unityDirectDeploy'
import { unityPackageStem } from '@/core/unityPackage'
import {
  buildFxExpressionOscPad, evaluateFxExpressionDesign, FX_EXPRESSION_PRESETS, FX_EXPRESSION_TEST_PARAM,
  generateFxExpressionBundle, VRCHAT_HAND_GESTURES, type FxExpressionDesignSpec, type FxExpressionSlot,
  type GestureId, type HandSide,
} from '@/core/vrchatFxExpressions'
import { exportBinaryZip } from '@/lib/tauriBridge'
import type { FxExpressionEditorProps } from './VrchatAssetStudioPanel'

const section = 'grid min-w-0 gap-2 border-t border-border pt-2'
const gestureIds = [0, 1, 2, 3, 4, 5, 6, 7] as const
const gestureLabels = VRCHAT_HAND_GESTURES.map((name, i) => `${i}: ${name}${i === 0 ? '（OSC 専用）' : ''}`)

function remove(label: string, action: () => void) {
  return <button className="destructive" aria-label={label + 'を削除'} onClick={action}><Trash2 />削除</button>
}
function replace<T>(items: T[], index: number, value: T) {
  return items.map((item, i) => i === index ? value : item)
}

function ExclusionNames({ names, change }: { names: string[]; change: (names: string[]) => void }) {
  const [draft, setDraft] = useState<string>()
  return <label className="field">まばたき除外の参照名（カンマ区切り）
    <input value={draft ?? names.join(', ')} onBlur={() => setDraft(undefined)}
      onChange={e => {
        setDraft(e.target.value)
        change(e.target.value.split(/[,，]/).map(name => name.trim()).filter(Boolean))
      }} />
  </label>
}

export function VrchatFxExpressionsEditor({ input, change, tools }: FxExpressionEditorProps) {
  const meterLabelId = useId()
  const { Split, Files, fields, preset, nextName, packageAction, textEntries, openOsc } = tools
  const { slots } = input
  const f = fields(input, change)
  const report = evaluateFxExpressionDesign(input)
  const errors = report.errors
  const files = errors.length ? [] : generateFxExpressionBundle(input)
  const entries = () => textEntries(files)
  const stem = unityPackageStem(input.avatarName, 'FxExpressions')

  function addSlot() {
    const used = new Set(slots.map(slot => `${slot.hand}:${slot.gesture}`))
    const candidates: [HandSide, GestureId][] = []
    for (const hand of ['Right', 'Left'] as const)
      for (const gesture of gestureIds.slice(1)) candidates.push([hand, gesture])
    const [hand, gesture] = candidates.find(([h, g]) => !used.has(`${h}:${g}`)) ?? ['Right', 1]
    const id = nextName('Slot', slots.map(slot => slot.id))
    change({ ...input, slots: [...slots, {
      id, label: id, hand, gesture, blendShapes: [],
      lockBlink: false, lockMouth: false, blinkExclusionShapes: [],
    }] })
  }

  return <Split controls={<div className="stack pb-6">
    {preset(FX_EXPRESSION_PRESETS, input, change, p => p.avatarName)}
    {f.text('avatarName', 'アバター名')}
    {f.text('faceMeshPath', 'Face メッシュパス')}
    <fieldset className="grid min-w-0 gap-2">
      <legend>FX 設定</legend>
      {f.check('writeDefaults', 'Write Defaults を ON にする（非推奨）')}
      {f.check('useModularAvatar', 'Modular Avatar で統合')}
      {f.check('addExpressionLockToggle', '表情固定トグルを追加（Bool 1 bit）')}
      {f.text('lockParamName', '表情固定のパラメータ名')}
    </fieldset>

    <h2>表情スロット（{slots.length}）</h2>
    {slots.map((slot, i) => {
      const set = (value: FxExpressionSlot) => change({ ...input, slots: replace(slots, i, value) })
      const row = fields(slot, set)
      return <fieldset className={section} key={slot.id}>
        <legend>スロット {i + 1}</legend>
        {row.text('label', '表示名')}
        <div className="grid grid-cols-2 gap-2">
          {row.select('hand', '手', ['Left', 'Right'] as const, ['左手（Left）', '右手（Right）'])}
          {row.select('gesture', 'ジェスチャー', gestureIds, gestureLabels)}
        </div>
        <div className="row flex-wrap">
          {row.check('lockBlink', 'まばたき防止（Eyes & Eyelids）')}
          {row.check('lockMouth', 'リップシンク防止（Mouth & Jaw）')}
        </div>
        <ExclusionNames names={slot.blinkExclusionShapes}
          change={blinkExclusionShapes => set({ ...slot, blinkExclusionShapes })} />
        <h3>BlendShape（{slot.blendShapes.length}）</h3>
        {slot.blendShapes.map((shape, j) => {
          const shapeRow = fields(shape, value =>
            set({ ...slot, blendShapes: replace(slot.blendShapes, j, value) }))
          return <div key={j} className="grid min-w-0 gap-2 rounded-control border border-border p-2">
            <div className="grid grid-cols-[minmax(0,1fr)_7rem] items-end gap-2">
              {shapeRow.text('name', 'BlendShape 名')}
              {shapeRow.number('weight', 'ウェイト（0〜100）', 0, 100, 1)}
            </div>
            {remove(`スロット ${i + 1} の BlendShape ${j + 1}`,
              () => set({ ...slot, blendShapes: slot.blendShapes.filter((_, index) => index !== j) }))}
          </div>
        })}
        <button onClick={() => set({ ...slot, blendShapes: [...slot.blendShapes, { name: '', weight: 100 }] })}>
          <Plus />BlendShape を追加
        </button>
        {remove('スロット ' + (i + 1), () => change({ ...input, slots: slots.filter(item => item !== slot) }))}
      </fieldset>
    })}
    <button onClick={addSlot}><Plus />スロットを追加</button>
  </div>}>
    <div role="status" className="min-w-0 space-y-2 rounded border bg-surface-0 p-3 text-sm">
      <div className="spread flex-wrap">
        <h3>FX 表情・ハンドサイン</h3>
        <span className="rounded border px-2">{input.useModularAvatar ? 'MA 統合' : 'SDK3 直接'}</span>
        <StatusIndicator tone={errors.length ? 'error' : report.status === 'ok' ? 'ok' : 'warn'}>
          {report.status === 'over' ? '上限超過' : errors.length ? '設定エラー' : report.status === 'warn' ? '要確認' : '上限内'}
        </StatusIndicator>
      </div>
      <div className="spread flex-wrap tabular-nums">
        <span>スロット {report.slotCount}</span>
        <span>管理 BlendShape {report.blendShapeCount}</span>
        <span>{input.writeDefaults ? 'Write Defaults ON' : 'Write Defaults OFF'}</span>
      </div>
      <div className="space-y-1">
        <strong id={meterLabelId} className="block tabular-nums">同期ビット {report.syncedBits} / {report.limitBits} bit</strong>
        <div className="h-2 overflow-hidden rounded bg-surface-0" role="meter" aria-labelledby={meterLabelId}
          aria-valuemin={0} aria-valuemax={report.limitBits} aria-valuenow={Math.min(report.syncedBits, report.limitBits)}>
          <div className={`h-full ${report.status === 'over' ? 'bg-destructive' : report.syncedBits >= 224 ? 'bg-warning' : 'bg-success'}`}
            style={{ width: Math.min(100, 100 * report.syncedBits / report.limitBits) + '%' }} />
        </div>
      </div>
      {errors.map(msg => <p className="text-destructive break-all" key={msg}>エラー　{msg}</p>)}
      {report.warnings.map(msg => <p className="text-warning" key={msg}>注意　{msg}</p>)}
      {report.notes.map(msg => <p className="text-muted-foreground" key={msg}>{msg}</p>)}
      <p className="text-muted-foreground">
        GestureLeft / GestureRight は VRChat 仕様で読み取り専用です。OSC テストではネットワーク非同期の
        ローカル Int パラメータ <code>{FX_EXPRESSION_TEST_PARAM}</code>（0 bit）を使います。
        0 でジェスチャー追従に戻り、1 から順に表情スロットを表示します。
      </p>
    </div>
    <Files files={files} actions={[
      {
        label: 'OSC でテスト', icon: <Radio />, message: 'OSC テスターに FX 表情パッドを開きました',
        run: async () => {
          if (errors.length) throw Error(errors[0])
          openOsc(input, buildFxExpressionOscPad(input))
        },
      },
      packageAction('Expressions', stem, entries),
      { label: 'ZIP 保存', message: 'FX 表情設計を保存しました', run: () => exportBinaryZip(stem, entries().map(unityEntry)) },
    ]} />
  </Split>
}
