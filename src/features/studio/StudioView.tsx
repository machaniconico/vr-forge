import { buildOscControlPayload, buildResetAllPayloads, type OscGimmickPad, type OscGimmickPayload } from '@/core/vrchatOscPad'
import { argsOf } from '@/core/virtualInput'
import { VirtualInputHarness } from './VirtualInputHarness'
import { SensoryLabPanel } from './SensoryLabPanel'
import { HandTrackingLab } from './HandTrackingLab'
import { ActionMapBuilder } from './ActionMapBuilder'
import { VrchatAssetStudioPanel } from './VrchatAssetStudioPanel'
import { XrCiBuilderPanel } from './XrCiBuilderPanel'
import { XrScenarioPanel } from './XrScenarioPanel'
import { ScaffoldBuilder } from './ScaffoldBuilder'
import { errorMessage } from '@/core/display'
import { useEffect, useRef, useState } from 'react'
import { TriangleAlert, Bot, Save, Copy, Undo2 } from 'lucide-react'
import { useAppStore } from '@/store/useAppStore'
import { Tabs, Modal, app, artifact, hub, toast, fail } from '@/components/ui/common'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { receiveOscMessages } from '@/components/ui/toggleOsc'
import { GENERATOR_LABELS } from '@/data/catalog'
import { LISTEN_PORT_ERROR, LISTEN_PORT_MAX, LISTEN_PORT_MIN, parseListenPort } from '@/core/oscPort'
import { generateCode, generatorGuides, GENERATOR_IDS, type GeneratorId, type GeneratorOptions } from '@/core/generators'
import {
  oscSend, oscStartListener, oscStopListener, exportTextFile, getPlatformCapabilities,
  getOscRecordingStatus, startOscRecording, stopOscRecording, replayOscRecording, listVrchatOscAvatars,
  pickProjectDirectory, writeProjectFiles, type ExportFile, type OscArg, type OscRecordingStatus,
  type OscReplayPacket, type VrchatOscAvatar,
} from '@/lib/tauriBridge'
import { CodeHighlight } from './CodeHighlight'
import { OscMonitor, sampleOsc } from './OscMonitor'

const presets = [
  ['Avatar', '/avatar/parameters/ForgeToggle', '[true]'],
  ['Chatbox', '/chatbox/input', '["VR Forge",true,false]'],
  ['Jump', '/input/Jump', '[1]'],
  ['Vertical', '/input/Vertical', '[0.5]'],
]
function GimmickPad({ pad, send }: { pad: OscGimmickPad; send: (payload: OscGimmickPayload) => void }) {
  function change(index: number, raw: number | boolean) {
    const { nextValue, payload } = buildOscControlPayload(pad.controls[index], raw)
    const controls = pad.controls.map((control, i) => i === index ? { ...control, value: nextValue } : control)
    app().setStudio({ oscGimmickPad: { ...pad, controls } })
    send(payload)
  }
  function reset() {
    const result = buildResetAllPayloads(pad)
    app().setStudio({ oscGimmickPad: result.pad })
    result.payloads.forEach(send)
  }
  return <section className="stack rounded-lg border border-border p-3" aria-label="アバターギミック ライブパッド">
    <header>
      <h2>アバターギミック ライブパッド</h2>
      <p className="break-words text-muted-foreground">{pad.avatarName}・<span className="whitespace-nowrap">OSC パラメータ {pad.controls.length} 件</span></p>
    </header>
    <div className="row flex-wrap">
      <button type="button" disabled={!pad.controls.length} onClick={reset}>初期値へ全リセット</button>
      <button type="button" onClick={() => app().setStudio({ oscGimmickPad: undefined })}>クリア</button>
    </div>
    {pad.controls.map(({ id, menuLabel, paramName, address, paramType, value, optionCount }, index) => {
      const label = menuLabel || paramName
      return <div key={id} role="group" aria-label={label} className="min-w-0 border-t border-border pt-2">
        <div className="row flex-wrap justify-between">
          <strong className="break-all">{label}</strong>
          {paramType === 'Bool' && <button type="button" aria-pressed={value !== 0}
            onClick={() => change(index, !value)}>{value ? 'ON' : 'OFF'}</button>}
          {paramType === 'Float' && <span className="num tabular-nums">{value.toFixed(2)}</span>}
        </div>
        <p className="num break-all text-muted-foreground">{address}</p>
        {paramType === 'Float' && <input type="range" className="w-full scheme-dark" aria-label={label}
          min={0} max={1} step={0.01} value={value} onChange={e => change(index, e.target.valueAsNumber)} />}
        {paramType === 'Int' && <div className="row flex-wrap pt-2">
          {optionCount <= 8 ? Array.from({ length: optionCount }, (_, i) =>
            <button type="button" key={i} aria-pressed={value === i} onClick={() => change(index, i)}>{i}</button>)
            : <select aria-label={label} value={value} onChange={e => change(index, Number(e.target.value))}>
              {Array.from({ length: optionCount }, (_, i) => <option key={i} value={i}>{i}</option>)}
            </select>}
        </div>}
      </div>
    })}
  </section>
}

function Osc() {
  const oscGimmickPad = useAppStore(s => s.studio.oscGimmickPad)
  const oscLogs = useAppStore((s) => s.oscLogs),
    oscListening = useAppStore((s) => s.oscListening),
    receive = useAppStore((s) => s.studio.listenPort),
    native = getPlatformCapabilities().oscUdp
  const setReceive = (listenPort: string) => app().setStudio({ listenPort })
  const [host, setHost] = useState('127.0.0.1'),
    [port, setPort] = useState('9000'),
    [addr, setAddr] = useState(presets[0][1]),
    [text, setText] = useState(presets[0][2]),
    [sending, sendBusy] = useState(false),
    [pending, busy] = useState(false),
    [error, setError] = useState('')
  const [paused, pause] = useState<typeof oscLogs | null>(null)
  const [filter, setFilter] = useState('')
  const [source, setSource] = useState<'live' | 'sample' | 'capture'>('live')
  const [playing, setPlaying] = useState(false)
  const [sampleCount, setSampleCount] = useState(0)
  const [allowLan, setAllowLan] = useState(false)
  const [recording, setRecording] = useState<OscRecordingStatus>()
  const [captureBusy, setCaptureBusy] = useState(false)
  const [capture, setCapture] = useState<OscReplayPacket[]>([])
  const [captureLogs, setCaptureLogs] = useState<typeof oscLogs>([])
  const [avatars, setAvatars] = useState<VrchatOscAvatar[]>()
  const [avatarId, setAvatarId] = useState('')
  const [avatarLoading, setAvatarLoading] = useState(false)
  const [nativeError, setNativeError] = useState('')
  const elapsed = useRef(0)
  const cursor = useRef(0)
  const replay = source !== 'live'
  const avatar = avatars?.find((item) => item.id === avatarId)

  useEffect(() => {
    if (!native) return
    let active = true
    void getOscRecordingStatus().then((value) => {
      if (active) setRecording(value)
    }, (error: unknown) => {
      if (active) setNativeError(errorMessage(error, 'OSC の録画状態を取得できませんでした'))
    })
    return () => { active = false }
  }, [native, oscListening])

  useEffect(() => {
    if (!recording?.recording || captureBusy || pending) return
    let active = true
    let polling = false
    const timer = window.setInterval(() => {
      if (polling) return
      polling = true
      void getOscRecordingStatus().then((value) => {
        if (active) setRecording(value)
      }, (error: unknown) => {
        if (active) setNativeError(errorMessage(error, 'OSC の録画状態を取得できませんでした'))
      }).finally(() => { polling = false })
    }, 500)
    return () => {
      active = false
      window.clearInterval(timer)
    }
  }, [recording?.recording, captureBusy, pending])

  useEffect(() => {
    if (!replay || !playing) return
    const start = performance.now() - elapsed.current
    const tick = () => {
      elapsed.current = performance.now() - start
      if (source === 'sample') {
        const count = sampleOsc.filter((sample) => sample.at <= elapsed.current).length
        setSampleCount(count)
        if (count === sampleOsc.length) setPlaying(false)
        return
      }
      const batch: typeof oscLogs = []
      while (cursor.current < capture.length && capture[cursor.current].offsetUs / 1000 <= elapsed.current) {
        const packetIndex = cursor.current++
        capture[packetIndex].messages.forEach((message, index) => batch.push({
          ...message, direction: 'receive', id: 'capture-' + packetIndex + '-' + index,
        }))
      }
      if (batch.length) setCaptureLogs((previous) => previous.concat(batch).slice(-500))
      if (cursor.current === capture.length) setPlaying(false)
    }
    tick()
    const timer = window.setInterval(tick, 16)
    return () => window.clearInterval(timer)
  }, [capture, replay, playing, source])

  function rewind() {
    elapsed.current = 0
    cursor.current = 0
    setSampleCount(0)
    setCaptureLogs([])
  }

  const sampleLogs: typeof oscLogs = sampleOsc.slice(0, sampleCount).map(({ at, address, args }, i) => ({
    id: 'sample-' + i, address, args, source: '同梱サンプル', direction: 'receive', timestamp_ms: at,
  }))
  const logs = (source === 'sample' ? sampleLogs : source === 'capture' ? captureLogs : (paused ?? oscLogs))
    .filter((log) => log.address.includes(filter.trim()))

  async function captureAction(action: 'start' | 'stop' | 'replay') {
    setCaptureBusy(true)
    setNativeError('')
    try {
      if (action === 'replay') {
        const result = await replayOscRecording()
        if (!result.some((packet) => packet.messages.length)) {
          throw new Error('この録画にはモニターで表示できる OSC メッセージがありません')
        }
        setCapture(result)
        rewind()
        setSource('capture')
        setPlaying(true)
      } else {
        setRecording(await (action === 'start' ? startOscRecording() : stopOscRecording()))
        if (action === 'start') {
          setPlaying(false)
          setSource('live')
          setCapture([])
          pause(null)
        }
      }
    } catch (error) {
      setNativeError(errorMessage(error, '録画の操作に失敗しました'))
    } finally {
      setCaptureBusy(false)
    }
  }

  async function loadAvatars() {
    setAvatarLoading(true)
    setNativeError('')
    try {
      const found = await listVrchatOscAvatars()
      setAvatars(found)
      setAvatarId(found[0]?.id ?? '')
    } catch (error) {
      setNativeError(errorMessage(error, 'VRChat アバター設定を読み込めませんでした'))
    } finally {
      setAvatarLoading(false)
    }
  }
  async function toggle() {
    busy(true)
    setError('')
    try {
      if (oscListening) await oscStopListener()
      else {
        const listenPort = parseListenPort(receive)
        if (listenPort === null) throw Error(LISTEN_PORT_ERROR)
        await oscStartListener(listenPort, allowLan, receiveOscMessages)
      }
      app().setOscListening(!oscListening)
    } catch (e) {
      setError(errorMessage(e, 'OSC の待受を変更できませんでした'))
    } finally {
      busy(false)
    }
  }
  async function send(payload?: OscGimmickPayload) {
    if (payload) {
      setAddr(payload.address)
      setText(payload.previewJson)
    } else {
      if (sending || !native) return
      sendBusy(true)
    }
    const log = {
      direction: 'send' as const,
      address: payload?.address ?? addr,
      args: payload?.args ?? [] as OscArg[],
      source: native ? host + ':' + port : 'Web preview',
      timestamp_ms: Date.now(),
    }
    try {
      if (!native) return app().addOscLog(log)
      const parsedPort = Number(port)
      if (!/^[0-9]+$/.test(port) || !Number.isInteger(parsedPort) || parsedPort < 1 || parsedPort > 65535)
        throw Error('送信 Port は 1〜65535 の整数で指定してください')
      if (!host.trim()) throw Error('Host を入力してください')
      if (!payload) log.args = argsOf(text)
      await oscSend({ host, port: parsedPort, address: log.address, args: log.args })
      app().addOscLog(log)
    } catch (e) {
      app().addOscLog({ ...log, error: errorMessage(e, 'OSC の送信に失敗しました') })
    } finally {
      if (!payload) sendBusy(false)
    }
  }
  return (
    <div className="split">
      <form
        className="panel scroll pad"
        onSubmit={(e) => {
          e.preventDefault()
          void send()
        }}
        onKeyDown={(e) => {
          if (e.ctrlKey && e.key === 'Enter') {
            e.preventDefault()
            e.currentTarget.requestSubmit()
          }
        }}
      >
        <div className="column gap-2">
          {!native && <p className="text-warning">ブラウザプレビューでは UDP を使えません</p>}
          <label className="field">
            Host
            <input className="num" required value={host} onChange={(e) => setHost(e.target.value)} />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="field">
              送信 Port
              <input
                type="number"
                className="num"
                min={1}
                max={65535}
                required
                value={port}
                onChange={(e) => setPort(e.target.value)}
              />
            </label>
            <label className="field">
              待受 Port
              <input
                disabled={oscListening || pending}
                className="num"
                type="number"
                min={LISTEN_PORT_MIN}
                max={LISTEN_PORT_MAX}
                aria-invalid={!!error}
                value={receive}
                onChange={(e) => setReceive(e.target.value)}
              />
            </label>
          </div>
          {error && (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          )}
          {oscGimmickPad && <GimmickPad pad={oscGimmickPad} send={send} />}
          <label className="field">
            VRChat プリセット
            <select
              value={presets.find((p) => p[1] === addr)?.[0] ?? ''}
              onChange={(e) => {
                const p = presets.find((x) => x[0] === e.target.value)!
                setAddr(p[1])
                setText(p[2])
              }}
            >
              <option disabled value="">
                Custom
              </option>
              {presets.map((p) => (
                <option key={p[0]}>{p[0]}</option>
              ))}
            </select>
          </label>
          <label className="field">
            Address
            <input className="num" required value={addr} onChange={(e) => setAddr(e.target.value)} />
          </label>
          <label className="field">
            Args (JSON)
            <textarea className="num" value={text} onChange={(e) => setText(e.target.value)} />
          </label>
          <button disabled={!native || sending} title={native ? undefined : 'UDP 送信はデスクトップ版専用です'} className="primary">
            {sending ? '送信中' : '送信 (Ctrl+Enter)'}
          </button>
          {native && (
            <label className="row">
              <input type="checkbox" checked={allowLan} disabled={oscListening || pending}
                onChange={(event) => setAllowLan(event.target.checked)} />
              LAN からの受信を許可
            </label>
          )}
          <button type="button" disabled={!native || pending || captureBusy} onClick={toggle}>
            {pending ? '処理中' : oscListening ? '待受停止' : '待受開始'}
          </button>
          {native && (
            <section className="stack pt-3 border-t" aria-label="OSC 録画と VRChat アバター">
              <h3>OSC 録画</h3>
              <div className="row flex-wrap">
                <button type="button" disabled={!oscListening || pending || captureBusy || !recording}
                  onClick={() => void captureAction(recording?.recording ? 'stop' : 'start')}>
                  {recording?.recording ? '録画停止' : '録画開始'}
                </button>
                <button type="button" disabled={pending || captureBusy || !recording?.packetCount || recording.recording}
                  onClick={() => void captureAction('replay')}>
                  録画をリプレイ
                </button>
              </div>
              <p className="text-muted-foreground num" role="status">
                {recording ? (
                  (recording.recording ? '録画中' : '録画停止中') + ' · ' + recording.packetCount + ' パケット'
                  + (recording.limitReached ? ' (録画上限に達しました)' : '')
                ) : '録画状態を確認中'}
              </p>
              <button type="button" disabled={avatarLoading} onClick={() => void loadAvatars()}>
                {avatarLoading ? '設定を読み込み中' : 'VRChat アバター設定を読み込む'}
              </button>
              {avatars?.length === 0 && <p role="status">VRChat の OSC アバター設定が見つかりませんでした。</p>}
              {!!avatars?.length && (
                <label className="field">
                  アバター
                  <select value={avatarId} onChange={(event) => setAvatarId(event.target.value)}>
                    {avatars.map(({ id, name }) => <option key={id} value={id}>{name || id}</option>)}
                  </select>
                </label>
              )}
              {avatar && avatar.parameters.some(({ input }) => input && ['Bool', 'Float', 'Int'].includes(input.type)) && (
                <label className="field">
                  アバターの送信パラメーター
                  <select key={avatar.id} defaultValue="" onChange={(event) => {
                    const input = avatar.parameters[Number(event.target.value)]?.input
                    if (!input) return
                    setAddr(input.address)
                    setText(input.type === 'Bool' ? '[true]' : input.type === 'Float' ? '[0.5]' : '[0]')
                  }}>
                    <option value="" disabled>パラメーターを選択</option>
                    {avatar.parameters.map(({ name, input }, index) =>
                      input && ['Bool', 'Float', 'Int'].includes(input.type)
                        ? <option key={index} value={index}>{name} ({input.type})</option> : null)}
                  </select>
                </label>
              )}
              {avatar && (
                <details>
                  <summary>OSC パラメーター ({avatar.parameters.length} 件)</summary>
                  {avatar.parameters.length === 0 ? <p>パラメーターは登録されていません。</p> : (
                    <dl className="stack num break-words pt-2">
                      {avatar.parameters.map(({ name, input, output }, index) => (
                        <div key={index}>
                          <dt>{name}</dt>
                          {input && <dd className="text-muted-foreground">入力 {input.address} ({input.type})</dd>}
                          {output && <dd className="text-muted-foreground">出力 {output.address} ({output.type})</dd>}
                          {!input && !output && <dd className="text-muted-foreground">OSC アドレス未設定</dd>}
                        </div>
                      ))}
                    </dl>
                  )}
                </details>
              )}
              {nativeError && <p role="alert" className="text-destructive break-words">{nativeError}</p>}
            </section>
          )}
        </div>
      </form>
      <div className="panel column">
        <div className="row flex-wrap p-4">
          <label className="row">ログの入力元
            <select value={source} onChange={(event) => {
              setPlaying(false)
              rewind()
              setSource(event.target.value as typeof source)
            }}>
              <option value="live">ライブ OSC</option>
              <option value="sample">同梱サンプル</option>
              {!!capture.length && <option value="capture">録画リプレイ</option>}
            </select>
          </label>
          {replay && <>
            <button type="button" onClick={() => {
              if (!playing && (source === 'sample' ? sampleCount === sampleOsc.length : cursor.current === capture.length)) rewind()
              setPlaying(!playing)
            }}>{playing ? '再生を一時停止' : '再生する'}</button>
            <button type="button" onClick={() => { setPlaying(false); rewind() }}>先頭に戻す</button>
            {source === 'capture' && <span className="text-muted-foreground">アプリ内再生</span>}
          </>}
        </div>
        <div className="spread px-4 pb-3">
          <h2>{source === 'capture' ? '録画リプレイ' : source === 'sample' ? '同梱サンプル' : 'OSC ログ'}</h2>
          {!replay && <div className="row">
            <button aria-pressed={!!paused} onClick={() => pause(paused ? null : oscLogs)}>
              {paused ? 'ログ再開' : 'ログ一時停止'}
            </button>
            <button
              onClick={() => {
                app().clearOscLogs()
                if (paused) pause([])
              }}
            >
              クリア
            </button>
          </div>}
        </div>
        <div className="px-4 pb-3">
          <label>
            アドレス絞込
            <input
              className="num flex-1"
              type="search"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            />
          </label>
        </div>
        <div className="scroll">
          <OscMonitor key={source} logs={logs} />
          <table className="osc-log num table-fixed">
            <colgroup><col className="w-28" /><col className="w-16" /><col className="w-[32%]" /><col /></colgroup>
            <thead>
              <tr>
                {['時刻', '方向', 'Address', 'Args'].map((h) => (
                  <th key={h} scope="col">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {logs
                .slice()
                .reverse()
                .map((l) => (
                  <tr key={l.id} className={l.error ? 'text-destructive' : ''}>
                    <td>{replay ? (l.timestamp_ms / 1000).toFixed(3) + ' s' : new Date(l.timestamp_ms).toLocaleTimeString()}</td>
                    <td>{replay ? '再生' : l.direction === 'receive' ? '受信' : l.source === 'Web preview' ? 'プレビュー（UDP 未送信）' : '送信'}</td>
                    <td>{l.address}</td>
                    <td>
                      {l.error ? (
                        <>
                          <TriangleAlert />
                          {l.error}
                        </>
                      ) : (
                        JSON.stringify(l.args)
                      )}
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
          {!logs.length && (
            <div className="p-5 text-muted-foreground" role="status">
              {filter.trim()
                ? '一致するログはありません'
                : replay ? (playing ? '再生中のメッセージを待っています' : '再生を開始するとログが表示されます')
                : paused
                  ? '一時停止中'
                  : oscListening
                    ? '受信待ち :' + receive
                    : !native ? <>
                      <h3 className="text-foreground">OSC の送受信はデスクトップ版専用です</h3>
                      <p>「同梱サンプル」を選んで再生すると、アドレスごとの値の変化を波形とログで確認できます。</p>
                      <p className="num mt-3">入力例　/input/Vertical　Float 0.68</p>
                    </> : '待受停止中'}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
function Code() {
  // 選択中の生成器と下書きはストアに置き、ワークスペースを移動しても残す
  const session = useAppStore((s) => s.studio),
    id: GeneratorId = session.generatorId,
    target: GeneratorOptions['unrealTarget'] = session.unrealTarget,
    parameter = session.oscParameter,
    port = session.oscPort,
    drafts = session.drafts,
    index = session.fileIndex
  const update = app().setStudio,
    set = (fileIndex: number) => update({ fileIndex }),
    param = (oscParameter: string) => update({ oscParameter }),
    setPort = (oscPort: string) => update({ oscPort })
  const [title, setTitle] = useState<string>(),
    [problem, setProblem] = useState(''),
    [idea, setIdea] = useState(''),
    [reverting, revert] = useState(false),
    [preview, setPreview] = useState(true),
    [projectExport, setProjectExport] = useState<ExportFile[]>(),
    [exporting, setExporting] = useState(false),
    [exportError, setExportError] = useState('')
  const valid =
    id !== 'vrchat-osc' ||
    (/^[a-zA-Z0-9_]{1,64}$/.test(parameter) && Number.isInteger(+port) && +port > 0 && +port <= 65535)
  const files = generateCode(
      id,
      valid ? { unrealTarget: target, oscParameter: parameter, oscPort: +port } : {},
    ),
    file = files[index] ?? files[0],
    key = draftKey(file.filename)
  function draftKey(filename: string) {
    return filename + (id === 'vrchat-osc' ? parameter + ':' + port : id === 'unreal-vr-bridge' ? target : '')
  }
  // 空文字の下書きも編集内容として扱う
  const draft = Object.hasOwn(drafts, key) ? drafts[key] : undefined,
    code = draft ?? file.content,
    edited = draft !== undefined && draft !== file.content,
    blocked = !valid || !code.trim()
  const close = () => setTitle(undefined)
  function save() {
    if (!title?.trim()) return
    const work = artifact(title, {
      category: id,
      code,
      language: file.language,
      starProblem: problem,
      starApproach: idea,
    })
    app().saveArtifact(work)
    app().rememberProjectArtifact(work.id)
    close()
    setProblem('')
    setIdea('')
    toast('作品を保存しました', work.id)
  }
  async function exportProject() {
    if (!projectExport || exporting) return
    setExporting(true)
    setExportError('')
    try {
      const folder = await pickProjectDirectory(true)
      if (!folder) return
      const count = await writeProjectFiles(folder, projectExport)
      toast(count + ' ファイルを書き出しました')
      setProjectExport(undefined)
    } catch (error) {
      setExportError(errorMessage(error, 'プロジェクトに書き出せませんでした'))
    } finally {
      setExporting(false)
    }
  }

  return (
    <div className="split studio-code">
      <aside className="panel scroll p-2">
        {GENERATOR_IDS.map((g) => (
          <button
            className="list"
            key={g}
            aria-current={g === id}
            onClick={() => update({ generatorId: g, fileIndex: 0 })}
          >
            {GENERATOR_LABELS[g]}
          </button>
        ))}
        {id === 'unreal-vr-bridge' && (
          <label className="field p-3">
            DefaultEngine.ini
            <select
              value={target}
              onChange={(e) => update({ unrealTarget: e.target.value as typeof session.unrealTarget })}
            >
              <option>quest</option>
              <option>pcvr</option>
            </select>
          </label>
        )}
        {id === 'vrchat-osc' && (
          <div className="stack p-3">
            <label className="field">
              Parameter
              <input className="num" value={parameter} onChange={(e) => param(e.target.value)} />
            </label>
            <label className="field">
              Port
              <input className="num" type="number" value={port} onChange={(e) => setPort(e.target.value)} />
            </label>
            {!valid && (
              <p role="alert" className="text-destructive">
                英数字と _ で <span className="num">1〜64</span> 文字、Port は{' '}
                <span className="num">1〜65535</span>
              </p>
            )}
          </div>
        )}
      </aside>
      <section className="panel column p-4 gap-3">
        <div className="spread">
          <select
            aria-label="生成ファイル"
            className="num"
            value={index}
            onChange={(e) => set(+e.target.value)}
          >
            {files.map((f, i) => (
              <option key={f.filename} value={i}>
                {f.filename}
              </option>
            ))}
          </select>
          <button disabled={!valid} onClick={() => hub('VR コードの最適化レビューをしてください。\n' + code)}>
            <Bot />
            AI レビュー
          </button>
        </div>
        <div className="row" role="group" aria-label="コード表示">
          <button aria-pressed={preview} onClick={() => setPreview(true)}>プレビュー</button>
          <button aria-pressed={!preview} onClick={() => setPreview(false)} disabled={!valid}>編集</button>
        </div>
        {preview ? <CodeHighlight language={file.language} code={valid ? code : ''} /> : <textarea
          key={key}
          aria-label="コードエディタ"
          spellCheck={false}
          wrap="off"
          className="num flex-1 !resize-none !bg-surface-1 !leading-[1.7]"
          disabled={!valid}
          value={valid ? code : ''}
          onChange={(e) => app().setStudioDraft(key, e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') e.currentTarget.blur()
          }}
        />}
        <details className="generator-guide">
          <summary>導入と検証の手順</summary>
          <div className="generator-guide-body">
            <h3>導入手順</h3>
            <ol>{generatorGuides[id].setupSteps.map((step) => <li key={step}>{step}</li>)}</ol>
            <h3>検証手順</h3>
            <ol>{generatorGuides[id].verificationSteps.map((step) => <li key={step}>{step}</li>)}</ol>
          </div>
        </details>
        <div className="actions">
          {/* コードを全削除した状態からでも戻せるよう、空コードでは無効にしない */}
          {edited && (
            <button className="mr-auto" disabled={!valid} onClick={() => revert(true)}>
              <Undo2 />
              生成内容に戻す
            </button>
          )}
          <button
            disabled={blocked}
            onClick={() => navigator.clipboard.writeText(code).then(() => toast('コピーしました'), fail)}
          >
            <Copy />
            コピー
          </button>
          <button
            disabled={blocked}
            onClick={() =>
              exportTextFile(file.filename, code).then((path) => {
                if (path) toast(path)
              }, fail)
            }
          >
            ファイル保存
          </button>
          {getPlatformCapabilities().directProjectExport && (
            <button disabled={!valid} onClick={() => {
              setExportError('')
              setProjectExport(files.map((item) => ({
                relativePath: item.filename, content: drafts[draftKey(item.filename)] ?? item.content,
              })))
            }}>ローカルフォルダへ直接書き出し</button>
          )}
          <button className="primary" disabled={blocked} onClick={() => setTitle(file.filename)}>
            <Save />
            マイ作品として保存
          </button>
        </div>
      </section>
      {projectExport && (
        <Modal title="ローカルフォルダへ直接書き出し" close={() => { if (!exporting) setProjectExport(undefined) }}>
          <div className="stack">
            <p>選択したフォルダに以下のファイルを作成します。既存ファイルがある場合は書き出しを停止します。</p>
            <ul className="num break-words">
              {projectExport.map(({ relativePath, content }) => (
                <li key={relativePath}>{relativePath} ({new TextEncoder().encode(content).length.toLocaleString()} B)</li>
              ))}
            </ul>
            {exportError && <p role="alert" className="text-destructive break-words">{exportError}</p>}
            <div className="actions">
              <button disabled={exporting} onClick={() => setProjectExport(undefined)}>閉じる</button>
              <button className="primary" disabled={exporting} onClick={() => void exportProject()}>
                {exporting ? '処理中' : 'フォルダを選んで書き出す'}
              </button>
            </div>
          </div>
        </Modal>
      )}
      {reverting && (
        <ConfirmDialog
          title="編集内容を破棄しますか？"
          description={file.filename + ' を生成直後の内容に戻します。'}
          actionLabel="編集を破棄"
          close={() => revert(false)}
          confirm={() => {
            app().setStudioDraft(key, null)
            revert(false)
          }}
        />
      )}
      {title !== undefined && (
        <Modal sheet title="マイ作品として保存" close={close}>
          <label className="field">
            タイトル
            <input className="num" value={title} onChange={(e) => setTitle(e.target.value)} />
          </label>
          <label className="field">
            課題
            <textarea className="num" value={problem} onChange={(e) => setProblem(e.target.value)} />
          </label>
          <label className="field">
            工夫点
            <textarea className="num" value={idea} onChange={(e) => setIdea(e.target.value)} />
          </label>
          <div className="actions">
            <button onClick={close}>キャンセル</button>
            <button className="primary" disabled={!title.trim()} onClick={save}>
              保存
            </button>
          </div>
        </Modal>
      )}
    </div>
  )
}
const studioTabs = [
  ['OSC テスター', Osc],
  ['コード生成器', Code],
  ['プロジェクト生成', ScaffoldBuilder],
  ['仮想入力 / VMC', VirtualInputHarness],
  ['Action Map', ActionMapBuilder],
  ['音響・触覚', SensoryLabPanel],
  ['ハンドトラッキング', HandTrackingLab],
  ['XR 回帰 CI', XrCiBuilderPanel],
  ['XR シナリオ', XrScenarioPanel],
  ['VRChat・Unity 素材', VrchatAssetStudioPanel],
] as const

export default function StudioView() {
  const index = useAppStore(s => s.studio.tab)
  const Panel = studioTabs[index][1]
  return (
    <Tabs names={studioTabs.map(([label]) => label)} index={index}
      change={tab => app().setStudio({ tab: tab as typeof index })}>
      <Panel />
    </Tabs>
  )
}
