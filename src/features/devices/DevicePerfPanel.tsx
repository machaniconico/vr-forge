import { useEffect, useState } from 'react'
import { StatusIndicator, type StatusTone } from '@/components/instruments/StatusIndicator'
import { InlineError } from '@/components/ui/InlineError'
import { app, copyCode, fail, toast } from '@/components/ui/common'
import {
  AUTO_CAPTURE_DURATIONS_SEC, TARGET_REFRESH_RATES, SAMPLE_DEVICE_PERF_SAMPLES, analyzeDevicePerfBudget,
  analyzeDevicePerfTiming, buildDevicePerfBenchmark, buildDevicePerfCiMetricsJson, buildDevicePerfCsv,
  buildDevicePerfMarkdown, questPresets, summarizeDevicePerf, type AutoCaptureDurationSec, type TargetRefreshRate,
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
  const top = Math.ceil(Math.max(120, ...recent.map(s => s.fps ?? 0)) / 30) * 30
  const plotLeft = 12
  const plotRight = 588
  const yAt = (fps: number) => 92 - fps / top * 84
  const points = recent.map(({ fps }, i) => fps == null ? null :
    [plotLeft + i * (plotRight - plotLeft) / Math.max(1, recent.length - 1), yAt(fps)])
  if (!points.some(Boolean)) return <div role="group" aria-label={label}>
    <p className="text-muted-foreground">{samples.length ? 'FPS を取得できませんでした。' :
      running ? '最初の計測結果を待っています。' : '計測を開始すると FPS の推移が表示されます。'}</p>
  </div>
  const budgetY = yAt(targetHz)
  const ticks: { fps: number; y: number }[] = []
  for (const fps of [top, targetHz, 0, 60]) {
    const y = yAt(fps)
    if (ticks.every(tick => Math.abs(tick.y - y) >= 18)) ticks.push({ fps, y })
  }
  return <figure>
    <figcaption className="text-muted-foreground">直近 {recent.length} 件の FPS（0〜{top}、破線: 目標 {targetHz} Hz）</figcaption>
    <div className="flex h-[104px]">
      <div className="relative w-9 shrink-0 num text-muted-foreground">
        {ticks.map(({ fps, y }) => <span key={fps} className="absolute right-1 -translate-y-1/2 text-xs"
          style={{ top: y + '%' }}>{fps}</span>)}
      </div>
      <div className="min-w-0 flex-1">
        <svg role="img" aria-label={label + '。右端が最新です'} className="w-full h-full bg-surface-1 text-accent"
          viewBox="0 0 600 100" preserveAspectRatio="none">
          <g className="text-muted-foreground" stroke="currentColor">
            {ticks.map(({ fps, y }) => fps !== targetHz &&
              <line key={fps} x1={plotLeft} x2={plotRight} y1={y} y2={y} vectorEffect="non-scaling-stroke" opacity="0.25" />)}
            <line x1={plotLeft} x2={plotRight} y1={budgetY} y2={budgetY}
              vectorEffect="non-scaling-stroke" strokeDasharray="4 4" opacity="0.4" />
          </g>
          <path d={points.map((p, i) => p ? (points[i - 1] ? 'L' : 'M') + p.join(' ') : '').join(' ')}
            fill="none" stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke" />
          {points.map((p, i) => p && <circle key={i} cx={p[0]} cy={p[1]} r="2.5" fill="currentColor" />)}
        </svg>
      </div>
      <div className="relative w-20 shrink-0 text-xs num text-muted-foreground" aria-hidden>
        <span className="absolute left-1 -translate-y-1/2 whitespace-nowrap" style={{ top: budgetY + '%' }}>
          目標 {targetHz} Hz
        </span>
      </div>
    </div>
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
  const [autoStopSec, setAutoStopSec] = useState<AutoCaptureDurationSec>(0)
  const [remainingSec, setRemainingSec] = useState(0)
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
  useEffect(() => {
    if (!running || autoStopSec <= 0) {
      setRemainingSec(0)
      return
    }
    const deadline = Date.now() + autoStopSec * 1000
    setRemainingSec(autoStopSec)
    const timer = setInterval(() => {
      const left = Math.max(0, Math.ceil((deadline - Date.now()) / 1000))
      if (left <= 0) {
        clearInterval(timer)
        setRunning(false)
        toast('指定時間のフレーム収集が完了しました')
      } else {
        setRemainingSec(left)
      }
    }, 1000)
    return () => clearInterval(timer)
  }, [running, autoStopSec])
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
  async function saveCiMetrics() {
    setSaving(true)
    try {
      if (await exportTextFile('metrics.json', buildDevicePerfCiMetricsJson(activeSamples, targetHz))) toast('CI 用 metrics.json を保存しました')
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
  const timing = analyzeDevicePerfTiming(activeSamples, targetHz)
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
    ['メモリ / 合計 (MB)', value(latest?.memoryUsedMb, '', 0) + ' / ' + value(latest?.memoryTotalMb, '', 0)],
    ['最大メモリ使用量', value(stats.maxMemoryUsedMb, ' MB', 0)],
    ['バッテリー', value(latest?.batteryPercent, '%', 0)],
    ['温度 / 最高 (℃)', value(latest?.temperatureC) + ' / ' + value(stats.maxTemperatureC)],
  ]
  return <>
    <section className="panel pad stack !gap-2 !py-3 [--text-xs:12px]" aria-label="実機ライブ性能">
      <div className="spread flex-wrap">
        <div className="row flex-wrap">
          <h2>実機ライブ性能</h2>
          <StatusIndicator tone={running ? 'ok' : simulated ? 'warn' : 'off'}>
            {running ? (autoStopSec > 0 ? `計測中（残り ${remainingSec} 秒）` : '計測中') : simulated ? 'サンプル表示中' : '停止中'}
          </StatusIndicator>
        </div>
        <div className="actions">
          <label>目標 Hz<select className="num" value={targetHz} onChange={e => setTargetHz(Number(e.target.value) as TargetRefreshRate)}>
            {TARGET_REFRESH_RATES.map(hz => <option key={hz} value={hz}>{hz} Hz</option>)}
          </select></label>
          <label>自動停止<select className="num" value={autoStopSec} onChange={e => setAutoStopSec(Number(e.target.value) as AutoCaptureDurationSec)}>
            {AUTO_CAPTURE_DURATIONS_SEC.map(sec => <option key={sec} value={sec}>{sec === 0 ? '手動' : `${sec}秒`}</option>)}
          </select></label>
          <button className="primary" title={serial ? undefined : '実機を接続すると計測できます'} disabled={!serial}
            onClick={running ? () => setRunning(false) : startLiveMeasurement}>{running ? '計測停止' : '計測開始'}</button>
          <button aria-pressed={sample} disabled={running || saving} onClick={() => setSample(!sample)}>
            {sample ? 'サンプル計測を終了' : 'サンプル計測で試す'}
          </button>
        </div>
      </div>
      {error && (serial ? <InlineError message={error} retry={startLiveMeasurement} /> :
        <p role="alert" className="text-destructive">{error}</p>)}
      {!serial && !simulated && <p className="text-muted-foreground">実機を接続すると FPS などを計測できます。</p>}
      {(serial || latest) && <>
        <FpsChart samples={activeSamples} running={running} targetHz={targetHz} />
        {latest && <dl className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-2">
          {metrics.map(([label, reading]) => <div key={label}><dt className="text-muted-foreground">{label}</dt><dd className="num">{reading}</dd></div>)}
          <div><dt className="text-muted-foreground">予算判定 ({targetHz} Hz)</dt>
            <dd><StatusIndicator tone={budgetTone}>{budgetLabel}</StatusIndicator></dd></div>
        </dl>}
        {latest && <div className="rounded border bg-surface-1 px-3 py-2 stack !gap-1" aria-label="フレームタイミング診断">
          <dl className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <div><dt className="text-muted-foreground">P99 / ジッター</dt>
              <dd className="num tabular-nums">{value(timing.p99FrameMs, ' ms', 2)} / {value(timing.jitterMs, ' ms', 2)}</dd></div>
            <div><dt className="text-muted-foreground">最大連続超過バースト</dt>
              <dd className="num tabular-nums">{timing.maxConsecutiveOverBudget} 件</dd></div>
            <div><dt className="text-muted-foreground">温度変化 (開始比)</dt>
              <dd className="num tabular-nums">
                {timing.thermalDeltaC == null ? '不明'
                  : (timing.thermalDeltaC >= 0 ? '+' : '') + timing.thermalDeltaC.toFixed(1) + ' ℃'}
                {timing.peakThermalRiseC != null && timing.thermalDeltaC != null && timing.peakThermalRiseC > timing.thermalDeltaC
                  && `（最大 +${timing.peakThermalRiseC.toFixed(1)} ℃）`}
              </dd></div>
          </dl>
          {timing.findings.length > 0 && <ul className="mt-1 list-disc border-t pl-4 pt-1.5 text-xs text-muted-foreground">
            {timing.findings.map(finding => <li key={finding}>{finding}</li>)}
          </ul>}
        </div>}
        <p className="text-xs text-muted-foreground">
          {simulated ? 'サンプル計測の模擬データ（Quest 3・90 Hz 想定）' :
            `履歴 ${samples.length} / 1,800 件 · 端末切替前に保存してください（VrApi / 画面表示間隔から取得）`}
        </p>
        {latest && stats.averageFrameMs == null && <p>フレーム時間がない CSV は Profiler で解析できません。</p>}
      </>}
      <div className="spread flex-wrap border-t pt-2">
        <div className="row flex-wrap">
          <button disabled={!activeSamples.length || saving} onClick={save}>{saving ? '保存中' : 'Profiler CSV 保存'}</button>
          <button disabled={!activeSamples.length || saving}
            onClick={() => void copyCode(buildDevicePerfMarkdown(activeSamples, targetHz, { deviceName, simulated }))}>
            Markdown コピー</button>
          <button disabled={!activeSamples.length || saving} onClick={() => void saveToPortfolio()}>Portfolio に保存</button>
          <button disabled={!activeSamples.length || saving} onClick={() => void saveCiMetrics()}>CI 用 metrics.json 保存</button>
          <button disabled={running || saving} onClick={openProfilerCompare}>Profiler 比較を開く</button>
        </div>
        <div className="ml-auto border-l pl-3">
          <button disabled={!samples.length || sample || running || saving} onClick={() => setSamples([])}>履歴を消去</button>
        </div>
      </div>
    </section>
    {serial && <QuestSettings serial={serial} />}
  </>
}
