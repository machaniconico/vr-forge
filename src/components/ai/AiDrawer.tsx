import { errorMessage } from '@/core/display'
import { useState, useLayoutEffect, useRef } from 'react'
import {
  aiDetectProviders,
  aiListLocalModels,
  aiChat,
  cancelAiChat,
  getPlatformCapabilities,
  nextAiChatRequestId,
  AI_PROVIDERS,
  type AiProviderStatus,
  type AiProviderKind,
  type AiMessage,
} from '@/lib/tauriBridge'
import { useAppStore } from '@/store/useAppStore'
import { hub, useHub, Modal, digits } from '../ui/common'
import { InlineError } from '../ui/InlineError'
const local = ['Ollama', 'LM Studio', 'llama.cpp', 'Custom OpenAI 互換']
const urls = [11434, 1234, 8080].map((port) => 'http://127.0.0.1:' + port + '/v1')
const cloud = ['Codex', 'Claude Code', 'Gemini', 'Grok']
export function AiDrawer() {
  const session = useHub(),
    { draft } = session,
    config = useAppStore((s) => s.aiConfig),
    update = useAppStore((s) => s.setAiConfig)
  const [status, setStatus] = useState<AiProviderStatus[]>([]),
    [models, setModels] = useState<string[]>([]),
    [busy, setBusy] = useState(''),
    [error, setError] = useState(''),
    [text, setText] = useState(''),
    [history, setHistory] = useState<AiMessage[]>([]),
    [result, setResult] = useState('')
  const [lastJob, remember] = useState('')
  const [custom, setCustom] = useState(false)
  const isLocal = config.provider === 'LocalOpenAi'
  const requestSeq = useRef(0)
  const pendingChat = useRef<number | null>(null)
  const canceledChat = useRef<number | null>(null)
  const [canceling, setCanceling] = useState(false)

  async function cancel() {
    const id = pendingChat.current
    if (id === null || canceledChat.current === id) return
    canceledChat.current = id
    setCanceling(true)
    try {
      if (!(await cancelAiChat(id)) && pendingChat.current === id) {
        canceledChat.current = null
        setCanceling(false)
      }
    } catch (error) {
      if (pendingChat.current === id) {
        canceledChat.current = null
        setCanceling(false)
        setError(errorMessage(error, 'AI チャットを中断できませんでした'))
      }
    }
  }
  async function run(job: string) {
    const seq = ++requestSeq.current
    const current = () => seq === requestSeq.current && session === useHub.getState()
    let chatId: number | undefined
    remember(job)
    setBusy(job)
    setError('')
    setResult('')
    try {
      if (job === '検出') {
        const found = await aiDetectProviders()
        if (!current()) return
        setStatus(found)
        setResult(found.some((p) => p.ollamaPath) ? 'Ollama 検出済み' : '検出完了')
      } else if (job === '一覧') {
        const list = await aiListLocalModels(config.baseUrl)
        if (!current()) return
        setModels(list)
        if (!list.length) throw Error('利用可能なモデルがありません')
        if (!list.includes(config.model)) update({ model: list[0] })
        setResult(list.length + ' 件')
      } else {
        const test = job === 'テスト'
        const messages: AiMessage[] = test
          ? [{ role: 'user', content: 'Reply OK' }]
          : [...history, { role: 'user', content: text }]
        chatId = nextAiChatRequestId()
        pendingChat.current = chatId
        const response = await aiChat({ ...config, messages }, chatId)
        if (canceledChat.current === chatId && current()) {
          setResult('中断しました')
          return
        }
        if (!current()) return
        if (test) setResult('接続成功')
        else {
          setHistory([...messages, { role: 'assistant', content: response.content }])
          setText('')
        }
      }
    } catch (e) {
      if (current()) {
        if (chatId !== undefined && canceledChat.current === chatId) setResult('中断しました')
        else setError(errorMessage(e, 'AI サービスに接続できませんでした'))
      }
    } finally {
      if (chatId !== undefined && pendingChat.current === chatId) pendingChat.current = null
      if (current()) {
        setBusy('')
        setCanceling(false)
      }
    }
  }
  useLayoutEffect(() => {
    setBusy('')
    setCanceling(false)
    setResult('')
    if (draft !== null) {
      setError('')
      if (draft) {
        setText(draft)
        setHistory([])
      }
      if (!status.length) void run('検出')
    }
    return () => {
      requestSeq.current++
      const id = pendingChat.current
      if (id !== null) {
        pendingChat.current = null
        void cancelAiChat(id).catch(() => {})
      }
    }
  }, [session])
  if (draft === null) return null
  const reset = () => {
    setHistory([])
    setModels([])
    setResult('')
    setError('')
    update({ model: '' })
  }
  const idx = urls.indexOf(config.baseUrl)
  return (
    <Modal sheet title="AI Engine Hub" close={() => hub(null)}>
      <div className="spread">
        <button
          aria-pressed={isLocal}
          disabled={!!busy}
          onClick={() => {
            if (!isLocal) {
              reset()
              update({ provider: 'LocalOpenAi' })
            }
          }}
        >
          Local LLM
        </button>
        <button
          disabled={!!busy}
          aria-pressed={!isLocal}
          onClick={() => {
            if (isLocal) {
              reset()
              update({ provider: 'CodexCli' })
            }
          }}
        >
          Cloud CLI
        </button>
        {(busy === '送信' || busy === 'テスト') && getPlatformCapabilities().aiChatCancellation && (
          <button className="min-h-11" disabled={canceling} onClick={() => void cancel()}>
            {canceling ? '中断中' : '中断'}
          </button>
        )}
        <button onClick={() => hub(null)}>閉じる</button>
      </div>
      <fieldset disabled={!!busy} className="stack">
        {isLocal ? (
          <>
            <label className="field">
              サーバー
              <select
                value={custom || idx < 0 ? 3 : idx}
                onChange={(e) => {
                  reset()
                  const i = +e.target.value
                  setCustom(i === 3)
                  update({ baseUrl: urls[i] ?? '' })
                }}
              >
                {local.map((n, i) => (
                  <option key={n} value={i}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              Base URL
              <input
                className="num"
                value={config.baseUrl}
                onChange={(e) => {
                  reset()
                  setCustom(true)
                  update({ baseUrl: e.target.value })
                }}
              />
            </label>
            <button onClick={() => run('一覧')}>モデル一覧を取得</button>
          </>
        ) : (
          <>
            {getPlatformCapabilities().platform === 'web' && <p>Cloud CLI はデスクトップアプリで利用できます</p>}
            <label className="field">
              CLI
              <select
                value={config.provider}
                onChange={(e) => {
                  reset()
                  update({ provider: e.target.value as AiProviderKind })
                }}
              >
                {AI_PROVIDERS.slice(1).map((p, i) => (
                  <option key={p} value={p}>
                    {cloud[i]} {status.find((x) => x.kind === p)?.available ? '検出済み' : '未検出'}
                  </option>
                ))}
              </select>
            </label>
          </>
        )}
        <label className="field">
          モデル
          <input
            list="models"
            className="num"
            value={config.model}
            onChange={(e) => update({ model: e.target.value })}
          />
        </label>
        <datalist id="models">
          {models.map((m) => (
            <option key={m}>{m}</option>
          ))}
        </datalist>
        <div className="row">
          <button onClick={() => run('検出')}>自動検出</button>
          <button onClick={() => run('テスト')}>接続テスト</button>
          <span role="status" className="num">
            {busy ? busy + '中' : result}
          </span>
        </div>
        <h3>クイックチャット</h3>
        {history.map((m, i) => (
          <p key={i} className="whitespace-pre-wrap border-t pt-2">
            <strong>{m.role === 'user' ? '自分' : 'AI'}　</strong>
            {digits(m.content)}
          </p>
        ))}
        <label className="field">
          メッセージ
          <textarea className="num" rows={6} value={text} onChange={(e) => setText(e.target.value)} />
        </label>
        {error && <InlineError message={error} retry={() => run(lastJob)} />}
        <div className="actions">
          <button
            onClick={() => {
              setText('')
              setHistory([])
            }}
          >
            クリア
          </button>
          <button className="primary" disabled={!text.trim()} onClick={() => run('送信')}>
            送信
          </button>
        </div>
      </fieldset>
    </Modal>
  )
}
