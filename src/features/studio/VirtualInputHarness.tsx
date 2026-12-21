import { useEffect, useState } from 'react'
import { StatusIndicator } from '@/components/instruments/StatusIndicator'
import { InlineError } from '@/components/ui/InlineError'
import { toast } from '@/components/ui/common'
import { errorMessage } from '@/core/display'
import {
  argsOf, buildVmcBundle, buildVrchatInputMessages, neutralInput, scenarios,
  exportOscRecordingToJson, exportOscRecordingToCsv, type ScenarioId, type VirtualInputState,
} from '@/core/virtualInput'
import {
  exportTextFile, getPlatformCapabilities, oscGetMockRules, oscSendBundle, oscSetMockRules,
  replayOscRecording, type OscMockRule,
} from '@/lib/tauriBridge'
import { useAppStore } from '@/store/useAppStore'
import { startScenarioPlayback } from './scenarioPlayback'
import { sampleOsc } from './OscMonitor'

function ManualInput({ state, change, vmc }: {
  state: VirtualInputState; change: (state: VirtualInputState) => void; vmc: boolean
}) {
  function slider(label: string, value: number, min: number, max: number, update: (s: VirtualInputState, n: number) => void) {
    return <label className="row" key={label}>
      <span className="w-20">{label}</span>
      <input type="range" className="flex-1 min-w-0 h-8" min={min} max={max} step={max === 180 ? 1 : 0.01}
        value={value} onChange={e => {
          const next = structuredClone(state)
          update(next, e.target.valueAsNumber)
          change(next)
        }} />
      <span aria-hidden className="num w-14 text-right">{value.toFixed(max === 180 ? 0 : 2)}</span>
    </label>
  }
  const names = { head: 'HMD', waist: '腰', leftHand: '左手', rightHand: '右手' }
  return <>
    <div className="spread"><h3>手動入力</h3><button onClick={() => change(neutralInput())}>初期値に戻す</button></div>
    {(Object.keys(names) as (keyof typeof names)[]).map(key => {
      const hand = key === 'leftHand' || key === 'rightHand' ? state[key] : null
      if (!vmc && !hand) return null
      return <fieldset key={key} className="border-t pt-2">
        <legend className="pr-2">{names[key]}{vmc ? ' · 位置 (m) / 回転 (°)' : ' コントローラ'}</legend>
        {vmc && (['pos', 'rotDeg'] as const).map(prop => {
          const limit = prop === 'pos' ? 3 : 180
          return ['X', 'Y', 'Z'].map((axis, i) => slider((prop === 'pos' ? '位置 ' : '回転 ') + axis,
            state[key][prop][i], -limit, limit, (s, n) => { s[key][prop][i] = n }))
        })}
        {!vmc && hand && (key === 'leftHand' || key === 'rightHand') && <>
          {(['trigger', 'grip', 'thumbX', 'thumbY'] as const).map(prop =>
            slider(prop, hand[prop], prop.startsWith('thumb') ? -1 : 0, 1, (s, n) => { s[key][prop] = n }))}
          <label className="row"><input type="checkbox" checked={hand.primaryButton}
            onChange={e => change({ ...state, [key]: { ...hand, primaryButton: e.target.checked } })} />メインボタン</label>
        </>}
      </fieldset>
    })}
    <fieldset className="border-t pt-2"><legend className="pr-2">表情</legend>
      {Object.entries(state.blendShapes).map(([name, value]) =>
        slider(name, value, 0, 1, (s, n) => { s.blendShapes[name] = n }))}
    </fieldset>
  </>
}

function MockRules() {
  const listening = useAppStore(s => s.oscListening)
  const [rules, setRules] = useState<OscMockRule[]>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    void oscGetMockRules().then(setRules, () => setError('ルールを取得できませんでした。タブを開き直してください。'))
  }, [])
  async function save(next: OscMockRule[]) {
    setBusy(true)
    setError('')
    try {
      await oscSetMockRules(next)
      setRules(next)
    } catch (e) {
      setError(errorMessage(e, 'ルールを保存できません。アドレスと返信引数を確認してください'))
    } finally { setBusy(false) }
  }
  return <section className="stack border-t pt-4">
    <div className="spread flex-wrap"><h3>モック自動応答</h3>
      <StatusIndicator tone={listening ? 'ok' : 'off'}>{listening ? '待受中' : '待受停止中'}</StatusIndicator>
    </div>
    <p>OSC テスターで待受を開始すると、タブを離れても応答します。末尾の * で前方一致。各ルールは毎秒最大 20 回です。</p>
    {error && <InlineError message={error} label="閉じる" retry={() => setError('')} />}
    {rules?.map(rule => <div key={rule.id} className="row flex-wrap">
      <label className="row flex-1 break-all"><input type="checkbox" checked={rule.enabled} disabled={busy}
        onChange={() => void save(rules.map(r => r === rule ? { ...r, enabled: !r.enabled } : r))} />
        <span className="num">{rule.matchAddress} → {rule.replyHost}:{rule.replyPort} {rule.replyAddress} {JSON.stringify(rule.replyArgs.map(a => a.value))}</span>
      </label>
      <button disabled={busy} aria-label={rule.matchAddress + ' を削除'} onClick={() => void save(rules.filter(r => r !== rule))}>削除</button>
    </div>)}
    <form onSubmit={e => {
      e.preventDefault()
      if (!rules) return
      const fields = new FormData(e.currentTarget)
      try {
        void save([...rules, {
          id: crypto.randomUUID(), enabled: true, matchAddress: String(fields.get('match')),
          replyAddress: String(fields.get('reply')), replyPort: Number(fields.get('port')), replyHost: '127.0.0.1',
          replyArgs: argsOf(String(fields.get('args'))),
        }])
      } catch (e) { setError(errorMessage(e)) }
    }}>
      <fieldset className="stack" disabled={!rules || busy || rules.length >= 64}>
        <div className="row flex-wrap">
          <label className="field flex-1">受信アドレス<input name="match" pattern="/.*" required defaultValue="/ping" /></label>
          <label className="field flex-1">返信アドレス<input name="reply" pattern="/.*" required defaultValue="/pong" /></label>
        </div>
        <div className="row flex-wrap">
          <label className="field flex-1">返信引数 (JSON)<input name="args" required defaultValue="[true]" /></label>
          <label className="field">127.0.0.1 返信ポート<input name="port" required type="number" min={1} max={65535} defaultValue={9000} /></label>
          <button className="self-end">ルールを追加 ({rules?.length ?? 0}/64)</button>
        </div>
      </fieldset>
    </form>
  </section>
}

function RecordingExport({ desktop }: { desktop: boolean }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function download(format: 'json' | 'csv') {
    setBusy(true)
    setError('')
    try {
      const packets = desktop ? await replayOscRecording() : sampleOsc.map(({ at, address, args }) => ({
        offsetUs: at * 1000, messages: [{ timestamp_ms: at, address, args, source: '同梱サンプル' }],
      }))
      if (!packets.length) throw Error('OSC テスターで録画してから保存してください')
      const content = format === 'json' ? exportOscRecordingToJson(packets) : exportOscRecordingToCsv(packets)
      if (await exportTextFile((desktop ? 'osc-recording.' : 'osc-sample.') + format, content)) toast('OSC データを保存しました')
    } catch (e) { setError(errorMessage(e, '保存できません。録画が停止しているか確認してください')) }
    finally { setBusy(false) }
  }
  return <section className="stack border-t pt-4">
    <div className="row flex-wrap"><h3 className="flex-1">{desktop ? 'OSC 録画' : 'OSC 同梱サンプル'}</h3>
      <button disabled={busy} onClick={() => void download('json')}>JSON 保存</button>
      <button disabled={busy} onClick={() => void download('csv')}>CSV 保存</button>
    </div>
    {error && <InlineError message={error} label="閉じる" retry={() => setError('')} />}
  </section>
}

// Studio tab changes unmount the harness while its final UDP send may still be pending.
let pendingPlaybackStop: Promise<void> | undefined

export function VirtualInputHarness() {
  const desktop = getPlatformCapabilities().oscUdp
  const [vmc, setVmc] = useState(true)
  const [host, setHost] = useState('127.0.0.1')
  const [port, setPort] = useState('39539')
  const [manual, setManual] = useState(neutralInput)
  const [scenario, setScenario] = useState<ScenarioId>('nod')
  const [hz, setHz] = useState(30)
  const [playing, setPlaying] = useState(false)
  const [sending, setSending] = useState(false)
  const [frame, setFrame] = useState(neutralInput)
  const [error, setError] = useState('')
  const build = vmc ? buildVmcBundle : buildVrchatInputMessages
  const messages = build(playing ? frame : manual)
  const valid = !!host.trim() && /^\d+$/.test(port) && +port > 0 && +port <= 65535

  useEffect(() => {
    if (!playing) return
    let active = true
    let stop: (() => Promise<void>) | undefined

    function start() {
      if (!active) return
      stop = startScenarioPlayback(scenario, hz, async current => {
        if (active) setFrame(current)
        if (desktop) await oscSendBundle(host.trim(), +port, build(current))
      }, e => {
        if (!active) return
        setPlaying(false)
        setError(errorMessage(e, '送信に失敗しました。送信先を確認してください'))
      })
    }

    if (pendingPlaybackStop) void pendingPlaybackStop.then(start)
    else start()

    return () => {
      active = false
      if (!stop) return
      const done = stop()
      pendingPlaybackStop = done
      void done.then(() => {
        if (pendingPlaybackStop === done) pendingPlaybackStop = undefined
      })
    }
  }, [playing, scenario, hz, desktop, build, host, port])

  async function send() {
    setSending(true)
    setError('')
    try {
      await pendingPlaybackStop
      await oscSendBundle(host.trim(), +port, messages)
      toast('OSC バンドルを送信しました')
    } catch (e) { setError(errorMessage(e, '送信に失敗しました。送信先を確認してください')) }
    finally { setSending(false) }
  }

  return <div className="split">
    <div className="panel scroll pad">
      <div className="stack">
        {!desktop && <p className="text-warning">UDP 送信とモック応答はデスクトップ版で利用できます。</p>}
        <fieldset className="stack" disabled={playing || sending}>
          <label className="field">プロトコル<select value={vmc ? 'vmc' : 'vrchat'} onChange={e => {
            const next = e.target.value === 'vmc'
            setVmc(next)
            setPort(next ? '39539' : '9000')
            setScenario(next ? 'nod' : 'trigger-burst')
            setError('')
          }}>
            <option value="vmc">VMC (39539)</option><option value="vrchat">VRChat OSC (9000)</option>
          </select></label>
          <div className="row">
            <label className="field flex-1">送信先ホスト<input required value={host} onChange={e => setHost(e.target.value)} /></label>
            <label className="field w-24">ポート<input type="number" min={1} max={65535} required value={port} onChange={e => setPort(e.target.value)} /></label>
          </div>
          {!valid && <p role="alert">ホスト名と 1〜65535 のポート番号を入力してください。</p>}
          <div className="row">
            <label className="field flex-1">シナリオ<select value={scenario} onChange={e => setScenario(e.target.value as ScenarioId)}>
              {Object.entries(scenarios).map(([id, label]) =>
                <option key={id} value={id} disabled={vmc ? id === 'trigger-burst' : id === 'nod' || id === 'wave'}>{label}</option>)}
            </select></label>
            <label className="field w-24">レート<select value={hz} onChange={e => setHz(+e.target.value)}>
              {[15, 30, 60].map(rate => <option key={rate} value={rate}>{rate} Hz</option>)}
            </select></label>
          </div>
        </fieldset>
        <p className="text-muted-foreground">{vmc ? 'トリガー・グリップ連打は VRChat OSC で再生できます。' : '頷きと右手振りは VMC で再生できます。'}</p>
        <div className="row">
          <button className="primary flex-1" disabled={sending || (desktop && !valid)}
            onClick={() => { setError(''); setPlaying(!playing) }}>{playing ? '停止' : desktop ? 'ループ送信' : 'ループ再生'}</button>
          <button disabled={!desktop || playing || sending || !valid} onClick={() => void send()}>1 回送信</button>
        </div>
        {error && <InlineError message={error} label="閉じる" retry={() => setError('')} />}
        <fieldset className="stack border-t pt-4" disabled={playing || sending}>
          <ManualInput state={manual} change={setManual} vmc={vmc} />
        </fieldset>
      </div>
    </div>
    <div className="panel scroll pad">
      <div className="stack">
        <div className="spread flex-wrap"><h3>送信プレビュー · {messages.length} 件</h3>
          <span role="status"><StatusIndicator tone={playing ? 'ok' : 'off'}>
            {playing ? scenarios[scenario] + (desktop ? ' 送信中' : ' 再生中') : '手動入力'}
          </StatusIndicator></span>
        </div>
        <table className="num table-fixed">
          <thead><tr><th>OSC アドレス</th><th>引数</th></tr></thead>
          <tbody>{messages.map(({ address, args }, i) => <tr key={i}>
            <td className="break-all">{address}</td>
            <td className="break-all">{args.map(a => typeof a.value === 'number' ? a.value.toFixed(3) : JSON.stringify(a.value)).join('  ') || 'なし'}</td>
          </tr>)}</tbody>
        </table>
        <RecordingExport desktop={desktop} />
        {desktop && <MockRules />}
      </div>
    </div>
  </div>
}
