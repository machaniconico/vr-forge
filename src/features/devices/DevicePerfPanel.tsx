import { useEffect, useState } from 'react'
import { StatusIndicator, type StatusTone } from '@/components/instruments/StatusIndicator'
import { InlineError } from '@/components/ui/InlineError'
import { app, copyCode, fail, toast } from '@/components/ui/common'
import {
  TARGET_REFRESH_RATES, SAMPLE_DEVICE_PERF_SAMPLES, analyzeDevicePerfBudget, buildDevicePerfBenchmark,
  buildDevicePerfCsv, buildDevicePerfMarkdown, questPresets, summarizeDevicePerf, type TargetRefreshRate,
} from '@/core/devicePerf'
import { errorMessage } from '@/core/display'
import { PROFILER_CATEGORY } from '@/data/catalog'
import { adbApplyQuestTuning, adbSampleDevicePerf, exportTextFile, type DevicePerfSample, type QuestTuningRequest } from '@/lib/tauriBridge'

const levels = [0, 1, 2, 3, 4]
const sizes = Array.from({ length: 33 }, (_, i) => 1024 + i * 64)
const fields = [
  ['refreshRate', '更新頻度 (Hz)', [72, 80, 90, 120]],
  ['foveationLevel', '固定フォービエーション', levels],
  ['cpuLevel', 'CPU レベル', levels],
  ['gpuLevel', 'GPU レベル', levels],
  ['textureWidth', 'テクスチャ幅 (px)', sizes],
  ['textureHeight', 'テクスチャ高さ (px)', sizes],
] as const

function QuestSettings({ serial }: { serial: string }) {
  const [request, setRequest] = useState<QuestTuningRequest>(questPresets[0].request)
  const [busy, setBusy] = useState(false)
  const selected = questPresets.findIndex(p => fields.every(([key]) => request[key] === p.request[key]))
  async function apply() {
    setBusy(true)
    try {
      const result = await adbApplyQuestTuning(serial, request)
      toast('Quest に ' + result.length + ' 件の設定を適用しました')
    } catch (e) { fail(e) } finally { setBusy(false) }
  }
  return <section className="panel pad stack" aria-label="Quest 実行時チューニング">
    <div className="spread flex-wrap">
      <h2>Quest 実行時チューニング</h2>
      <label>プリセット<select value={selected} disabled={busy} onChange={e => setRequest(questPresets[Number(e.target.value)].request)}>
        <option value={-1} disabled>個別設定</option>
        {questPresets.map((p, i) => <option key={p.label} value={i}>{p.label}</option>)}
      </select></label>
    </div>
    <div className="grid gap-3 lg:grid-cols-2">
      {fields.map(([key, label, options]) => <label key={key} className="justify-between flex-wrap">{label}
        <select className="num" disabled={busy} value={request[key] ?? ''} onChange={e =>
          setRequest({ ...request, [key]: e.target.value ? Number(e.target.value) : undefined })}>
          <option value="">変更なし</option>
          {options.map(n => <option key={n}>{n}</option>)}
        </select>
      </label>)}
    </div>
    <div className="spread flex-wrap">
      <p className="text-muted-foreground">反映される項目は機種や OS によって異なります。</p>
      <button disabled={busy || !Object.values(request).some(v => v != null)} onClick={apply}>{busy ? '適用中' : 'Quest に適用'}</button>
    </div>
  </section>
}

function FpsChart({ samples, running, targetHz }: { samples: DevicePerfSample[]; running: boolean; targetHz: number }) {
  const recent = samples.slice(-60)
  const latest = recent.at(-1)?.fps
  const reading = latest != null ? '最新 ' + value(latest) + ' FPS' : running ? '計測中' : 'データなし'
  const label = 'FPS の推移。' + reading
  const top = Math.ceil(Math.max(120, ...recent.map(s => s.fps ?? 0)))
  const points = recent.map(({ fps }, i) => fps == null ? null :
    [4 + i * 592 / Math.max(1, recent.length - 1), 96 - fps / top * 92])
  if (!points.some(Boolean)) return <div role="group" aria-label={label}>
    <p className="text-muted-foreground">{samples.length ? 'FPS を取得できませんでした。' :
      running ? '最初の計測結果を待っています。' : '計測を開始すると FPS の推移が表示されます。'}</p>
  </div>
  const budgetY = 96 - targetHz / top * 92
  return <figure>
    <figcaption className="text-muted-foreground">直近 {recent.length} 件の FPS（0〜{top}、破線: 目標 {targetHz} Hz）</figcaption>
    <svg role="img" aria-label={label + '。右端が最新です'} className="w-full bg-surface-1 text-accent" viewBox="0 0 600 100">
      <line x1={4} x2={596} y1={budgetY} y2={budgetY} className="text-muted-foreground"
        stroke="currentColor" strokeDasharray="4 4" opacity="0.4" />
      <path d={points.map((p, i) => p ? (points[i - 1] ? 'L' : 'M') + p.join(' ') : '').join(' ')}
        fill="none" stroke="currentColor" strokeWidth="2" />
      {points.map((p, i) => p && <circle key={i} cx={p[0]} cy={p[1]} r="2.5" fill="currentColor" />)}
    </svg>
  </figure>
}

function value(n: number | null | undefined, unit = '', digits = 1) {
  return n == null ? '不明' : n.toFixed(digits) + unit
}

export function DevicePerfPanel({ serial, deviceName }: { serial?: string; deviceName?: string }) {
  const [samples, setSamples] = useState<DevicePerfSample[]>([])
  const [running, setRunning] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [targetHz, setTargetHz] = useState<TargetRefreshRate>(90)
  const [sample, setSample] = useState(false)
  if (!serial && running) setRunning(false)
  useEffect(() => {
    if (!running || !serial) return
    let active = true
    let timer: ReturnType<typeof setTimeout>
    const poll = async () => {
      try {
        const row = await adbSampleDevicePerf(serial)
        if (!active) return
        setSamples(history => [...history.slice(-1799), row])
        timer = setTimeout(poll, 2000)
      } catch (e) {
        if (active) { setError(errorMessage(e)); setRunning(false) }
      }
    }
    void poll()
    return () => { active = false; clearTimeout(timer) }
  }, [running, serial])
  const simulated = sample && !running
  const activeSamples = simulated ? [...SAMPLE_DEVICE_PERF_SAMPLES] : samples
  function startLiveMeasurement() {
    setSample(false)
    setError('')
    setRunning(true)
  }
  async function save() {
    setSaving(true)
    try {
      if (await exportTextFile('device-perf.csv', buildDevicePerfCsv(activeSamples))) toast('計測結果を保存しました')
    } catch (e) { fail(e) } finally { setSaving(false) }
  }
  async function saveToPortfolio() {
    setSaving(true)
    try {
      app().saveBenchmark(buildDevicePerfBenchmark(activeSamples, {
        targetHz, headsetId: app().selectedHeadsetId, deviceName, simulated,
      }))
      await app().savePersistence()
      if (!app().persistenceError) toast('実機ベンチマークを Portfolio に保存しました', true)
    } catch (e) { fail(e) } finally { setSaving(false) }
  }
  function openProfilerCompare() {
    const link = {
      targetTab: 'calculators' as const,
      presetParams: { panel: PROFILER_CATEGORY },
      returnLabel: '実機ライブ性能',
    }
    app().openDeepLink(link)
  }
  const latest = activeSamples.at(-1)
  const stats = summarizeDevicePerf(activeSamples)
  const budget = analyzeDevicePerfBudget(activeSamples, targetHz)
  const budgetTone: StatusTone = budget.status === 'ok' ? 'ok' : budget.status === 'warn' ? 'warn'
    : budget.status === 'critical' ? 'error' : 'off'
  const budgetLabel = budget.status === 'ok' ? '予算内' : budget.status === 'warn' ? '要注意'
    : budget.status === 'critical' ? '超過' : 'データなし'
  const metrics = [
    ['現在の FPS', value(latest?.fps)],
    ['平均 FPS', value(stats.averageFps)],
    ['最小 / 最大 FPS', value(stats.minFps) + ' / ' + value(stats.maxFps)],
    ['平均フレーム時間', value(stats.averageFrameMs, ' ms', 2)],
    ['P95 フレーム時間', value(budget.p95FrameMs, ' ms', 2)],
    ['予算超過率 (%)', value(budget.overBudgetRate, '%')],
    ['メモリ使用 / 合計 (MB)', value(latest?.memoryUsedMb, '', 0) + ' / ' + value(latest?.memoryTotalMb, '', 0)],
    ['最大メモリ使用量', value(stats.maxMemoryUsedMb, ' MB', 0)],
    ['バッテリー', value(latest?.batteryPercent, '%', 0)],
    ['温度 / 最高 (℃)', value(latest?.temperatureC) + ' / ' + value(stats.maxTemperatureC)],
  ]
  return <>
    <section className="panel pad stack" aria-label="実機ライブ性能">
      <div className="spread flex-wrap">
        <h2>実機ライブ性能</h2>
        <label>目標 Hz<select className="num" value={targetHz} onChange={e => setTargetHz(Number(e.target.value) as TargetRefreshRate)}>
          {TARGET_REFRESH_RATES.map(hz => <option key={hz} value={hz}>{hz} Hz</option>)}
        </select></label>
        <div className="actions">
          <StatusIndicator tone={running ? 'ok' : 'off'}>{running ? '計測中' : '停止中'}</StatusIndicator>
          <button className="primary" title={serial ? undefined : '実機を接続すると計測できます'} disabled={!serial}
            onClick={running ? () => setRunning(false) : startLiveMeasurement}>{running ? '計測停止' : '計測開始'}</button>
          <button aria-pressed={sample} disabled={running || saving} onClick={() => setSample(!sample)}>
            {sample ? 'サンプル計測を終了' : 'サンプル計測で試す'}
          </button>
          <button disabled={!activeSamples.length || saving} onClick={save}>{saving ? '保存中' : 'Profiler CSV 保存'}</button>
          <button disabled={!samples.length || sample || running || saving} onClick={() => setSamples([])}>履歴を消去</button>
        </div>
      </div>
      {error && (serial ? <InlineError message={error} retry={startLiveMeasurement} /> :
        <p role="alert" className="text-destructive">{error}</p>)}
      {!serial && <p>接続後は FPS、フレーム時間、温度の推移を計測し、Profiler 用の CSV に保存できます。Quest の設定も変更できます。</p>}
      {simulated && <p className="text-muted-foreground">サンプル計測の模擬データを表示しています（Quest 3・90 Hz 想定）。</p>}
      {(serial || latest) && <>
        <FpsChart samples={activeSamples} running={running} targetHz={targetHz} />
        {latest && <dl className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {metrics.map(([label, reading]) => <div key={label}><dt className="text-muted-foreground">{label}</dt><dd className="num">{reading}</dd></div>)}
          <div><dt className="text-muted-foreground">予算判定 ({targetHz} Hz)</dt>
            <dd><StatusIndicator tone={budgetTone}>{budgetLabel}</StatusIndicator></dd></div>
        </dl>}
        <p className="text-muted-foreground">履歴 {activeSamples.length} / 1,800 件。このタブの表示中に計測します。端末を切り替える前に保存してください。FPS は VrApi または画面表示間隔から取得します。</p>
        {latest && stats.averageFrameMs == null && <p>フレーム時間がない CSV は Profiler で解析できません。</p>}
      </>}
      <div className="actions flex-wrap">
        <button disabled={!activeSamples.length || saving}
          onClick={() => void copyCode(buildDevicePerfMarkdown(activeSamples, targetHz, { deviceName, simulated }))}>
          Markdown コピー</button>
        <button disabled={!activeSamples.length || saving} onClick={() => void saveToPortfolio()}>Portfolio に保存</button>
        <button disabled={running || saving} onClick={openProfilerCompare}>Profiler 比較を開く</button>
      </div>
    </section>
    {serial && <QuestSettings serial={serial} />}
  </>
}
