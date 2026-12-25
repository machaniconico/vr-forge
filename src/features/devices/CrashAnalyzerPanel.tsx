import { useDeferredValue, useEffect, useId, useMemo, useRef, useState } from 'react'
import { StatusIndicator, type StatusTone } from '@/components/instruments/StatusIndicator'
import { copyCode, digits, fail, FilePickButton, toast } from '@/components/ui/common'
import {
  analyzeCrashLog, buildCrashReportMarkdown, CRASH_SAMPLES, crashCategoryLabels, crashEngineLabels,
  crashSeverityLabels, crashStatusLabels, decodeLogBytes, redactSensitiveLog, type CrashSeverity, type CrashStatus,
} from '@/core/crashAnalyzer'
import { adbDumpRecentLogcat, exportTextFile, getPlatformCapabilities } from '@/lib/tauriBridge'

const statusTones: Record<CrashStatus, StatusTone> = { clean: 'ok', warnings: 'warn', crashed: 'error' }
const severityTones: Record<CrashSeverity, StatusTone> = { critical: 'error', high: 'warn', medium: 'warn', info: 'off' }
const eventPageSize = 25

export function CrashAnalyzerPanel({ rawLog, deviceName, deviceSerial, onLogChange }: {
  rawLog: string
  deviceName?: string
  deviceSerial?: string
  onLogChange: (log: string, newSource?: boolean | 'device') => void
}) {
  const fileId = useId()
  const samplesId = useId()
  const exportHintId = useId()
  const desktop = getPlatformCapabilities().adbDeviceHub
  const [fetching, setFetching] = useState(false)
  const logRead = useRef(0)
  const [fileState, setFileState] = useState({ reading: false, error: '' })
  const [fileSource, setFileSource] = useState<{ name: string; log: string }>()
  const [appVersion, setAppVersion] = useState('')
  const [notes, setNotes] = useState('')
  const [redact, setRedact] = useState(true)
  const [saving, setSaving] = useState(false)
  const deferredLog = useDeferredValue(rawLog)
  const analysis = useMemo(() => analyzeCrashLog(deferredLog), [deferredLog])
  const [eventLimit, setEventLimit] = useState(eventPageSize)
  const [shownAnalysis, setShownAnalysis] = useState(analysis)
  if (shownAnalysis !== analysis) {
    setShownAnalysis(analysis)
    setEventLimit(eventPageSize)
  }
  const report = useMemo(() => analysis.lineCount ? buildCrashReportMarkdown(analysis, {
    deviceName, appVersion, notes, redact,
  }) : '', [analysis, deviceName, appVersion, notes, redact])
  const updating = deferredLog !== rawLog
  const canExport = !!report && !updating
  const shownEvents = Math.min(eventLimit, analysis.findings.length)

  useEffect(() => {
    setFetching(false)
    setFileState(state => state.reading ? { reading: false, error: '' } : state)
    return () => { logRead.current++ }
  }, [])

  function replaceLog(text: string, newSource: boolean | 'device' = false, importedName?: string) {
    logRead.current++
    setFetching(false)
    setFileState({ reading: false, error: '' })
    setFileSource(importedName ? { name: importedName, log: text } : undefined)
    onLogChange(text, newSource)
  }

  async function fetchDeviceLog() {
    if (!desktop || !deviceSerial || fetching || fileState.reading) return
    const request = ++logRead.current
    setFetching(true)
    try {
      const text = await adbDumpRecentLogcat(deviceSerial, 500)
      if (request === logRead.current) replaceLog(text, 'device')
    } catch (error) {
      if (request === logRead.current) {
        setFetching(false)
        fail(error)
      }
    }
  }

  async function readFile(file: File) {
    if (!/\.(?:log|txt)$/i.test(file.name)) {
      setFileState({ reading: false, error: '.log または .txt ファイルを選択してください。' })
      return
    }
    const request = ++logRead.current
    setFileState({ reading: true, error: '' })
    try {
      const content = decodeLogBytes(new Uint8Array(await file.arrayBuffer()))
      if (request === logRead.current) replaceLog(content, true, file.name)
    } catch {
      if (request === logRead.current) setFileState({ reading: false, error: 'ログを読み込めませんでした。ファイルを選び直してください。' })
    }
  }

  async function save() {
    setSaving(true)
    try {
      if (await exportTextFile('crash-report.md', report)) toast('クラッシュレポートを保存しました')
    } catch (error) {
      fail(error)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="split max-[760px]:auto-rows-max">
      <section className="panel scroll pad min-w-0 max-[760px]:max-h-none!" aria-label="ログ入力">
        <div className="stack">
          <h2>ログ入力</h2>
          <button disabled={!desktop || !deviceSerial || fetching || fileState.reading}
            aria-busy={fetching} onClick={fetchDeviceLog}>
            {fetching ? '実機ログを取得中' : '実機から直近ログを取得'}
          </button>
          <p className="text-balance text-muted-foreground">
            {!desktop ? '実機ログの取得はデスクトップ版限定です。' : !deviceSerial
              ? '「実機と APK」で端末を接続し、USB デバッグを許可してください。'
              : '選択中の端末から Logcat の直近 500 行を読み込みます。'}
          </p>
          <div className="grid gap-2" role="group" aria-labelledby={samplesId}>
            <h3 id={samplesId}>サンプルログで試す</h3>
            {CRASH_SAMPLES.map(sample => (
              <button className="justify-start" key={sample.id} onClick={() => replaceLog(sample.log, true)}>{sample.label}</button>
            ))}
          </div>
          <FilePickButton label="ログファイル（.log / .txt）" accept=".log,.txt" disabled={fileState.reading || fetching}
            fileName={fileSource?.log === rawLog ? fileSource.name : undefined} aria-invalid={!!fileState.error} aria-describedby={fileState.error ? fileId : undefined}
            onFileChange={file => void readFile(file)} />
          {fileState.reading && <p role="status">ファイルを読み込み中</p>}
          {fileState.error && <p id={fileId} role="alert" className="text-destructive">{fileState.error}</p>}
          <label className="flex-col items-start">
            クラッシュログ
            <textarea className="num w-full bg-surface-1" rows={8} value={rawLog} spellCheck={false}
              placeholder="Logcat やクラッシュログを貼り付けるか、上のサンプルを選んでください"
              onChange={event => replaceLog(event.target.value)} />
          </label>
          <div className="stack border-t pt-3">
            <h3>レポート情報</h3>
            <label>
              <input type="checkbox" checked={redact} onChange={event => setRedact(event.target.checked)} />
              結果とレポートを匿名化
            </label>
            <label className="flex-col items-start">
              アプリ版
              <input className="w-full" value={appVersion} onChange={event => setAppVersion(event.target.value)} />
            </label>
            <label className="flex-col items-start">
              再現メモ
              <textarea className="w-full" rows={3} value={notes} onChange={event => setNotes(event.target.value)} />
            </label>
          </div>
        </div>
      </section>

      <section className="panel scroll pad min-w-0 max-[760px]:max-h-none!" aria-label="解析結果">
        <div className="stack">
          <div className="spread flex-wrap">
            <h2>解析結果</h2>
            <div role="status">
              {updating ? '解析中' : analysis.lineCount > 0 &&
                <StatusIndicator tone={statusTones[analysis.status]}>{crashStatusLabels[analysis.status]}</StatusIndicator>}
            </div>
          </div>
          {analysis.lineCount > 0 ? (
            <p className="text-muted-foreground">
              {digits(`推定エンジン / ランタイム ${crashEngineLabels[analysis.engine]} · ${analysis.lineCount.toLocaleString()} 行 · ${analysis.findings.length.toLocaleString()} 件`)}
            </p>
          ) : !updating && <p className="text-muted-foreground">ログを入力するか、サンプルを読み込んでください。</p>}

          {shownEvents > 0 && <div className="stack">
            <h3>検出イベント</h3>
            <ul className="stack">
              {analysis.findings.slice(0, shownEvents).map(finding => (
                <li key={finding.id} className="stack border-t pt-3">
                  <div className="row flex-wrap">
                    <span className="level-badge">{crashCategoryLabels[finding.category]}</span>
                    <StatusIndicator tone={severityTones[finding.severity]}>{crashSeverityLabels[finding.severity]}</StatusIndicator>
                    <span className="text-muted-foreground">{digits(`${finding.lineNumber} 行目`)}</span>
                  </div>
                  <h4 className="[overflow-wrap:anywhere]">{finding.title}</h4>
                  <p>{finding.summary}</p>
                  <details>
                    <summary>抜粋トレース</summary>
                    <pre tabIndex={0} aria-label={`${finding.lineNumber} 行目の抜粋`}
                      className="num bg-surface-1 p-3 mt-2 max-h-56 overflow-auto whitespace-pre-wrap [overflow-wrap:anywhere]">
                      {redact ? redactSensitiveLog(finding.snippet.join('\n')) : finding.snippet.join('\n')}
                    </pre>
                  </details>
                  <ul className="list-disc pl-5 text-muted-foreground">
                    {finding.hints.map(hint => <li key={hint}>{hint}</li>)}
                  </ul>
                </li>
              ))}
            </ul>
            {shownEvents < analysis.findings.length &&
              <button onClick={() => setEventLimit(eventLimit + eventPageSize)}>
                {digits(`さらに表示（${shownEvents} / ${analysis.findings.length} 件）`)}
              </button>}
          </div>}

          <div className="stack border-t pt-3">
            <div className="spread flex-wrap">
              <h3>バグレポート Markdown</h3>
              <div className="actions">
                <button disabled={!canExport} aria-describedby={!report ? exportHintId : undefined}
                  onClick={() => void copyCode(report)}>コピー</button>
                <button className={report ? 'primary' : undefined} disabled={!canExport || saving}
                  aria-describedby={!report ? exportHintId : undefined} onClick={() => void save()}>
                  {saving ? '保存中' : 'Markdown を保存'}
                </button>
              </div>
            </div>
            {report && <textarea className="num w-full" rows={10} readOnly value={report}
              aria-label="バグレポート Markdown プレビュー" spellCheck={false} />}
            {!report && <p id={exportHintId} className="text-muted-foreground">
              {updating ? 'ログを解析しています。' : 'ログの解析後にコピーと保存が使えます。'}
            </p>}
          </div>
        </div>
      </section>
    </div>
  )
}
