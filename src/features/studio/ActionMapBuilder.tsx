import { useMemo, useRef, useState } from 'react'
import { Copy, Download, Plus, Trash2 } from 'lucide-react'
import { StatusIndicator } from '@/components/instruments/StatusIndicator'
import { app, fail, toast } from '@/components/ui/common'
import {
  actionTypes, diagnoseActionMap, engines, generateActionMapExport, presets, profileIds, profiles, slots,
  type Action, type ActionType, type Engine, type Hand, type PresetId, type Slot,
} from '@/core/actionMap'
import { safeName } from '@/core/safeName'
import { exportTextFile } from '@/lib/tauriBridge'
import { useAppStore, type StudioSession } from '@/store/useAppStore'
import { CodeHighlight } from './CodeHighlight'

type Draft = NonNullable<StudioSession['actionMap']>
const initial: Draft = {
  preset: 'locomotion-grab', drafts: {}, selected: 0, targets: profileIds, engine: 'unity', name: 'Gameplay',
}
const hands = { left: '左手', right: '右手' }
const notes = {
  unity: '振動出力には XR コントローラーのハプティクス API を使います。',
  godot: '選択した機種のバインディングを出力します。代替のない入力は省きます。',
  unreal: '既存の DefaultInput.ini に追記し、コメントに沿って Input Action と Mapping Context を作成してください。',
  webxr: 'トラックパッドでは第2引数を true にします。A / B / X / Y は機種依存で、メニューは取得できません。',
}

function Controller({ hand, action }: { hand: Hand; action: Action }) {
  const active = action.hand === hand ? action.slot : undefined
  const left = hand === 'left'
  const part = (slot: Slot) => active === slot
    ? { stroke: 'var(--color-accent)', strokeWidth: 4, fill: 'var(--color-accent)' }
    : { stroke: 'var(--color-muted-foreground)', strokeWidth: 1.5, fill: 'var(--color-surface-0)' }
  return <svg viewBox="0 0 134 184" className="w-full max-w-36" aria-hidden="true">
    <g transform={left ? undefined : 'translate(134 0) scale(-1 1)'} strokeLinejoin="round">
      <path d="M64 26V5M57 12L64 5L71 12" {...part('aim_pose')} fill="none" />
      <rect x="40" y="22" width="48" height="20" rx="9" {...part('trigger')} />
      <rect x="84" y="96" width="15" height="35" rx="7" {...part('grip')} />
      <path d="M23 75C12 19 109 12 110 71Q111 87 92 103L77 159Q70 180 48 170Q38 166 38 153L36 107Z"
        {...part('grip_pose')} fill="var(--color-surface-3)" />
      <circle cx="48" cy="63" r="16" {...part('thumbstick')} />
      <circle cx="48" cy="63" r="9" {...part('thumbstick_click')} />
      <circle cx="78" cy="52" r="9" {...part('secondary_button')} />
      <circle cx="90" cy="77" r="9" {...part('primary_button')} />
      <rect x="54" y="88" width="16" height="8" rx="4" {...part('menu')} />
      <path d="M46 135L51 135L55 124L61 143L66 132L72 132" {...part('haptic')} fill="none" />
    </g>
    {(['primary_button', 'secondary_button'] as const).map((slot, i) =>
      <text key={slot} x={left ? 90 - i * 12 : 44 + i * 12} y={81 - i * 25} textAnchor="middle"
        className={active === slot ? 'fill-on-accent text-xs' : 'fill-foreground text-xs'}>{(left ? 'XY' : 'AB')[i]}</text>)}
  </svg>
}

export function ActionMapBuilder() {
  const draft = useAppStore(s => s.studio.actionMap) ?? initial
  const { drafts, preset, selected, targets, engine, name } = draft
  const actions = drafts[preset] ?? presets[preset].actions
  const action = actions[selected]
  const issues = diagnoseActionMap(actions, targets)
  const file = useMemo(() => generateActionMapExport(actions, engine, name, targets), [actions, engine, name, targets])
  const [busy, setBusy] = useState(false)
  const addButton = useRef<HTMLButtonElement>(null)
  const nameInput = useRef<HTMLInputElement>(null)
  const update = (changes: Partial<Draft>) => app().setStudio({ actionMap: { ...draft, ...changes } })
  const replace = (list: Action[], index: number) =>
    update({ drafts: { ...drafts, [preset]: list }, selected: index })
  const edit = (changes: Partial<Action>) =>
    replace(actions.map((item, i) => i === selected ? { ...item, ...changes } : item), selected)
  function add() {
    const names = new Set(actions.map(item => safeName(item.name).toLowerCase()))
    let n = actions.length + 1
    while (names.has('action' + n)) n++
    replace([...actions, { name: 'Action' + n, hand: 'right', slot: 'trigger', type: 'Float' }], actions.length)
    requestAnimationFrame(() => nameInput.current?.select())
  }
  function remove() {
    const list = actions.filter((_, i) => i !== selected)
    replace(list, Math.max(0, Math.min(selected, list.length - 1)))
    if (list.length) nameInput.current?.focus()
    else addButton.current?.focus()
  }
  async function output(copy: boolean) {
    if (busy) return
    setBusy(true)
    try {
      if (copy) {
        await navigator.clipboard.writeText(file.content)
        toast('コピーしました')
      } else {
        const path = await exportTextFile(file.filename, file.content)
        if (path) toast(path)
      }
    } catch (error) { fail(error) }
    finally { setBusy(false) }
  }
  const blocked = busy || !actions.length || !targets.length || issues.some(i => i.kind === 'type' || i.kind === 'name')
  return <div className="split studio-code">
    <aside className="panel scroll p-3">
      <div className="stack">
        <label className="field">プリセット
          <select value={preset} onChange={e => update({ preset: e.target.value as PresetId, selected: 0 })}>
            {Object.entries(presets).map(([id, p]) => <option key={id} value={id}>{p.label}</option>)}
          </select>
        </label>
        <label className="field">マップ名
          <input value={name} maxLength={96} onChange={e => update({ name: e.target.value })} />
          {name !== safeName(name) && <small className="break-all">出力名 {safeName(name)}</small>}
        </label>
        <fieldset>
          <legend>対象コントローラー</legend>
          {profileIds.map(id => <label key={id} className="row min-h-11">
            <input type="checkbox" checked={targets.includes(id)} onChange={e => update({
              targets: e.target.checked ? [...targets, id] : targets.filter(t => t !== id),
            })} />{profiles[id].name}
          </label>)}
        </fieldset>
        <div className="border-t pt-3">
          <div className="spread mb-2"><h3>アクション ({actions.length})</h3>
            <button ref={addButton} onClick={add}><Plus />追加</button>
          </div>
          {actions.map((item, i) => <button key={i} className="list" aria-current={selected === i || undefined}
            onClick={() => update({ selected: i })}>
            <span><span className="num">{item.name || '未入力'}</span>
              <small className="block">{hands[item.hand]} · {slots[item.slot].label}</small>
            </span>
          </button>)}
        </div>
      </div>
    </aside>
    <section className="panel scroll p-4">
      <div className="stack">
        {action ? <div className="flex flex-wrap items-center gap-4">
          <figure className="flex-1 min-w-48">
            <div className="flex justify-center">
              <Controller hand="left" action={action} /><Controller hand="right" action={action} />
            </div>
            <figcaption className="text-center text-accent">{hands[action.hand]} · {slots[action.slot].label}</figcaption>
          </figure>
          <div className="grid flex-1 min-w-56 gap-3">
            <div className="spread">
              <h3 className="wrap-anywhere">{action.name || '未入力のアクション'}</h3>
              <button className="destructive" onClick={remove}><Trash2 />削除</button>
            </div>
            <label className="field">アクション名
              <input ref={nameInput} className="num" value={action.name} maxLength={64}
                aria-invalid={issues.some(i => i.index === selected && i.kind === 'name')}
                aria-describedby="map-diagnostics" onChange={e => edit({ name: e.target.value })} />
              {action.name !== safeName(action.name) && <small className="break-all">出力名 {safeName(action.name)}</small>}
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="field">手
                <select value={action.hand} onChange={e => edit({ hand: e.target.value as Hand })}>
                  <option value="left">左手</option><option value="right">右手</option>
                </select>
              </label>
              <label className="field">型
                <select value={action.type} onChange={e => edit({ type: e.target.value as ActionType })}
                  aria-invalid={issues.some(i => i.index === selected && i.kind === 'type')} aria-describedby="map-diagnostics">
                  {actionTypes.map(type => <option key={type}>{type}</option>)}
                </select>
              </label>
            </div>
            <label className="field">入力スロット
              <select value={action.slot} onChange={e => edit({ slot: e.target.value as Slot })}>
                {Object.entries(slots).map(([id, s]) => <option key={id} value={id}>{s.label}</option>)}
              </select>
            </label>
          </div>
        </div> : <p>「追加」で最初のアクションを作成してください。</p>}
        <section id="map-diagnostics" className="border-y py-3">
          <div className="spread flex-wrap"><h3>互換性診断</h3>
            <span aria-live="polite" aria-atomic="true">
              {!targets.length ? <StatusIndicator tone="off">対象を選択してください</StatusIndicator>
                : !action ? <StatusIndicator tone="off">未設定</StatusIndicator>
                : issues.length ? <StatusIndicator tone="warn">警告 {issues.length} 件</StatusIndicator>
                : <StatusIndicator tone="ok">問題なし</StatusIndicator>}
            </span>
          </div>
          <ul className="break-words">
            {issues.map(({ index, message }, i) => <li key={i} className="mt-2">
              <button className="num max-w-full whitespace-normal break-all" onClick={() => {
                update({ selected: index })
                nameInput.current?.focus()
              }}>{actions[index].name || '未入力'}</button> {message}
            </li>)}
          </ul>
        </section>
        <div className="spread flex-wrap">
          <label className="row">出力先
            <select value={engine} onChange={e => update({ engine: e.target.value as Engine })}>
              {Object.entries(engines).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
          </label>
          <div className="actions">
            {busy && <span role="status">処理中</span>}
            <button disabled={blocked} onClick={() => void output(true)}><Copy />コピー</button>
            <button className="primary" disabled={blocked} onClick={() => void output(false)}><Download />ファイル保存</button>
          </div>
        </div>
        <p className="text-muted-foreground">{notes[engine]}</p>
        <h3 className="num break-all">{file.filename}</h3>
        <div className="column h-80 max-h-[40vh] shrink-0 mb-2">
          <CodeHighlight key={engine} code={file.content} language={file.language} label={file.filename} />
        </div>
      </div>
    </section>
  </div>
}
