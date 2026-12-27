import { Plus, Radio, Trash2 } from 'lucide-react'
import { useId, useState } from 'react'
import { StatusIndicator } from '@/components/instruments/StatusIndicator'
import type { VrchatRank } from '@/core/vrchatAvatarOptimizer'
import { unityEntry } from '@/core/unityDirectDeploy'
import { unityPackageStem } from '@/core/unityPackage'
import {
  buildContactOscPad, CONTACT_DESIGN_PRESETS, evaluateContactDesign, generateContactDesignBundle,
  MAX_CONTACT_RADIUS, VRCHAT_STANDARD_CONTACT_TAGS, type ContactColliderSpec, type ContactReceiverSpec, type ContactSenderSpec,
} from '@/core/vrchatContacts'
import { exportBinaryZip } from '@/lib/tauriBridge'
import type { ContactEditorProps } from './VrchatAssetStudioPanel'

const section = 'grid min-w-0 gap-2 border-t border-border pt-2'
const rankClass: Record<VrchatRank, string> = {
  Excellent: 'text-success',
  Good: 'text-success',
  Medium: 'text-warning',
  Poor: 'text-warning',
  'Very Poor': 'text-destructive',
}
const zero = { x: 0, y: 0, z: 0 }

function remove(label: string, action: () => void) {
  return <button className="destructive" aria-label={label + 'を削除'} onClick={action}><Trash2 />削除</button>
}
function replace<T>(items: T[], index: number, value: T) {
  return items.map((item, i) => i === index ? value : item)
}

function ContactTags({ tags, change }: { tags: string[]; change: (tags: string[]) => void }) {
  const [draft, setDraft] = useState<string>()
  const parsed = tags.map(tag => tag.trim()).filter(Boolean)
  function toggle(tag: string) {
    setDraft(undefined)
    change(parsed.includes(tag) ? parsed.filter(item => item !== tag) : [...parsed, tag])
  }
  return <div className="stack min-w-0 gap-2">
    <label className="field">Collision Tags（カンマ区切り）
      <textarea rows={2} value={draft ?? tags.join(', ')} onBlur={() => setDraft(undefined)}
        onChange={e => {
          setDraft(e.target.value)
          change(e.target.value.split(/[,，\n]/).map(tag => tag.trim()).filter(Boolean))
        }} />
    </label>
    <details>
      <summary>標準タグを追加</summary>
      <div className="row flex-wrap pt-2">
        {VRCHAT_STANDARD_CONTACT_TAGS.map(tag => <button type="button" key={tag}
          className="shrink-0" aria-pressed={parsed.includes(tag)} onClick={() => toggle(tag)}>{tag}</button>)}
      </div>
    </details>
  </div>
}

export function VrchatContactsEditor({ input, change, tools }: ContactEditorProps) {
  const meterLabelId = useId()
  const { Split, Files, fields, preset, nextName, packageAction, textEntries, openOsc } = tools
  const { receivers, senders, colliders } = input
  const f = fields(input, change)
  const report = evaluateContactDesign(input)
  const errors = report.errors
  const files = errors.length ? [] : generateContactDesignBundle(input)
  const entries = () => textEntries(files)
  const stem = unityPackageStem(input.avatarName, 'Contacts')

  function addReceiver() {
    const id = nextName('Receiver', receivers.map(item => item.id))
    const paramName = nextName('Contact', receivers.map(item => item.paramName))
    change({ ...input, receivers: [...receivers, {
      id, label: id, paramName, receiverType: 'OnEnter', shape: 'Sphere', targetPath: 'Head',
      collisionTags: ['Head', 'Hand'], radius: 0.05, height: 0, position: zero, rotation: zero,
      minVelocity: 0, localOnly: false, synced: true,
    }] })
  }
  function addSender() {
    const id = nextName('Sender', senders.map(item => item.id))
    change({ ...input, senders: [...senders, {
      id, label: id, shape: 'Sphere', targetPath: 'RightHand', collisionTags: ['Hand'],
      radius: 0.035, height: 0, position: zero, rotation: zero, localOnly: false,
    }] })
  }
  function addCollider() {
    const id = nextName('Collider', colliders.map(item => item.id))
    change({ ...input, colliders: [...colliders, {
      id, label: id, shape: 'Sphere', targetPath: 'Head', radius: 0.09, height: 0,
      position: zero, rotation: zero, bonesAsSpheres: false,
    }] })
  }

  return <Split controls={<div className="stack pb-6">
    {preset(CONTACT_DESIGN_PRESETS, input, change, p => p.avatarName)}
    {f.text('avatarName', 'アバター名')}
    {f.check('useModularAvatar', 'Modular Avatar で統合')}

    <h2>Receiver（{receivers.length}）</h2>
    {receivers.map((receiver, i) => {
      const set = (value: ContactReceiverSpec) => change({ ...input, receivers: replace(receivers, i, value) })
      const row = fields(receiver, set)
      return <fieldset className={section} key={receiver.id}>
        <legend>Receiver {i + 1}</legend>
        {row.text('label', '表示名')}
        {row.text('paramName', 'パラメータ名')}
        <div className="grid grid-cols-2 gap-2">
          {row.select('receiverType', '種類', ['Constant', 'OnEnter', 'Proximity'] as const)}
          {row.select('shape', '形状', ['Sphere', 'Capsule'] as const)}
        </div>
        {row.text('targetPath', '対象パス')}
        <div className="grid grid-cols-2 gap-2">
          {row.number('radius', '半径（m）', 0.001, MAX_CONTACT_RADIUS, 0.001, 3)}
          {receiver.shape === 'Capsule' && row.number('height', '高さ（m）', 0, 5, 0.001, 3)}
        </div>
        {row.number('minVelocity', '最小速度（m/s）', 0, 10, 0.01)}
        <ContactTags tags={receiver.collisionTags} change={collisionTags => set({ ...receiver, collisionTags })} />
        <div className="row flex-wrap">{row.check('localOnly', 'Local Only')}{row.check('synced', '同期')}</div>
        {remove('Receiver ' + (i + 1), () => change({ ...input, receivers: receivers.filter(item => item !== receiver) }))}
      </fieldset>
    })}
    <button onClick={addReceiver}><Plus />Receiver を追加</button>

    <h2>Sender（{senders.length}）</h2>
    {senders.map((sender, i) => {
      const set = (value: ContactSenderSpec) => change({ ...input, senders: replace(senders, i, value) })
      const row = fields(sender, set)
      return <fieldset className={section} key={sender.id}>
        <legend>Sender {i + 1}</legend>
        {row.text('label', '表示名')}
        <div className="grid grid-cols-2 gap-2">
          {row.select('shape', '形状', ['Sphere', 'Capsule'] as const)}
          {row.number('radius', '半径（m）', 0.001, MAX_CONTACT_RADIUS, 0.001, 3)}
        </div>
        {sender.shape === 'Capsule' && row.number('height', '高さ（m）', 0, 5, 0.001, 3)}
        {row.text('targetPath', '対象パス')}
        <ContactTags tags={sender.collisionTags} change={collisionTags => set({ ...sender, collisionTags })} />
        <div className="row flex-wrap">{row.check('localOnly', 'Local Only')}</div>
        {remove('Sender ' + (i + 1), () => change({ ...input, senders: senders.filter(item => item !== sender) }))}
      </fieldset>
    })}
    <button onClick={addSender}><Plus />Sender を追加</button>

    <h2>PhysBone Collider（{colliders.length}）</h2>
    {colliders.map((collider, i) => {
      const set = (value: ContactColliderSpec) => change({ ...input, colliders: replace(colliders, i, value) })
      const row = fields(collider, set)
      return <fieldset className={section} key={collider.id}>
        <legend>Collider {i + 1}</legend>
        {row.text('label', '表示名')}
        <div className="grid grid-cols-2 gap-2">
          {row.select('shape', '形状', ['Sphere', 'Capsule', 'Plane'] as const)}
          {row.number('radius', '半径（m）', 0.001, 5, 0.001, 3)}
        </div>
        {collider.shape === 'Capsule' && row.number('height', '高さ（m）', 0, 5, 0.001, 3)}
        {row.text('targetPath', '対象パス')}
        <div className="row flex-wrap">{row.check('bonesAsSpheres', 'Bones As Spheres')}</div>
        {remove('Collider ' + (i + 1), () => change({ ...input, colliders: colliders.filter(item => item !== collider) }))}
      </fieldset>
    })}
    <button onClick={addCollider}><Plus />Collider を追加</button>
  </div>}>
    <div role="status" className="min-w-0 space-y-2 rounded border bg-surface-0 p-3 text-sm">
      <div className="spread flex-wrap">
        <h3>Contact 設計</h3>
        <span className="rounded border px-2">{input.useModularAvatar ? 'MA 統合' : 'SDK3 直接'}</span>
        <StatusIndicator tone={errors.length ? 'error' : report.status === 'ok' ? 'ok' : 'warn'}>
          {report.status === 'over' ? '上限超過' : errors.length ? '設定エラー' : report.status === 'warn' ? '要確認' : '上限内'}
        </StatusIndicator>
      </div>
      <div className="spread flex-wrap tabular-nums">
        <strong className={rankClass[report.pcRank]}>PC {report.pcRank}</strong>
        <strong className={rankClass[report.questRank]}>Quest {report.questRank}</strong>
        <span>Contact 総数 {report.contactCount}（ランク対象 {report.rankedContactCount}） · Collider {report.colliderCount}</span>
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
    </div>
    <Files files={files} actions={[
      {
        label: 'OSC でテスト', icon: <Radio />, message: 'OSC テスターに Contact パッドを開きました',
        run: async () => {
          const pad = buildContactOscPad(input)
          if (!pad.controls.length) throw Error('OSC でテストできる Receiver を追加してください')
          if (pad.controls.length !== receivers.length)
            throw Error('パラメータ名から OSC の予約文字（/ # * ? [ ] { } ,）を除いてください')
          openOsc(input, pad)
        },
      },
      packageAction('Contacts', stem, entries),
      { label: 'ZIP 保存', message: 'Contact 設計を保存しました', run: () => exportBinaryZip(stem, entries().map(unityEntry)) },
    ]} />
  </Split>
}
