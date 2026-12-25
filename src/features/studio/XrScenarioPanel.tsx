import { useEffect, useState } from 'react'
import { Copy, Download, Pause, Play, Save } from 'lucide-react'
import { StatusIndicator } from '@/components/instruments/StatusIndicator'
import { fail, toast } from '@/components/ui/common'
import { REFRESH_RATES } from '@/core/optics'
import {
  createScenarioStep, generateReplayFiles, parseScenarioJson, sortScenarioSteps, validateScenario,
  XR_SCENARIO_PRESETS, type ScenarioStep, type ScenarioTrackKind, type XrScenario,
} from '@/core/xrScenarioBuilder'
import { exportProjectZip, exportTextFile } from '@/lib/tauriBridge'
import { CodeHighlight } from './CodeHighlight'

const tracks = { 'pose-6dof': '6DoF', 'hand-gesture': 'Hand', 'osc-event': 'OSC', 'assert-budget': 'Assert' }
const kinds = Object.keys(tracks) as ScenarioTrackKind[]

function NumberField({ label, value, change }: { label: string; value: number; change: (n: number) => void }) {
  const [draft, setDraft] = useState<string>()
  return <label className="field min-w-0">{label}
    <input className="num w-full" type="number" step="any" value={draft ?? value}
      onChange={e => {
        setDraft(e.target.value)
        if (Number.isFinite(e.target.valueAsNumber)) change(e.target.valueAsNumber)
      }} onBlur={() => setDraft(undefined)} />
  </label>
}

function PayloadEditor({ step, change }: { step: ScenarioStep; change: (step: ScenarioStep) => void }) {
  switch (step.kind) {
    case 'pose-6dof':
      return <div className="grid grid-cols-2 gap-2">
        {(['x', 'y', 'z', 'pitch', 'yaw', 'roll'] as const).map(key =>
          <NumberField key={key} label={key + (key.length === 1 ? ' (m)' : ' (°)')} value={step.payload[key]}
            change={n => change({ ...step, payload: { ...step.payload, [key]: n } })} />)}
      </div>
    case 'hand-gesture':
      return <>
        <label className="field">手
          <select value={step.payload.hand} onChange={e => change({ ...step, payload: {
            ...step.payload, hand: e.target.value === 'left' ? 'left' : 'right',
          } })}>
            <option value="left">左手</option><option value="right">右手</option>
          </select>
        </label>
        <label className="field">ジェスチャー
          <input value={step.payload.gesture} onChange={e => change({ ...step, payload: { ...step.payload, gesture: e.target.value } })} />
        </label>
        <NumberField label="信頼度 (0〜1)" value={step.payload.confidence}
          change={confidence => change({ ...step, payload: { ...step.payload, confidence } })} />
      </>
    case 'osc-event':
      return <>
        <label className="field">OSC アドレス
          <input className="num" value={step.payload.address}
            onChange={e => change({ ...step, payload: { ...step.payload, address: e.target.value } })} />
        </label>
        <NumberField label="値 (Float)" value={step.payload.value}
          change={value => change({ ...step, payload: { ...step.payload, value } })} />
      </>
    case 'assert-budget':
      return <NumberField label="GPU 上限 (ms)" value={step.payload.maxGpuMs}
        change={maxGpuMs => change({ ...step, payload: { maxGpuMs } })} />
  }
}

function Timeline({ scenario, valid }: { scenario: XrScenario; valid: boolean }) {
  const { durationMs, loop, steps } = scenario
  const [time, seek] = useState(0)
  const [playing, play] = useState(false)
  useEffect(() => {
    if (!playing) return
    let last = performance.now()
    const timer = window.setInterval(() => {
      const now = performance.now()
      const delta = now - last
      last = now
      seek(t => loop ? (t + delta) % durationMs : Math.min(durationMs, t + delta))
    }, 32)
    return () => window.clearInterval(timer)
  }, [playing, durationMs, loop])
  useEffect(() => {
    if (!valid || time >= durationMs) play(false)
  }, [valid, time, durationMs])

  const end = durationMs > 0 ? durationMs : 1
  const position = (t: number) => (100 * Math.min(1, Math.max(0, t / end))) + '%'
  const activeTime = steps.reduce((last, s) => s.atMs <= time ? Math.max(last, s.atMs) : last, -Infinity)
  const active = steps.filter(s => s.atMs === activeTime)
  return <div className="shrink-0">
    <div className="grid grid-cols-[4rem_minmax(0,1fr)] items-start">
      <div className="num text-muted-foreground">{kinds.map(k => <div className="h-8 leading-8" key={k}>{tracks[k]}</div>)}</div>
      <div className="px-2">
        <svg role="img" aria-label="XR 入力タイムライン" width="100%" height="156" className="overflow-visible">
          {kinds.map((k, i) => <g key={k} transform={`translate(0 ${16 + i * 32})`}>
            <line x2="100%" stroke="var(--color-border-strong)" />
            {steps.filter(s => s.kind === k).map(s => <circle key={s.id} cx={position(s.atMs)}
              r={s.atMs === activeTime ? 7 : 4} fill={s.atMs === activeTime ? 'var(--color-accent)' : 'currentColor'}>
              <title>{`${s.atMs} ms · ${s.label}`}</title>
            </circle>)}
          </g>)}
          <line x1={position(time)} x2={position(time)} y2="128" stroke="var(--color-accent)" strokeWidth="2" />
          {durationMs > 0 && [0, 0.5, 1].map(fraction => {
            const x = fraction * 100 + '%'
            return <g key={fraction}>
              <line x1={x} x2={x} y1="128" y2="134" className="stroke-border-strong" />
              <text x={x} y="150" className="num fill-muted-foreground" fontSize="12"
                textAnchor={fraction === 0 ? 'start' : fraction === 1 ? 'end' : 'middle'}>
                {`${durationMs * fraction} ms`}
              </text>
            </g>
          })}
        </svg>
      </div>
      <span className="num self-center">ms</span>
      <input className="w-full" type="range" aria-label="再生位置 (ms)" min={0} max={end}
        step="any" value={time} onChange={e => { play(false); seek(e.target.valueAsNumber) }} />
    </div>
    <div className="row flex-wrap mt-2">
      <button disabled={!valid} onClick={() => {
        if (time >= end) seek(0)
        play(!playing)
      }}>{playing ? <><Pause />一時停止</> : <><Play />再生</>}</button>
      <span className="num">{Math.round(time)} / {durationMs} ms</span>
      <span className="break-all">{active.map(s => tracks[s.kind] + ' · ' + s.label).join(' / ') || '待機中'}</span>
    </div>
  </div>
}

export function XrScenarioPanel() {
  const [scenario, setScenario] = useState(XR_SCENARIO_PRESETS[0])
  const [selected, select] = useState(scenario.steps[0]?.id)
  const [kind, setKind] = useState<ScenarioTrackKind>('pose-6dof')
  const [json, setJson] = useState('')
  const [problem, setProblem] = useState('')
  const [index, setIndex] = useState(0)
  const [busy, setBusy] = useState(false)
  const [revision, reset] = useState(0)
  const { steps } = scenario
  const current = steps.find(s => s.id === selected)
  const { valid, stats, errors, warnings } = validateScenario(scenario)
  const files = generateReplayFiles(scenario)
  const file = files[index]
  const update = (patch: Partial<XrScenario>) => setScenario({ ...scenario, ...patch })
  const edit = (step: ScenarioStep) => update({ steps: steps.map(s => s.id === selected ? step : s) })

  function load(next: XrScenario) {
    setScenario(next)
    select(next.steps[0]?.id)
    reset(revision + 1)
    setProblem('')
  }

  async function output(action: 'copy' | 'save' | 'zip') {
    if (busy || !valid) return
    setBusy(true)
    try {
      if (action === 'copy') {
        await navigator.clipboard.writeText(file.content)
        toast(file.filename + ' をコピーしました')
        return
      }
      const zip = action === 'zip'
      const result = zip
        ? await exportProjectZip(files[0].filename.split('.')[0], files.map(f => ({ relativePath: f.filename, content: f.content })))
        : await exportTextFile(file.filename, file.content)
      if (result) toast(zip ? '3 ファイルを ZIP に保存しました' : file.filename + ' を保存しました')
    } catch (error) {
      fail(error)
    } finally {
      setBusy(false)
    }
  }

  return <div className="split studio-code">
    <aside className="panel scroll pad">
      <div className="stack">
        <label className="field">プリセット
          <select value={XR_SCENARIO_PRESETS.indexOf(scenario)} onChange={e => load(XR_SCENARIO_PRESETS[+e.target.value])}>
            <option disabled value={-1}>カスタム</option>
            {XR_SCENARIO_PRESETS.map((p, i) => <option key={p.name} value={i}>{p.name}</option>)}
          </select>
        </label>
        <label className="field">シナリオ名
          <input value={scenario.name} aria-invalid={!scenario.name.trim()} onChange={e => update({ name: e.target.value })} />
        </label>
        <label className="field">説明
          <textarea value={scenario.description} onChange={e => update({ description: e.target.value })} />
        </label>
        <div className="grid grid-cols-2 gap-2">
          <label className="field">目標 Hz
            <select className="num" value={scenario.targetHz} onChange={e => update({ targetHz: +e.target.value as XrScenario['targetHz'] })}>
              {REFRESH_RATES.map(hz => <option key={hz}>{hz}</option>)}
            </select>
          </label>
          <NumberField label="時間 (ms)" value={scenario.durationMs} change={durationMs => update({ durationMs })} />
        </div>
        <label className="row"><input type="checkbox" checked={scenario.loop} onChange={e => update({ loop: e.target.checked })} />ループ再生</label>
        <div className="spread border-t pt-3">
          <h3>ステップ</h3>
          <button disabled={steps.length < 2} onClick={() => update({ steps: sortScenarioSteps(steps) })}>時刻順</button>
        </div>
        <div className="max-h-56 overflow-auto">
          {!steps.length && <p>ステップを追加してください</p>}
          {steps.map(s => <button key={s.id} className="list flex-col items-start gap-1" aria-current={s === current} onClick={() => select(s.id)}>
            <span className="flex items-center gap-2 whitespace-nowrap">
              <span className="num">{s.atMs} ms</span>
              <span className="rounded-chip border border-border-strong px-1.5 text-[12px]">{tracks[s.kind]}</span>
            </span>
            <span className="w-full text-pretty">{s.label}</span>
          </button>)}
        </div>
        <div className="row flex-wrap">
          <select aria-label="追加トラック" value={kind} onChange={e => setKind(e.target.value as ScenarioTrackKind)}>
            {kinds.map(k => <option key={k} value={k}>{tracks[k]}</option>)}
          </select>
          <button onClick={() => {
            const step = createScenarioStep(kind, crypto.randomUUID(), current?.atMs ?? 0)
            update({ steps: [...steps, step] })
            select(step.id)
          }}>追加</button>
        </div>
        {current && <fieldset key={current.id} className="stack min-w-0">
          <legend>{tracks[current.kind]} の編集</legend>
          <label className="field">ラベル
            <input value={current.label} onChange={e => edit({ ...current, label: e.target.value })} />
          </label>
          <NumberField label="時刻 (ms)" value={current.atMs} change={atMs => edit({ ...current, atMs })} />
          <PayloadEditor step={current} change={edit} />
          <button onClick={() => {
            const rest = steps.filter(s => s !== current)
            update({ steps: rest })
            select(rest[0]?.id)
          }}>ステップを削除</button>
        </fieldset>}
        <label className="field border-t pt-3">JSON インポート
          <textarea className="num" spellCheck={false} value={json} aria-invalid={!!problem}
            onChange={e => { setJson(e.target.value); setProblem('') }} />
        </label>
        {problem && <p className="text-destructive" role="alert">{problem}</p>}
        <button disabled={!json.trim()} onClick={() => {
          const result = parseScenarioJson(json)
          if (!result.ok) return setProblem(result.errors.join(' · '))
          load(result.scenario)
          toast('JSON を適用しました')
        }}>JSON を適用</button>
      </div>
    </aside>
    <section className="panel column gap-3 p-4 overflow-auto xr-ci-output">
      <div className="spread flex-wrap" role="status">
        <h2>タイムライン</h2>
        <StatusIndicator tone={!valid ? 'error' : warnings.length ? 'warn' : 'ok'}>
          {valid ? warnings.length ? '警告あり' : '検証済み' : '要修正'}
        </StatusIndicator>
        <span className="num">{stats.stepCount} ステップ · {stats.totalFrames} frames</span>
      </div>
      {errors.map(msg => <p key={msg} role="alert" className="text-destructive">{msg}</p>)}
      {warnings.map(msg => <p key={msg} className="text-warning">{msg}</p>)}
      <Timeline key={revision + '/' + scenario.durationMs} scenario={scenario} valid={valid && !!steps.length} />
      <div className="row flex-wrap border-t pt-3" role="group" aria-label="生成ファイル">
        {['JSON', 'Node.js', 'Unity C#'].map((label, i) => <button key={label} aria-pressed={index === i}
          onClick={() => setIndex(i)}>{label}</button>)}
      </div>
      <h3 className="num break-all">{file.filename}</h3>
      <CodeHighlight key={index} code={file.content} language={file.language} label={file.filename} />
      <div className="actions flex-wrap">
        {busy && <span role="status">処理中</span>}
        <button disabled={busy || !valid} onClick={() => void output('copy')}><Copy />コピー</button>
        <button disabled={busy || !valid} onClick={() => void output('save')}><Save />ファイル保存</button>
        <button disabled={busy || !valid} className="primary" onClick={() => void output('zip')}><Download />ZIP 保存</button>
      </div>
    </section>
  </div>
}
