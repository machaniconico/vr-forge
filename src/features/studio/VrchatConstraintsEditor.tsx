import { Plus, Radio, Trash2 } from 'lucide-react'
import { useId } from 'react'
import { StatusIndicator } from '@/components/instruments/StatusIndicator'
import { unityEntry } from '@/core/unityDirectDeploy'
import { unityPackageStem } from '@/core/unityPackage'
import {
  buildConstraintOscPad, CONSTRAINT_DESIGN_PRESETS, evaluateConstraintDesign,
  generateConstraintBundle, VRC_CONSTRAINT_COMPONENTS, VRC_CONSTRAINT_TYPES,
  type ConstraintDesignSpec, type ConstraintEntry, type ConstraintSourceItem, type VrcRank,
} from '@/core/vrchatConstraints'
import { exportBinaryZip } from '@/lib/tauriBridge'
import type { ConstraintEditorProps } from './VrchatAssetStudioPanel'

const section = 'grid min-w-0 gap-2 border-t border-border pt-2'
const rankClass: Record<VrcRank, string> = {
  Excellent: 'text-success',
  Good: 'text-success',
  Medium: 'text-warning',
  Poor: 'text-warning',
  VeryPoor: 'text-destructive',
}

function remove(label: string, action: () => void) {
  return <button className="destructive" aria-label={label + 'を削除'} onClick={action}><Trash2 />削除</button>
}
function replace<T>(items: T[], index: number, value: T) {
  return items.map((item, i) => i === index ? value : item)
}

export function VrchatConstraintsEditor({ input, change, tools }: ConstraintEditorProps) {
  const meterLabelId = useId()
  const { Split, Files, fields, preset, nextName, packageAction, textEntries, openOsc } = tools
  const { constraints } = input
  const f = fields(input, change)
  const report = evaluateConstraintDesign(input)
  const errors = report.errors
  const files = errors.length ? [] : generateConstraintBundle(input)
  const entries = () => textEntries(files)
  const stem = unityPackageStem(input.avatarName, 'Constraints')
  const hasSyncedToggle = constraints.some(item => item.syncedToggle)

  function addConstraint() {
    const id = nextName('Constraint', constraints.map(item => item.id))
    const usedSources = constraints.flatMap(item => item.sources.map(source => source.id))
    change({
      ...input,
      constraints: [...constraints, {
        id,
        name: id,
        type: 'Parent',
        targetPath: 'Props/Accessory',
        isActive: true,
        globalWeight: 1,
        freezeToWorld: false,
        solveInLocalSpace: false,
        lockAxes: { x: false, y: false, z: false },
        sources: [{ id: nextName('Source', usedSources), sourcePath: 'Head', weight: 1 }],
        syncedToggle: false,
        paramName: '',
        defaultOn: false,
        nestingDepth: 0,
      }],
    })
  }

  return <Split controls={<div className="stack pb-6">
    {preset(CONSTRAINT_DESIGN_PRESETS, input, change, p => p.avatarName)}
    {f.text('avatarName', 'アバター名')}
    {f.check('useModularAvatar', 'Modular Avatar で統合')}

    <h2>Constraint（{constraints.length}）</h2>
    {constraints.map((constraint, i) => {
      const set = (value: ConstraintEntry) => change({ ...input, constraints: replace(constraints, i, value) })
      const row = fields(constraint, set)
      return <fieldset className={section} key={typeof constraint.id === 'string' ? constraint.id : i}>
        <legend>Constraint {i + 1}</legend>
        {row.text('name', '表示名')}
        {row.select('type', '種別', VRC_CONSTRAINT_TYPES,
          VRC_CONSTRAINT_TYPES.map(type => `${type} (${VRC_CONSTRAINT_COMPONENTS[type]})`))}
        {row.text('targetPath', '対象パス')}
        <div className="row flex-wrap">
          {row.check('isActive', '有効')}
          {row.check('freezeToWorld', 'FreezeToWorld')}
          {row.check('solveInLocalSpace', 'SolveInLocalSpace')}
        </div>
        <div className="grid grid-cols-2 gap-2">
          {row.number('globalWeight', 'GlobalWeight', 0, 1, 0.01, 2)}
          {row.number('nestingDepth', 'NestingDepth', 0, 1000, 1)}
        </div>
        <fieldset className="grid min-w-0 gap-1">
          <legend>軸ロック</legend>
          <div className="row flex-wrap">
            {(['x', 'y', 'z'] as const).map(axis =>
              <label key={axis}>
                <input type="checkbox" checked={constraint.lockAxes[axis]}
                  onChange={e => set({
                    ...constraint,
                    lockAxes: { ...constraint.lockAxes, [axis]: e.target.checked },
                  })} />
                {axis.toUpperCase()}
              </label>)}
          </div>
        </fieldset>
        <h3>ソース（{constraint.sources.length}）</h3>
        {constraint.sources.map((source, j) => {
          const sourceRow = fields(source, value =>
            set({ ...constraint, sources: replace(constraint.sources, j, value) }))
          return <div key={typeof source.id === 'string' ? source.id : j} className="grid min-w-0 gap-2 rounded-control border border-border p-2">
            <div className="grid grid-cols-[minmax(0,1fr)_7rem] items-end gap-2">
              {sourceRow.text('sourcePath', 'ソースパス')}
              {sourceRow.number('weight', 'Weight', 0, 1, 0.01, 2)}
            </div>
            {remove(`Constraint ${i + 1} のソース ${j + 1}`,
              () => set({
                ...constraint,
                sources: constraint.sources.filter((_, index) => index !== j),
              }))}
          </div>
        })}
        <button onClick={() => set({
          ...constraint,
          sources: [...constraint.sources, {
            id: nextName('Source', constraints.flatMap(item => item.sources.map(source => source.id))),
            sourcePath: '',
            weight: 1,
          } satisfies ConstraintSourceItem],
        })}><Plus />ソースを追加</button>
        <div className="row flex-wrap">{row.check('syncedToggle', '同期トグル（Bool 1 bit）')}{row.check('defaultOn', '初期 ON')}</div>
        {constraint.syncedToggle && row.text('paramName', 'パラメータ名')}
        {remove('Constraint ' + (i + 1), () => change({
          ...input,
          constraints: constraints.filter(item => item !== constraint),
        }))}
      </fieldset>
    })}
    <button onClick={addConstraint}><Plus />Constraint を追加</button>
  </div>}>
    <div role="status" className="min-w-0 space-y-2 rounded border bg-surface-0 p-3 text-sm">
      <div className="spread flex-wrap">
        <h3>VRC Constraint 設計</h3>
        <span className="rounded border px-2">{input.useModularAvatar ? 'MA 統合' : 'SDK3 直接'}</span>
        <StatusIndicator tone={errors.length ? 'error' : report.status === 'ok' ? 'ok' : 'warn'}>
          {report.status === 'over' ? '上限超過' : errors.length ? '設定エラー' : report.status === 'warn' ? '要確認' : '上限内'}
        </StatusIndicator>
      </div>
      <div className="spread flex-wrap tabular-nums">
        <strong className={rankClass[report.pcRank]}>PC {report.pcRank}</strong>
        <strong className={rankClass[report.questRank]}>Quest {report.questRank}</strong>
        <span>Constraint 数 {report.constraintCount} · 最大 Depth {report.maxDepth}</span>
      </div>
      <div className="space-y-1">
        <strong id={meterLabelId} className="block tabular-nums">同期ビット {report.syncedBits} / {report.limitBits} bit</strong>
        <div className="h-2 overflow-hidden rounded bg-surface-2" role="meter" aria-labelledby={meterLabelId}
          aria-valuemin={0} aria-valuemax={report.limitBits} aria-valuenow={Math.min(report.syncedBits, report.limitBits)}>
          <div className={`h-full ${report.status === 'over' ? 'bg-destructive' : report.syncedBits >= 224 ? 'bg-warning' : 'bg-success'}`}
            style={{ width: Math.min(100, 100 * report.syncedBits / report.limitBits) + '%' }} />
        </div>
      </div>
      {errors.map(msg => <p className="text-destructive break-all" key={msg}>エラー　{msg}</p>)}
      {report.warnings.map(msg => <p className="text-warning" key={msg}>注意　{msg}</p>)}
      {report.notes.map(msg => <p className="text-muted-foreground" key={msg}>{msg}</p>)}
    </div>
    <Files files={files} actions={[
      {
        label: 'OSC ライブテストへ送る', icon: <Radio />, disabled: !hasSyncedToggle,
        message: 'OSC テスターに VRC Constraint パッドを開きました',
        run: async () => {
          if (errors.length) throw Error(errors[0])
          const pad = buildConstraintOscPad(input)
          if (!pad.controls.length) throw Error('同期トグル (syncedToggle) の Constraint を追加してください')
          openOsc(input, pad)
        },
      },
      packageAction('Constraints', stem, entries),
      { label: 'ZIP 保存', message: 'VRC Constraint 設計を保存しました', run: () => exportBinaryZip(stem, entries().map(unityEntry)) },
    ]} />
  </Split>
}
