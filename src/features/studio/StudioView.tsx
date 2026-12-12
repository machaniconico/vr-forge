import { errorMessage } from '@/core/display'
import { useState } from 'react'
import { isTauri } from '@tauri-apps/api/core'
import { TriangleAlert, Bot, Save, Copy } from 'lucide-react'
import { useAppStore } from '@/store/useAppStore'
import { Tabs, Modal, app, artifact, hub, toast, fail } from '@/components/ui/common'
import { generateCode, GENERATOR_IDS, type GeneratorId, type GeneratorOptions } from '@/core/generators'
import { oscSend, oscStartListener, oscStopListener, exportTextFile, type OscArg } from '@/lib/tauriBridge'
const presets = [
  ['Avatar', '/avatar/parameters/ForgeToggle', '[true]'],
  ['Chatbox', '/chatbox/input', '["VR Forge",true,false]'],
  ['Jump', '/input/Jump', '[1]'],
  ['Vertical', '/input/Vertical', '[0.5]'],
]
function argsOf(text: string): OscArg[] {
  const args = JSON.parse(text)
  if (!Array.isArray(args)) throw Error('引数は JSON 配列で指定してください')
  return args.map((v): OscArg => {
    if (typeof v === 'string') return { type: 'string', value: v }
    if (typeof v === 'boolean') return { type: 'bool', value: v }
    if (typeof v === 'number' && Number.isFinite(v))
      return { type: Number.isInteger(v) ? 'int' : 'float', value: v }
    throw Error('引数が無効です')
  })
}
let listenPort = 9001
function Osc() {
  const s = useAppStore(),
    native = isTauri()
  const [host, setHost] = useState('127.0.0.1'),
    [port, setPort] = useState('9000'),
    [receive, setReceive] = useState(String(listenPort)),
    [addr, setAddr] = useState(presets[0][1]),
    [text, setText] = useState(presets[0][2]),
    [sending, sendBusy] = useState(false),
    [pending, busy] = useState(false),
    [error, setError] = useState('')
  const [paused, pause] = useState<typeof s.oscLogs | null>(null)
  const [filter, setFilter] = useState('')
  const logs = (paused ?? s.oscLogs).filter((log) => log.address.includes(filter.trim()))
  async function toggle() {
    busy(true)
    setError('')
    try {
      if (s.oscListening) await oscStopListener()
      else {
        if (!Number.isInteger(+receive) || +receive < 1 || +receive > 65535) throw Error('ポートは 1〜65535')
        await oscStartListener(+receive)
        listenPort = +receive
      }
      s.setOscListening(!s.oscListening)
    } catch (e) {
      setError(errorMessage(e, 'OSC の待受を変更できませんでした'))
    } finally {
      busy(false)
    }
  }
  async function send() {
    if (sending || !native) return
    sendBusy(true)
    const log = {
      direction: 'send' as const,
      address: addr,
      args: [] as OscArg[],
      source: host + ':' + port,
      timestamp_ms: Date.now(),
    }
    try {
      log.args = argsOf(text)
      await oscSend({ host, port: +port, address: addr, args: log.args })
      s.addOscLog(log)
    } catch (e) {
      s.addOscLog({ ...log, error: errorMessage(e, 'OSC の送信に失敗しました') })
    } finally {
      sendBusy(false)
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
        <div className="stack">
          {!native && <p className="text-warning">ブラウザプレビューでは UDP を使えません</p>}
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
          <div className="row">
            <label className="field flex-1">
              Host
              <input className="num" required value={host} onChange={(e) => setHost(e.target.value)} />
            </label>
            <label className="field w-24">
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
          </div>
          <label className="field">
            Address
            <input className="num" required value={addr} onChange={(e) => setAddr(e.target.value)} />
          </label>
          <label className="field">
            Args (JSON)
            <textarea className="num" value={text} onChange={(e) => setText(e.target.value)} />
          </label>
          <button disabled={!native || sending} className="primary">
            {sending ? '送信中' : '送信 (Ctrl+Enter)'}
          </button>
          <label className="field">
            待受 Port
            <input
              disabled={s.oscListening || pending}
              className="num"
              type="number"
              aria-invalid={!!error}
              value={receive}
              onChange={(e) => setReceive(e.target.value)}
            />
          </label>
          {error && (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          )}
          <button type="button" disabled={!native || pending} onClick={toggle}>
            {pending ? '処理中' : s.oscListening ? '待受停止' : '待受開始'}
          </button>
        </div>
      </form>
      <div className="panel column">
        <div className="spread p-4">
          <h2>OSC ログ</h2>
          <button aria-pressed={!!paused} onClick={() => pause(paused ? null : s.oscLogs)}>
            {paused ? 'ログ再開 (Resume)' : 'ログ一時停止 (Pause)'}
          </button>
          <button
            onClick={() => {
              s.clearOscLogs()
              if (paused) pause([])
            }}
          >
            クリア
          </button>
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
          <table className="num table-fixed">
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
                    <td>{new Date(l.timestamp_ms).toLocaleTimeString()}</td>
                    <td>{l.direction}</td>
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
            <div className="p-5 text-muted-foreground num">
              {filter.trim()
                ? '一致するログはありません'
                : paused
                  ? '一時停止中'
                  : s.oscListening
                    ? '受信待ち :' + listenPort
                    : '待受停止中'}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
const labels = [
  'Unity XRI',
  'Unity Editor Bridge',
  'UdonSharp',
  'URP VR Shader',
  'OpenXR C++',
  'Blender Bridge Add-on',
  'Unreal VR Bridge',
  'VRChat OSC',
]
function Code() {
  const p = app().deepLinkPayload?.presetParams
  const [id, choose] = useState<GeneratorId>((p?.generatorId as GeneratorId) ?? 'unity-xri'),
    [target, setTarget] = useState<GeneratorOptions['unrealTarget']>('quest'),
    [parameter, param] = useState('ForgeToggle'),
    [port, setPort] = useState('9000')
  const [drafts, setDrafts] = useState<Record<string, string>>({}),
    [index, set] = useState(p?.xriVariant === 'physics-hand' ? 1 : 0),
    [title, setTitle] = useState<string>(),
    [problem, setProblem] = useState(''),
    [idea, setIdea] = useState('')
  const valid =
    id !== 'vrchat-osc' ||
    (/^[a-zA-Z0-9_]{1,64}$/.test(parameter) && Number.isInteger(+port) && +port > 0 && +port <= 65535)
  const files = generateCode(
      id,
      valid ? { unrealTarget: target, oscParameter: parameter, oscPort: +port } : {},
    ),
    file = files[index] ?? files[0],
    key =
      file.filename + (id === 'vrchat-osc' ? parameter + ':' + port : id === 'unreal-vr-bridge' ? target : '')
  const code = drafts[key] ?? file.content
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
    close()
    setProblem('')
    setIdea('')
    toast('作品を保存しました', work.id)
  }
  return (
    <div className="split" style={{ gridTemplateColumns: '260px 1fr' }}>
      <aside className="panel scroll p-2">
        {GENERATOR_IDS.map((g, i) => (
          <button
            className="list"
            key={g}
            aria-current={g === id}
            onClick={() => {
              choose(g)
              set(0)
            }}
          >
            {labels[i]}
          </button>
        ))}
        {id === 'unreal-vr-bridge' && (
          <label className="field p-3">
            DefaultEngine.ini
            <select value={target} onChange={(e) => setTarget(e.target.value as typeof target)}>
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
        <textarea
          key={key}
          aria-label="コードエディタ"
          spellCheck={false}
          wrap="off"
          className="num flex-1 !resize-none !bg-background !leading-[1.7]"
          disabled={!valid}
          value={valid ? code : ''}
          onChange={(e) => setDrafts({ ...drafts, [key]: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === 'Escape') e.currentTarget.blur()
          }}
        />
        <fieldset className="actions" disabled={!valid || !code.trim()}>
          <button
            onClick={() => navigator.clipboard.writeText(code).then(() => toast('コピーしました'), fail)}
          >
            <Copy />
            コピー
          </button>
          <button
            onClick={() =>
              exportTextFile(file.filename, code).then((path) => {
                if (path) toast(path)
              }, fail)
            }
          >
            ファイル保存
          </button>
          <button className="primary" onClick={() => setTitle(file.filename)}>
            <Save />
            マイ作品として保存
          </button>
        </fieldset>
      </section>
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
export default function StudioView() {
  const [i, set] = useState(app().deepLinkPayload?.presetParams.panel === 'code' ? 1 : 0)
  return (
    <Tabs names={['OSC テスター', 'コード＆連携ブリッジ']} index={i} change={set}>
      {i ? <Code /> : <Osc />}
    </Tabs>
  )
}
