import { errorMessage } from '@/core/display'
import { useState } from 'react'
import { isTauri } from '@tauri-apps/api/core'
import { TriangleAlert, Bot, Save, Copy, Undo2 } from 'lucide-react'
import { useAppStore } from '@/store/useAppStore'
import { Tabs, Modal, app, artifact, hub, toast, fail } from '@/components/ui/common'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { GENERATOR_LABELS } from '@/data/catalog'
import { LISTEN_PORT_ERROR, LISTEN_PORT_MAX, LISTEN_PORT_MIN, parseListenPort } from '@/core/oscPort'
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
function Osc() {
  const oscLogs = useAppStore((s) => s.oscLogs),
    oscListening = useAppStore((s) => s.oscListening),
    receive = useAppStore((s) => s.studio.listenPort),
    native = isTauri()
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
  const logs = (paused ?? oscLogs).filter((log) => log.address.includes(filter.trim()))
  async function toggle() {
    busy(true)
    setError('')
    try {
      if (oscListening) await oscStopListener()
      else {
        const listenPort = parseListenPort(receive)
        if (listenPort === null) throw Error(LISTEN_PORT_ERROR)
        await oscStartListener(listenPort)
      }
      app().setOscListening(!oscListening)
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
      app().addOscLog(log)
    } catch (e) {
      app().addOscLog({ ...log, error: errorMessage(e, 'OSC の送信に失敗しました') })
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
          {error && (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          )}
          <button type="button" disabled={!native || pending} onClick={toggle}>
            {pending ? '処理中' : oscListening ? '待受停止' : '待受開始'}
          </button>
        </div>
      </form>
      <div className="panel column">
        <div className="spread p-4">
          <h2>OSC ログ</h2>
          <button aria-pressed={!!paused} onClick={() => pause(paused ? null : oscLogs)}>
            {paused ? 'ログ再開 (Resume)' : 'ログ一時停止 (Pause)'}
          </button>
          <button
            onClick={() => {
              app().clearOscLogs()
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
                  : oscListening
                    ? '受信待ち :' + receive
                    : '待受停止中'}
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
    [reverting, revert] = useState(false)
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
    close()
    setProblem('')
    setIdea('')
    toast('作品を保存しました', work.id)
  }
  return (
    <div className="split" style={{ gridTemplateColumns: '260px 1fr' }}>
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
        <textarea
          key={key}
          aria-label="コードエディタ"
          spellCheck={false}
          wrap="off"
          className="num flex-1 !resize-none !bg-background !leading-[1.7]"
          disabled={!valid}
          value={valid ? code : ''}
          onChange={(e) => app().setStudioDraft(key, e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') e.currentTarget.blur()
          }}
        />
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
          <button className="primary" disabled={blocked} onClick={() => setTitle(file.filename)}>
            <Save />
            マイ作品として保存
          </button>
        </div>
      </section>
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
export default function StudioView() {
  const i = useAppStore((s) => s.studio.tab)
  return (
    <Tabs names={['OSC テスター', 'コード＆連携ブリッジ']} index={i} change={(tab) => app().setStudio({ tab: tab ? 1 : 0 })}>
      {i ? <Code /> : <Osc />}
    </Tabs>
  )
}
