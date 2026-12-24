import { useEffect, useRef, useState } from 'react'
import { fail, toast } from '@/components/ui/common'
import { StatusIndicator } from '@/components/instruments/StatusIndicator'
import { adbStartLogcat, adbStopLogcat, exportTextFile, type LogcatPreset } from '@/lib/tauriBridge'
import { appendLogs, filterText } from './devicesUtils'

const labels: Record<LogcatPreset, string> = {
  all: 'すべて', unity: 'Unity', unreal: 'Unreal', openxr: 'OpenXR', errors: 'エラー',
}

export function LogcatViewer({ serial, autoStart = false, onAnalyze }: {
  serial?: string
  autoStart?: boolean
  onAnalyze?: (text: string) => void
}) {
  const [running, setRunning] = useState(autoStart)
  const [preset, setPreset] = useState<LogcatPreset>('all')
  const [custom, setCustom] = useState('')
  const [query, setQuery] = useState('')
  const [lines, setLines] = useState<string[]>([])
  const [paused, setPaused] = useState<string[] | null>(null)
  const [saving, setSaving] = useState(false)
  const output = useRef<HTMLPreElement>(null)
  const visible = filterText(paused ?? lines, query)
  useEffect(() => {
    if (!serial || !running) return
    let active = true
    function finish(error: unknown) {
      if (!active) return
      active = false
      setRunning(false)
      setPaused(null)
      fail(error)
    }
    void adbStartLogcat(serial, preset, custom.trim() || null, batch => {
      if (!active) return
      if (batch.length) setLines(old => appendLogs(old, batch))
      else finish('Logcat が終了しました。端末の接続を確認してください')
    }).catch(finish)
    return () => { active = false; void adbStopLogcat().catch(fail) }
  }, [serial, running, preset, custom])
  useEffect(() => {
    if (!paused && output.current) output.current.scrollTop = output.current.scrollHeight
  }, [lines, paused, query])

  function clear() { setLines([]); setPaused(null) }
  async function save() {
    setSaving(true)
    try {
      if (await exportTextFile('logcat.txt', visible.join('\n'))) toast('ログを保存しました')
    } catch (e) { fail(e) } finally { setSaving(false) }
  }
  return (
    <section className="panel pad stack" aria-label="Logcat">
      <div className="spread flex-wrap">
        <StatusIndicator tone={running ? 'ok' : 'off'}>
          {running ? paused ? '表示を一時停止中' : '受信中' : '停止中'}
        </StatusIndicator>
        <div className="actions">
          <button disabled={!serial} className="primary" onClick={() => {
            if (!running) clear()
            else setPaused(null)
            setRunning(!running)
          }}>{running ? '受信停止' : '受信開始'}</button>
          <button disabled={!running} onClick={() => setPaused(paused ? null : lines)}>{paused ? '表示再開' : '一時停止'}</button>
          <button disabled={!lines.length} onClick={clear}>クリア</button>
          <button disabled={!visible.length || saving} onClick={save}>表示中のログを保存</button>
          {onAnalyze && <button disabled={!visible.length} onClick={() => onAnalyze(visible.join('\n'))}>
            クラッシュ解析へ送る
          </button>}
        </div>
      </div>
      <div className="row flex-wrap">
        <label>フィルター
          <select value={preset} disabled={!!custom.trim()} onChange={e => { clear(); setPreset(e.target.value as LogcatPreset) }}>
            {Object.entries(labels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </label>
        <label>カスタム<input maxLength={128} disabled={running} placeholder="受信する文字列" value={custom} onChange={e => setCustom(e.target.value)} /></label>
        <label>検索<input type="search" value={query} onChange={e => setQuery(e.target.value)} /></label>
      </div>
      <p className="text-muted-foreground">直近 3,000 行を保持します。受信開始時とフィルター変更時にログを読み直します。</p>
      <pre ref={output} tabIndex={0} aria-label="端末ログ" className="num p-3 bg-surface-1 overflow-auto whitespace-pre-wrap [overflow-wrap:anywhere] h-[40vh]">
        {visible.join('\n') || (query ? '一致するログはありません' : running ? 'ログを待っています' : '受信を開始するとログが表示されます')}
      </pre>
    </section>
  )
}
