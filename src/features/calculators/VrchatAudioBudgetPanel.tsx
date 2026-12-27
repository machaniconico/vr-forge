import { useEffect, useRef, useState } from 'react'
import { Copy, Download } from 'lucide-react'
import { StatusIndicator } from '@/components/instruments/StatusIndicator'
import { copyCode, digits, fail, toast } from '@/components/ui/common'
import { unityEntry } from '@/core/unityDirectDeploy'
import { buildUnityPackage, unityPackageStem } from '@/core/unityPackage'
import {
  VRCHAT_AUDIO_BUDGETS, VRCHAT_AUDIO_COMPRESSIONS, VRCHAT_AUDIO_LIMITS,
  VRCHAT_AUDIO_LOAD_TYPES, VRCHAT_AUDIO_PRESETS, VRCHAT_AUDIO_SAMPLE_RATES,
  VRCHAT_AUDIO_STATUS_LABELS, VRCHAT_AUDIO_TARGET_LABELS, VRCHAT_AUDIO_TARGETS,
  buildAttenuationCurve, evaluateVrchatAudioBudget, formatAudioReduction, generateVrchatAudioBundle, normalizeVrchatAudioInput,
  type AudioCompression, type AudioLoadType, type AudioSampleRate, type AudioTarget, type AudioThreshold,
  type VrchatAudioBudgetInput, type VrchatAudioBudgetReport, type VrchatAudioOptimizeConfig,
  type VrchatAudioSourcesConfig, type VrchatVoiceConfig,
} from '@/core/vrchatAudioBudget'
import { exportTextFile, exportUnityPackage } from '@/lib/tauriBridge'
import { CodeHighlight } from '../studio/CodeHighlight'

const tones = { ok: 'ok', warn: 'warn', over: 'error' } as const
const statusColors = { ok: 'text-success', warn: 'text-warning', over: 'text-destructive' } as const
const actions = ['.unitypackage 保存', 'Editor C# 保存', 'U# 保存', 'Markdown 保存', 'コピー'] as const

const displayNumber = (value: number) => {
  const n = Math.round((Number.isFinite(value) ? value : 0) * 100) / 100
  if (Number.isInteger(n)) return String(n)
  return n.toFixed(2).replace(/\.?0+$/, '')
}

const sampleRateLabels: Readonly<Record<AudioSampleRate, string>> = {
  22050: '22050 Hz（軽量）',
  44100: '44100 Hz（標準）',
  48000: '48000 Hz（高品位）',
}

const compressionLabels: Readonly<Record<AudioCompression, string>> = {
  Vorbis: 'Vorbis',
  ADPCM: 'ADPCM',
  PCM: 'PCM（非圧縮）',
}

const loadTypeLabels: Readonly<Record<AudioLoadType, string>> = {
  Streaming: 'Streaming',
  CompressedInMemory: 'CompressedInMemory',
  DecompressOnLoad: 'DecompressOnLoad',
}

function AttenuationChart({ report }: { report: VrchatAudioBudgetReport }) {
  const chartRef = useRef<HTMLElement>(null)
  const [chartWidth, setChartWidth] = useState(464)
  useEffect(() => {
    const chart = chartRef.current
    if (!chart || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(([entry]) =>
      setChartWidth(Math.max(180, Math.floor(entry.contentRect.width))))
    observer.observe(chart)
    return () => observer.disconnect()
  }, [])

  const voice = report.input.voice
  const curve = buildAttenuationCurve(voice.nearMeters, voice.farMeters, 40)
  const maxDistance = curve[curve.length - 1].distanceM
  const left = 66
  const right = chartWidth - 28
  const top = 42
  const bottom = 158
  const x = (distanceM: number) => left + (distanceM / maxDistance) * (right - left)
  const y = (gain: number) => bottom - gain * (bottom - top)
  const points = curve.map(point => x(point.distanceM) + ',' + y(point.gainLinear)).join(' ')
  const nearX = x(voice.nearMeters)
  const farX = x(voice.farMeters)
  const areaPoints = left + ',' + bottom + ' ' + points + ' ' + right + ',' + bottom
  return <figure ref={chartRef} className="grid gap-2">
    <figcaption><h3>距離減衰カーブ</h3></figcaption>
    <svg viewBox={`0 0 ${chartWidth} 184`} role="img" className="num block h-[184px] w-full" fontSize={11}
      aria-label={`距離減衰カーブ。Near ${displayNumber(voice.nearMeters)} m までは 0 dB、Far ${displayNumber(voice.farMeters)} m で無音。0m から ${displayNumber(maxDistance)}m を ${curve.length} 点で表示`}>
      <text x={left} y={16} fill="var(--color-warning)">Near {displayNumber(voice.nearMeters)} m</text>
      <text x={right} y={32} textAnchor="end" fill="var(--color-muted-foreground)">
        Far {displayNumber(voice.farMeters)} m
      </text>
      <text transform={`translate(14 ${(top + bottom) / 2}) rotate(-90)`}
        textAnchor="middle" fill="var(--color-muted-foreground)">Gain (0〜1)</text>
      {[0, 0.25, 0.5, 0.75, 1].map(value => <g key={value}>
        <line x1={left} x2={right} y1={y(value)} y2={y(value)}
          stroke="var(--color-border)" vectorEffect="non-scaling-stroke" />
        <text x={left - 8} y={y(value) + 4} textAnchor="end" fill="var(--color-muted-foreground)">
          {value.toFixed(2)}
        </text>
      </g>)}
      <line x1={left} x2={left} y1={top} y2={bottom}
        stroke="var(--color-border-strong)" vectorEffect="non-scaling-stroke" />
      <line x1={left} x2={right} y1={bottom} y2={bottom}
        stroke="var(--color-border-strong)" vectorEffect="non-scaling-stroke" />
      {[0, maxDistance / 2, maxDistance].map(value => <text key={value}
        x={x(value)} y={bottom + 18} textAnchor="middle" fill="var(--color-muted-foreground)">
        {displayNumber(value)} m
      </text>)}
      <polygon points={areaPoints} fill="var(--color-accent)" fillOpacity="0.12" />
      <polyline points={points} fill="none" stroke="var(--color-accent)" strokeWidth="2"
        vectorEffect="non-scaling-stroke" />
      <line x1={nearX} x2={nearX} y1={top} y2={bottom}
        stroke="var(--color-warning)" strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />
      <line x1={farX} x2={farX} y1={top} y2={bottom}
        stroke="var(--color-muted-foreground)" strokeDasharray="1 3" vectorEffect="non-scaling-stroke" />
    </svg>
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
      <li className="flex items-center gap-1.5"><span aria-hidden className="w-4 border-t-2 border-accent" />減衰カーブ</li>
      <li className="flex items-center gap-1.5"><span aria-hidden className="w-4 border-t border-dashed border-warning" />Near</li>
      <li className="flex items-center gap-1.5"><span aria-hidden className="w-4 border-t border-dotted border-muted-foreground" />Far</li>
    </ul>
  </figure>
}

function AudioBudgetMeter({ platform, label, value, budget, unit }: {
  platform: string
  label: string
  value: number
  budget: AudioThreshold
  unit: string
}) {
  const usage = 100 * value / budget.limit
  const percent = usage.toFixed(1) + '%'
  const fill = value > budget.limit ? 'bg-destructive' : value > budget.warn ? 'bg-warning' : 'bg-success'
  const amount = `${value.toFixed(2)} / ${budget.limit.toFixed(2)} ${unit}`
  return <div className="grid gap-1">
    <div className="flex flex-wrap items-baseline justify-between gap-x-2 text-xs text-muted-foreground">
      <span>{label}</span>
      <span className="num tabular-nums">{percent}</span>
    </div>
    <div className="num text-sm tabular-nums">{amount}</div>
    <div role="meter" aria-label={platform + ' ' + label} aria-valuemin={0} aria-valuemax={budget.limit}
      aria-valuenow={Math.min(value, budget.limit)} aria-valuetext={`${amount} (${percent})`}
      className="h-1.5 min-h-[6px] overflow-hidden rounded bg-surface-3">
      <div className={`h-full ${fill}`} style={{ width: Math.min(100, usage) + '%' }} />
    </div>
  </div>
}

export function VrchatAudioExport({ input, report, initialPreview = 0 }: {
  input: VrchatAudioBudgetInput
  report: VrchatAudioBudgetReport
  initialPreview?: number
}) {
  const [preview, setPreview] = useState(initialPreview)
  const [busy, setBusy] = useState('')
  const files = generateVrchatAudioBundle(report)
  const file = files[Math.min(Math.max(0, preview), files.length - 1)] ?? files[0]

  async function run(action: typeof actions[number]) {
    setBusy(action)
    try {
      if (action === 'コピー') return await copyCode(file.content)
      if (action === '.unitypackage 保存') {
        const stem = unityPackageStem(input.worldName, 'WorldAudio')
        const rootFolder = 'Assets/VRForge/Audio/' + stem
        const entries = files.map(({ filename, content }) => unityEntry({ relativePath: filename, content }))
        const pkg = buildUnityPackage(entries, { rootFolder })
        if (await exportUnityPackage(stem + '_Audio.unitypackage', pkg.bytes)) {
          toast('Unity パッケージを保存しました')
        }
      } else {
        const index = action === 'Editor C# 保存' ? 0 : action === 'U# 保存' ? 1 : 2
        const selected = files[index] ?? files[0]
        if (await exportTextFile(selected.filename, selected.content)) {
          toast(selected.filename + ' を保存しました')
        }
      }
    } catch (error) { fail(error) }
    finally { setBusy('') }
  }

  return <section className="stack border-t pt-4">
    <h3>Unity 用に書き出し</h3>
    <p className="text-sm text-muted-foreground">
      音声設定の監査用 Editor C#、UdonSharp のボイス設定スクリプト、Before / After レポートを書き出します。
    </p>
    <label className="field">プレビュー・コピー対象
      <select value={preview} onChange={e => setPreview(e.target.selectedIndex)}>
        {files.map((f, i) => <option key={f.filename} value={i}>{f.filename}</option>)}
      </select>
    </label>
    <div className="actions">
      {actions.map((action, i) => <button key={action} type="button" className={i === 0 ? 'primary' : ''} disabled={!!busy}
        onClick={() => void run(action)}>
        {action === 'コピー' ? <Copy size={16} aria-hidden /> : <Download size={16} aria-hidden />}
        {busy === action ? action + '中' : action}
      </button>)}
    </div>
    <CodeHighlight code={file.content} language={file.language} label={file.filename} />
  </section>
}

type VoiceNumberKey = 'gainDb' | 'nearMeters' | 'farMeters' | 'volumetricRadius' | 'playerCount' | 'activeSpeakers'
type SourceNumberKey = 'spatialSourceCount' | 'avatarAudioSources' | 'bgmClipMinutes' | 'sfxClipCount' | 'vorbisQuality'

export function VrchatAudioBudgetPanel({
  initialPresetId,
  initialInput,
}: {
  initialPresetId?: string
  initialInput?: VrchatAudioBudgetInput
}) {
  const seedPresetId = initialInput ? initialInput.id : (initialPresetId ?? VRCHAT_AUDIO_PRESETS[0].id)
  const seedPreset = VRCHAT_AUDIO_PRESETS.find(p => p.id === seedPresetId)
  const seedInput = initialInput ?? seedPreset ?? VRCHAT_AUDIO_PRESETS[0]
  const [input, setInput] = useState<VrchatAudioBudgetInput>(() => normalizeVrchatAudioInput(seedInput))
  const [preset, setPreset] = useState(seedPreset ? seedPreset.id : '')
  const normalized = normalizeVrchatAudioInput(input)
  const report = evaluateVrchatAudioBudget(normalized)

  function update(patch: Partial<VrchatAudioBudgetInput>) {
    setPreset('')
    setInput(current => ({ ...current, ...patch }))
  }
  function updateVoice(patch: Partial<VrchatVoiceConfig>) {
    setPreset('')
    setInput(current => ({ ...current, voice: { ...current.voice, ...patch } }))
  }
  function updateSources(patch: Partial<VrchatAudioSourcesConfig>) {
    setPreset('')
    setInput(current => ({ ...current, sources: { ...current.sources, ...patch } }))
  }
  function updateOptimize(patch: Partial<VrchatAudioOptimizeConfig>) {
    setPreset('')
    setInput(current => ({ ...current, optimize: { ...current.optimize, ...patch } }))
  }

  const voice = normalized.voice
  const sources = normalized.sources
  const optimize = normalized.optimize
  const after = report.after
  const summary = [
    { title: '音声 RAM 削減', item: report.reductions.ramMb, unit: 'MB' },
    { title: 'Quest CPU 削減', item: report.reductions.questCpuMs, unit: 'ms' },
  ]
  const pcBudget = VRCHAT_AUDIO_BUDGETS.pc
  const questBudget = VRCHAT_AUDIO_BUDGETS.quest
  const statusCards = [
    {
      key: 'pc', name: 'PC', status: after.pcStatus,
      ram: after.totalRamMb, cpu: after.pcCpuMs, budget: pcBudget,
    },
    {
      key: 'quest', name: 'Quest', status: after.questStatus,
      ram: after.totalRamMb, cpu: after.questCpuMs, budget: questBudget,
    },
  ]

  function voiceField(key: VoiceNumberKey, label: string, step: number, max?: number) {
    const limits = VRCHAT_AUDIO_LIMITS[key]
    return <label className="field min-w-0">{label}
      <input className="num" type="number" min={limits[0]} max={max ?? limits[1]} step={step}
        value={Number.isFinite(voice[key]) ? voice[key] : ''}
        onChange={e => updateVoice({ [key]: e.target.valueAsNumber })}
        onBlur={() => { if (voice[key] !== normalized.voice[key]) updateVoice({ [key]: normalized.voice[key] }) }} />
    </label>
  }

  function sourceField(key: SourceNumberKey, label: string, step: number, disabled = false) {
    const limits = VRCHAT_AUDIO_LIMITS[key]
    return <label className="field min-w-0">{label}
      <input className="num" type="number" min={limits[0]} max={limits[1]} step={step} disabled={disabled}
        value={Number.isFinite(sources[key]) ? sources[key] : ''}
        onChange={e => updateSources({ [key]: e.target.valueAsNumber })}
        onBlur={() => { if (sources[key] !== normalized.sources[key]) updateSources({ [key]: normalized.sources[key] }) }} />
    </label>
  }

  return <div className="split">
    <section className="panel scroll pad min-w-0">
      <div className="stack">
        <h2>VRChat オーディオ・ボイス設計</h2>
        <label className="field">プリセット
          <select value={preset} title={VRCHAT_AUDIO_PRESETS.find(p => p.id === preset)?.name ?? 'カスタム'} onChange={e => {
            const selected = VRCHAT_AUDIO_PRESETS.find(p => p.id === e.target.value)
            if (selected) {
              setInput(normalizeVrchatAudioInput(selected))
              setPreset(selected.id)
            }
          }}>
            <option value="" disabled>カスタム</option>
            {VRCHAT_AUDIO_PRESETS.map(p => <option key={p.id} value={p.id} title={p.name}>{p.name}</option>)}
          </select>
        </label>
        <label className="field">ワールド名
          <input value={input.worldName} placeholder="WorldAudio" onChange={e => update({ worldName: e.target.value })} />
        </label>
        <label className="field">ターゲット
          <select value={normalized.target} onChange={e => update({ target: e.target.value as AudioTarget })}>
            {VRCHAT_AUDIO_TARGETS.map(target =>
              <option key={target} value={target}>{VRCHAT_AUDIO_TARGET_LABELS[target]}</option>)}
          </select>
        </label>

        <h3 className="border-t pt-3">ボイス減衰</h3>
        <div className="grid grid-cols-2 items-end gap-2">
          {voiceField('gainDb', 'Voice Gain (dB)', 1)}
          {voiceField('nearMeters', 'Near 距離 (m)', 0.5)}
          {voiceField('farMeters', 'Far 距離 (m)', 0.5)}
          {voiceField('volumetricRadius', 'Volumetric Radius (m)', 0.5)}
          {voiceField('playerCount', 'インスタンス人数', 1)}
          {voiceField('activeSpeakers', '同時話者数', 1, voice.playerCount)}
        </div>
        <label className="row"><input type="checkbox" checked={voice.lowpass}
          onChange={e => updateVoice({ lowpass: e.target.checked })} />Lowpass を有効化</label>

        <h3 className="border-t pt-3">音源・圧縮設定</h3>
        <div className="grid grid-cols-2 items-end gap-2">
          {sourceField('spatialSourceCount', '空間音源数', 1)}
          {sourceField('avatarAudioSources', 'アバター音源数', 1)}
          {sourceField('bgmClipMinutes', 'BGM クリップ長 (分)', 0.5)}
          {sourceField('sfxClipCount', 'SFX クリップ数', 1)}
          {sourceField('vorbisQuality', 'Vorbis 品質', 5, sources.compression !== 'Vorbis')}
        </div>
        <label className="field">サンプルレート
          <select value={sources.sampleRateHz}
            onChange={e => updateSources({ sampleRateHz: Number(e.target.value) as AudioSampleRate })}>
            {VRCHAT_AUDIO_SAMPLE_RATES.map(rate =>
              <option key={rate} value={rate}>{sampleRateLabels[rate]}</option>)}
          </select>
        </label>
        <label className="field">圧縮形式
          <select value={sources.compression}
            onChange={e => updateSources({ compression: e.target.value as AudioCompression })}>
            {VRCHAT_AUDIO_COMPRESSIONS.map(compression =>
              <option key={compression} value={compression}>{compressionLabels[compression]}</option>)}
          </select>
        </label>
        <label className="field">ロード方式
          <select value={sources.loadType}
            onChange={e => updateSources({ loadType: e.target.value as AudioLoadType })}>
            {VRCHAT_AUDIO_LOAD_TYPES.map(loadType =>
              <option key={loadType} value={loadType}>{loadTypeLabels[loadType]}</option>)}
          </select>
        </label>
        <label className="row"><input type="checkbox" checked={sources.forceToMono}
          onChange={e => updateSources({ forceToMono: e.target.checked })} />音源を Mono 化</label>

        <h3 className="border-t pt-3">最適化レバー（After）</h3>
        <label className="row"><input type="checkbox" checked={optimize.forceStreamingBgm}
          onChange={e => updateOptimize({ forceStreamingBgm: e.target.checked })} />
          BGM を Streaming 固定（0.5 MB バッファ）</label>
        <label className="row"><input type="checkbox" checked={optimize.forceMonoSfx}
          onChange={e => updateOptimize({ forceMonoSfx: e.target.checked })} />
          SFX を Mono 化</label>
        <label className="row"><input type="checkbox" checked={optimize.capSpatialSources}
          onChange={e => updateOptimize({ capSpatialSources: e.target.checked })} />
          空間音源を上限化（PC 6 / Quest 4）</label>
        <label className="row"><input type="checkbox" checked={optimize.useVorbisQuality70}
          onChange={e => updateOptimize({ useVorbisQuality70: e.target.checked })} />
          Vorbis 品質を 70 以下に設定</label>
        <p className="text-sm text-muted-foreground">
          右側の Before / After は、上記の最適化レバーを適用した後の推定値です。
        </p>
      </div>
    </section>

    <section className="panel scroll pad min-w-0" aria-label="VRChat オーディオ・ボイス予算の評価" tabIndex={0}>
      <div className="stack">
        <div className="stack" role="status">
          <div className="spread flex-wrap gap-2">
            <h2>オーディオ・ボイス予算</h2>
            <StatusIndicator tone={tones[report.status]}>{VRCHAT_AUDIO_STATUS_LABELS[report.status]}</StatusIndicator>
          </div>
          <p className="text-sm text-muted-foreground">
            {VRCHAT_AUDIO_TARGET_LABELS[normalized.target]} / {sources.compression} / {sources.loadType} / {sources.sampleRateHz} Hz{' / '}
            {normalized.target === 'both'
              ? `同時ボイス PC ${after.pcConcurrentVoices} 本 / Quest ${after.questConcurrentVoices} 本（話者 ${voice.activeSpeakers}）`
              : `同時ボイス ${after.concurrentVoices} 本（話者 ${voice.activeSpeakers} + 空間音源 ${after.settings.spatialSourceCount}）`}
          </p>
        </div>

        <dl className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,11rem),1fr))] gap-2">
          {statusCards.map(card => <div key={card.key} className="rounded border bg-surface-0 p-3">
            <dt className="spread flex-wrap text-sm text-muted-foreground">
              <span>{card.name} ステータス</span>
              <span className={`shrink-0 ${statusColors[card.status]}`}>{VRCHAT_AUDIO_STATUS_LABELS[card.status]}</span>
            </dt>
            <dd className="mt-2 grid gap-2">
              <AudioBudgetMeter platform={card.name} label="音声 RAM" value={card.ram} budget={card.budget.ramMb} unit="MB" />
              <AudioBudgetMeter platform={card.name} label="CPU" value={card.cpu} budget={card.budget.cpuMs} unit="ms" />
            </dd>
          </div>)}
        </dl>

        <h3>Before → After 削減</h3>
        <dl className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,11rem),1fr))] gap-2">
          {summary.map(({ title, item, unit }) => <div key={title} className="rounded border bg-surface-0 p-3">
            <dt className="text-sm text-muted-foreground">{title}</dt>
            <dd className="num tabular-nums">
              <span>{displayNumber(item.before)} → {displayNumber(item.after)}</span>{' '}
              <span className="text-muted-foreground">{unit}</span>
              <div className={`mt-1 text-sm ${item.saved > 0 ? 'text-success' : 'text-muted-foreground'}`}>
                {formatAudioReduction(item.saved)} {unit}（{formatAudioReduction(item.percent)}%）
              </div>
            </dd>
          </div>)}
        </dl>

        <AttenuationChart report={report} />

        <h3>Before / After 比較</h3>
        <div className="overflow-x-auto" role="region" aria-label="Before / After 比較" tabIndex={0}>
          <table aria-label="VRChat オーディオ・ボイスの Before / After 比較">
            <thead><tr>
              <th scope="col">項目</th>
              <th scope="col" className="text-right">Before</th>
              <th scope="col" className="text-right">After</th>
              <th scope="col" className="text-right">削減量</th>
            </tr></thead>
            <tbody>
              {report.breakdown.map(row => <tr key={row.key}>
                <th scope="row">{row.label}</th>
                <td className="num text-right tabular-nums">{displayNumber(row.before)} {row.unit}</td>
                <td className="num text-right tabular-nums">{displayNumber(row.after)} {row.unit}</td>
                <td className="num text-right tabular-nums">
                  {formatAudioReduction(row.before - row.after)} {row.unit}
                </td>
              </tr>)}
            </tbody>
          </table>
        </div>

        <h3>警告</h3>
        {report.warnings.length > 0
          ? <ul className="stack list-disc pl-5">{report.warnings.map(warning =>
            <li key={warning} className="text-warning">{digits(warning)}</li>)}</ul>
          : <p className="text-sm text-muted-foreground">現在の設定に警告はありません。</p>}
        {report.errors.length > 0 && <div role="alert" className="text-sm text-warning">
          <ul className="stack list-disc pl-5">{report.errors.map(error => <li key={error}>{digits(error)}</li>)}</ul>
        </div>}

        <h3>改善提案</h3>
        {report.recommendations.length === 1
          ? <p className="rounded border bg-surface-0 p-3">{digits(report.recommendations[0])}</p>
          : <ol className="list-decimal space-y-1 pl-5">{report.recommendations.map(tip =>
            <li key={tip}>{digits(tip)}</li>)}</ol>}
        <p className="text-sm text-muted-foreground">{report.assumption}</p>

        <VrchatAudioExport input={normalized} report={report} />
      </div>
    </section>
  </div>
}
