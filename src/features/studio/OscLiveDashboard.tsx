import { useRef, useState, type ReactNode } from 'react'
import { app, fail, toast } from '@/components/ui/common'
import {
  applyOscSnapshot, buildOscPadFromVrchatAvatar, captureOscSnapshot, MAX_AVATAR_JSON_BYTES,
  parseOscSnapshotsJson, parseVrchatOscAvatarJson, SAMPLE_VRCHAT_OSC_AVATAR_JSON,
  serializeOscSnapshots, type OscPadSnapshot,
} from '@/core/vrchatOscAvatarJson'
import {
  buildOscControlPayload, buildResetAllPayloads, type OscGimmickControl,
  type OscGimmickPad, type OscGimmickPayload,
} from '@/core/vrchatOscPad'
import { exportTextFile, type VrchatOscAvatar } from '@/lib/tauriBridge'
import { useAppStore } from '@/store/useAppStore'

const storageKey = 'vr-forge:osc-snapshots:v1'
type Send = (payload: OscGimmickPayload) => void

function setPad(oscGimmickPad?: OscGimmickPad) {
  app().setStudio({ oscGimmickPad })
}

function JsonPicker({ label, load, maxBytes }: {
  label: string; load: (text: string) => void; maxBytes?: number
}) {
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  return <>
    <button type="button" disabled={busy} onClick={() => input.current?.click()}>{busy ? '読込中…' : label}</button>
    <input hidden ref={input} type="file" accept=".json,application/json" aria-label={label}
      onChange={async event => {
        const file = event.target.files?.[0]
        event.target.value = ''
        if (!file) return
        setBusy(true)
        try {
          if (maxBytes && file.size > maxBytes) throw Error('アバター JSON が 2 MiB を超えています。')
          load(await file.text())
        } catch (error) { fail(error) }
        finally { setBusy(false) }
      }} />
  </>
}

function readSnapshots() {
  if (typeof window === 'undefined') return { items: [], warning: '' }
  try {
    return { items: parseOscSnapshotsJson(localStorage.getItem(storageKey) ?? '[]'), warning: '' }
  } catch {
    return { items: [], warning: '保存済みプリセットを読み込めませんでした。' }
  }
}

function Snapshots({ pad, send }: { pad?: OscGimmickPad; send: Send }) {
  const [name, setName] = useState('')
  const [{ items, warning }, update] = useState(readSnapshots)
  function persist(next: OscPadSnapshot[]) {
    try {
      localStorage.setItem(storageKey, serializeOscSnapshots(next))
      update({ items: next, warning: '' })
    } catch {
      update({ items: next, warning: '一時保存中です。画面を離れる前に JSON を書き出してください。' })
    }
  }
  function save() {
    if (!pad || !name.trim()) return
    persist([captureOscSnapshot(name, pad), ...items])
    setName('')
  }
  function apply(snapshot: OscPadSnapshot) {
    if (!pad) return
    const result = applyOscSnapshot(pad, snapshot)
    setPad(result.pad)
    result.payloads.forEach(send)
    toast(result.appliedCount + ' 件を適用しました。未一致 ' + result.missingAddresses.length + ' 件')
  }
  return <section className="stack border-t border-border pt-2" aria-label="スナップショット">
    <h3>スナップショット <span className="tabular-nums">{items.length} 件</span></h3>
    {warning && <p role="alert" className="text-warning">{warning}</p>}
    {pad && <div className="row">
      <input className="min-w-0 flex-1" aria-label="プリセット名" placeholder="プリセット名（撮影用など）"
        value={name} onChange={e => setName(e.target.value)}
        onKeyDown={e => {
          if (e.key === 'Enter' && !e.ctrlKey && !e.nativeEvent.isComposing) {
            e.preventDefault()
            save()
          }
        }} />
      <button type="button" disabled={!name.trim() || !pad.controls.length} onClick={save}>保存</button>
    </div>}
    {items.length > 0 && <div className="stack max-h-48 overflow-auto">
      {items.map(item => <div key={item.id} role="group" aria-label={item.name} className="row">
        <div className="min-w-0 flex-1 break-all">
          <strong>{item.name}</strong>
          <p className="text-muted-foreground tabular-nums">{item.avatarName} · {Object.keys(item.values).length} 件</p>
        </div>
        <button type="button" disabled={!pad?.controls.length} onClick={() => apply(item)}>適用</button>
        <button type="button" onClick={() => persist(items.filter(other => other.id !== item.id))}>削除</button>
      </div>)}
    </div>}
    <div className="row flex-wrap">
      <JsonPicker label="JSON 取込" load={text => {
        const incoming = parseOscSnapshotsJson(text)
        const existing = new Set(items.map(item => item.id))
        const added = incoming.filter(item => !existing.has(item.id))
        if (added.length) persist([...added, ...items])
        toast(added.length + ' 件を追加しました。重複 ' + (incoming.length - added.length) + ' 件')
      }} />
      <button type="button" disabled={!items.length} onClick={() =>
        void exportTextFile('osc-snapshots.json', serializeOscSnapshots(items)).catch(fail)}>JSON 書出</button>
    </div>
  </section>
}

function Parameter({ control, change }: {
  control: OscGimmickControl; change: (raw: number | boolean) => void
}) {
  const { menuLabel, paramName, address, paramType, value, optionCount } = control
  const label = menuLabel || paramName
  const [empty, setEmpty] = useState(false)
  return <div role="group" aria-label={label} className="min-w-0 border-t border-border py-2 tabular-nums">
    <div className="row flex-wrap">
      <strong className="min-w-0 flex-1 break-all">{label}</strong>
      <span className="text-muted-foreground">{paramType}</span>
      {paramType === 'Bool' && <button type="button" className="min-w-14" aria-pressed={value !== 0}
        onClick={() => change(!value)}>{value ? 'ON' : 'OFF'}</button>}
      {paramType === 'Float' && <span className="num">{value.toFixed(2)}</span>}
    </div>
    <p className="num break-all text-muted-foreground">{address}</p>
    {paramType === 'Float' && <input type="range" className="w-full scheme-dark" aria-label={label}
      min={0} max={1} step={0.01} value={value} onChange={e => change(e.target.valueAsNumber)} />}
    {paramType === 'Int' && <div className="row flex-wrap pt-2">
      {optionCount === 256 ? <>
        <button type="button" aria-label={label + ' を減らす'} disabled={!value} onClick={() => change(value - 1)}>−</button>
        <input type="number" className="num w-20" min={0} max={255} aria-label={label} value={empty ? '' : value}
          onBlur={() => setEmpty(false)}
          onChange={e => {
            const next = e.target.valueAsNumber
            setEmpty(Number.isNaN(next))
            if (Number.isFinite(next)) change(next)
          }} />
        <button type="button" aria-label={label + ' を増やす'} disabled={value === 255} onClick={() => change(value + 1)}>+</button>
      </> : optionCount > 8 && <select aria-label={label} value={value} onChange={e => change(Number(e.target.value))}>
        {Array.from({ length: optionCount }, (_, i) => <option key={i} value={i}>{i}</option>)}
      </select>}
      <div className="segmented flex-wrap">
        {Array.from({ length: optionCount <= 8 ? optionCount : 4 }, (_, i) =>
          <button type="button" key={i} aria-pressed={value === i} onClick={() => change(i)}>{i}</button>)}
      </div>
    </div>}
  </div>
}

const types = ['すべて', 'Bool', 'Int', 'Float'] as const

export function OscLiveDashboard({ avatar, send, children }: {
  avatar?: VrchatOscAvatar; send: Send; children?: ReactNode
}) {
  const pad = useAppStore(s => s.studio.oscGimmickPad)
  const [query, setQuery] = useState('')
  const [type, setType] = useState<typeof types[number]>('すべて')
  const search = query.trim().toLowerCase()
  const visible = pad?.controls.filter(c => (type === 'すべて' || type === c.paramType)
    && [c.menuLabel, c.paramName, c.address].some(text => text.toLowerCase().includes(search))) ?? []

  function load({ pad, warnings }: ReturnType<typeof buildOscPadFromVrchatAvatar>) {
    if (!pad.controls.length) return fail(Error('操作できる入力がありません。' + warnings.join('、')))
    setPad(pad)
    setQuery('')
    setType('すべて')
    toast(pad.controls.length + ' 件を読み込みました。' + warnings.join('、'))
  }
  function change(control: OscGimmickControl, raw: number | boolean) {
    if (!pad) return
    const { nextValue, payload } = buildOscControlPayload(control, raw)
    setPad({ ...pad, controls: pad.controls.map(c => c === control ? { ...c, value: nextValue } : c) })
    send(payload)
  }
  const title = pad ? 'アバターギミック ライブパッド' : 'VRChat アバター OSC'
  return <section aria-label={title} className="stack min-w-0 rounded-lg border border-border p-3"
    onKeyDown={e => {
      if (e.key === 'Enter' && !e.ctrlKey && e.target instanceof HTMLInputElement && !e.nativeEvent.isComposing)
        e.preventDefault()
    }}>
    <h2>{title}</h2>
    <div className="row flex-wrap">
      <JsonPicker label="アバター JSON 読込" maxBytes={MAX_AVATAR_JSON_BYTES}
        load={text => load(parseVrchatOscAvatarJson(text))} />
      <button type="button" onClick={() => load(parseVrchatOscAvatarJson(SAMPLE_VRCHAT_OSC_AVATAR_JSON))}>サンプルアバター読込</button>
    </div>
    {children}
    {avatar && <button type="button" onClick={() => load(buildOscPadFromVrchatAvatar(avatar))}>ライブパッドへ読込</button>}
    {pad && <>
      <div className="row">
        <strong className="min-w-0 flex-1 break-all">{pad.avatarName}</strong>
        <span className="num rounded border border-border px-2 tabular-nums">{visible.length} / {pad.controls.length} 件</span>
      </div>
      <input type="search" aria-label="パラメータ検索" placeholder="名前・アドレスで検索" value={query}
        onChange={e => setQuery(e.target.value)} />
      <div className="segmented max-w-full flex-wrap" role="group" aria-label="パラメータ型">
        {types.map(t => <button key={t} type="button" aria-pressed={type === t} onClick={() => setType(t)}>{t}</button>)}
      </div>
      <div className="max-h-96 overflow-auto">
        {visible.map(c => <Parameter key={c.id} control={c} change={raw => change(c, raw)} />)}
        {!visible.length && <p role="status">一致するパラメータはありません。</p>}
      </div>
      <div className="row flex-wrap">
        <button type="button" title="初期値へ全リセット" disabled={!pad.controls.length} onClick={() => {
          const result = buildResetAllPayloads(pad)
          setPad(result.pad)
          result.payloads.forEach(send)
        }}>初期値に戻す</button>
        <button type="button" onClick={() => setPad()}>クリア</button>
      </div>
    </>}
    <Snapshots pad={pad} send={send} />
  </section>
}
