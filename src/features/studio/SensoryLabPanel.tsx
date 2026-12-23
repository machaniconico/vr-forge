import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react'
import { Copy, Download, Play, Plus, Square, Trash2 } from 'lucide-react'
import { StatusIndicator } from '@/components/instruments/StatusIndicator'
import { app, fail, toast } from '@/components/ui/common'
import { engines, type Engine } from '@/core/actionMap'
import type { GeneratedFile } from '@/core/generators'
import {
  HAPTIC_PRESETS, generateHapticExport, hapticFormats, normalizeHapticClip,
  type HapticFormat, type HapticKeyframe, type HapticPreset,
} from '@/core/haptics'
import { safeName } from '@/core/safeName'
import {
  computeSpatialGain, generateSpatialAudioExport, normalizeSpatial, sampleAttenuationCurve,
  spatialRanges, type SpatialAudioParams,
} from '@/core/spatialAudio'
import { clamp } from '@/core/spatialMath'
import { exportTextFile } from '@/lib/tauriBridge'
import { useAppStore, type StudioSession } from '@/store/useAppStore'
import { CodeHighlight } from './CodeHighlight'
import { startPreview, tones, type Tone } from './spatialPreview'

type Draft = NonNullable<StudioSession['sensory']>
export const initialSensory: Draft = {
  mode: 'audio', engine: 'webxr', audioName: 'Beacon',
  params: { x: 2, y: 0, z: -3, distanceModel: 'inverse', refDistance: 1, maxDistance: 10, rolloffFactor: 1, occlusionDb: 0 },
  preset: 'ui-click', drafts: {}, format: 'meta-haptic', clipName: 'Feedback',
}
type EditorProps = { draft: Draft; update: (changes: Partial<Draft>) => void }

function NumberField({ label, value, min, max, step, change }: {
  label: string; value: number; min: number; max: number; step: number; change: (n: number) => void
}) {
  const [text, setText] = useState<string>()
  return <label className="field min-w-0">{label}
    <input type="number" className="num w-full" min={min} max={max} step={step} value={text ?? value}
      onChange={e => {
        setText(e.target.value)
        const n = e.target.valueAsNumber
        if (Number.isFinite(n)) change(clamp(step === 1 ? Math.round(n) : n, min, max))
      }} onBlur={() => setText(undefined)} />
  </label>
}

function ExportPanel({ file, name, rename, children, note, blocked }: {
  file: GeneratedFile; name: string; rename: (name: string) => void; children: ReactNode; note: string; blocked?: boolean
}) {
  const [busy, setBusy] = useState(false)
  async function output(copy: boolean) {
    setBusy(true)
    try {
      if (copy) {
        await navigator.clipboard.writeText(file.content)
        toast('コピーしました')
      } else {
        const path = await exportTextFile(file.filename, file.content)
        if (path) toast(path)
      }
    } catch (error) { fail(error) }
    finally { setBusy(false) }
  }
  return <section className="stack border-t pt-4">
    <div className="spread flex-wrap">
      <div className="row flex-wrap">
        <label className="row">出力名<input className="num w-36" maxLength={64} value={name}
          onChange={e => rename(e.target.value)} /></label>
        {name !== safeName(name) && <small className="break-all">変換後 {safeName(name)}</small>}
        <label className="row">出力先{children}</label>
      </div>
      <div className="actions">
        {busy && <span role="status">処理中</span>}
        <button disabled={busy || blocked} onClick={() => void output(true)}><Copy />コピー</button>
        <button disabled={busy || blocked} onClick={() => void output(false)}><Download />ファイル保存</button>
      </div>
    </div>
    {blocked ? <p role="status">異なる時刻にキーフレームを2つ以上設定してください。</p> : <>
      <p className="text-muted-foreground">{note}</p>
      <h3 className="num break-all">{file.filename}</h3>
      <div className="column h-80 max-h-[40vh] shrink-0 mb-2"><CodeHighlight key={file.language} code={file.content}
        language={file.language} label={file.filename} /></div>
    </>}
  </section>
}

function Audition({ params }: { params: SpatialAudioParams }) {
  const [tone, setTone] = useState<Tone>('sine')
  const [status, setStatus] = useState<'待機中' | '起動中' | '試聴中' | '試聴できません'>('待機中')
  const current = useRef<ReturnType<typeof startPreview> | null>(null)
  function release() {
    current.current?.stop()
    current.current = null
  }
  useEffect(() => release, [])
  useEffect(() => current.current?.update(params), [params])
  function toggle() {
    if (current.current) {
      release()
      setStatus('待機中')
      return
    }
    try {
      const player = startPreview(tone, params)
      current.current = player
      setStatus('起動中')
      player.ready.then(() => {
        if (current.current === player) setStatus('試聴中')
      }, () => {
        if (current.current !== player) return
        release()
        setStatus('試聴できません')
      })
    } catch { setStatus('試聴できません') }
  }
  const active = status === '試聴中' || status === '起動中'
  return <div className="row flex-wrap">
    <label className="row">テスト音源
      <select value={tone} disabled={active} onChange={e => setTone(e.target.value as Tone)}>
        {Object.entries(tones).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select>
    </label>
    <button className="primary" onClick={toggle}>{active ? <><Square />停止</> : <><Play />試聴開始</>}</button>
    <span role="status"><StatusIndicator tone={status === '試聴中' ? 'ok' : status === '試聴できません' ? 'error' : 'off'}>
      {status}</StatusIndicator></span>
    {status === '試聴できません' && <p>Web Audio の対応状況と再生権限を確認してください。設定の出力は引き続き使えます。</p>}
  </div>
}

function Radar({ x, z, move }: { x: number; z: number; move: (x: number, z: number) => void }) {
  function point(e: PointerEvent<SVGSVGElement>) {
    const transform = e.currentTarget.getScreenCTM()
    if (!transform) return
    const local = new DOMPoint(e.clientX, e.clientY).matrixTransform(transform.inverse())
    move(local.x / 10, local.y / 10)
  }
  return <figure className="text-center">
    <svg viewBox="-144 -144 288 288" tabIndex={0} role="application"
      aria-label="音源の上面図。矢印キーで移動" aria-describedby="radar-values"
      className="mx-auto block w-full max-w-80 touch-none cursor-crosshair select-none bg-surface-1"
      onPointerDown={e => {
        if (e.button !== 0 || !e.isPrimary) return
        e.currentTarget.focus()
        e.currentTarget.setPointerCapture(e.pointerId)
        point(e)
      }} onPointerMove={e => { if (e.currentTarget.hasPointerCapture(e.pointerId)) point(e) }}
      onKeyDown={e => {
        const delta = e.shiftKey ? 1 : 0.1
        const dx = Number(e.key === 'ArrowRight') - Number(e.key === 'ArrowLeft')
        const dz = Number(e.key === 'ArrowDown') - Number(e.key === 'ArrowUp')
        if (!dx && !dz) return
        e.preventDefault()
        move(x + delta * dx, z + delta * dz)
      }}>
      <g stroke="var(--color-border-strong)" fill="none" strokeWidth=".8">
        <path d="M-100 0H100M0 -100V100" strokeDasharray="3 4" />
        {[25, 50, 75, 100].map(r => <circle key={r} r={r} />)}
      </g>
      <g className="fill-muted-foreground text-xs" textAnchor="middle">
        <text y="-116">前 −Z</text><text y="124">後 +Z</text><text x="121" y="4">+X</text>
        <text x="-121" y="4">−X</text><text x="78" y="99">10 m</text>
      </g>
      <line x2={x * 10} y2={z * 10} stroke="var(--color-accent)" strokeWidth="2" />
      <path d="M0 -9L7 6L0 3L-7 6Z" className="fill-foreground" />
      <circle cx={x * 10} cy={z * 10} r="6" className="fill-accent stroke-surface-0" strokeWidth="2" />
    </svg>
    <figcaption className="mt-2 text-muted-foreground">クリック・ドラッグ・矢印キーで移動<br />
      <span id="radar-values" aria-live="polite" className="num text-foreground">X {x.toFixed(1)} m　Z {z.toFixed(1)} m</span>
    </figcaption>
  </figure>
}

function Plot({ label, end, unit, children }: { label: string; end: number; unit: string; children: ReactNode }) {
  return <figure>
    <svg role="img" aria-label={label} viewBox="-54 -16 490 148" className="block w-full max-h-48 bg-surface-1">
      <g className="num fill-muted-foreground text-sm">
        {[100, 50, 0].map(value => <text key={value} x="-10" y={105 - value} textAnchor="end">{value}%</text>)}
        {[0, 1, 2, 3, 4].map(i => <text key={i} x={100 * i} y="122" textAnchor={i === 4 ? 'end' : 'middle'}>
          {Number((end * i / 4).toFixed(3))}{i === 4 && ' ' + unit}
        </text>)}
      </g>
      <path d="M0 0H400M0 50H400M0 100H400M100 0V100M200 0V100M300 0V100" className="stroke-border-strong" strokeDasharray="2 4" />
      <g fill="none" strokeWidth="2">{children}</g>
    </svg>
  </figure>
}

const labels = { x: 'X 右 (m)', y: 'Y 高さ (m)', z: 'Z 後 (m)', refDistance: '基準距離 (m)', maxDistance: '最大距離 (m)', rolloffFactor: '減衰係数', occlusionDb: '遮蔽 (dB)' }
const distanceModelLabels = { inverse: '逆距離', linear: '線形', exponential: '指数' }
const engineNotes = {
  webxr: 'リスナーを原点に置き、音源を HRTF パンナーに接続します。',
  unity: 'リスナーの子に追加します。最大距離までの近似曲線を使用します。立体音響には Spatializer を設定してください。',
  unreal: 'Sound Attenuation の設定例です。最大距離までの曲線をカスタムカーブに転記してください。',
  godot: 'リスナーの子に配置し、音量をスクリプトで制御します。',
}
function AudioEditor({ draft: { params: p, engine, audioName }, update }: EditorProps) {
  const edit = (changes: Partial<SpatialAudioParams>) => update({ params: normalizeSpatial({ ...p, ...changes }) })
  const distance = Math.hypot(p.x, p.y, p.z)
  const gain = computeSpatialGain(distance, p)
  const samples = sampleAttenuationCurve(p)
  const points = samples.map(k => `${400 * k.distance / p.maxDistance},${100 - k.gain * 100}`)
  const startGain = (samples[0].gain * 100).toFixed(1)
  const endGain = (samples[samples.length - 1].gain * 100).toFixed(1)
  const plotLabel = `距離減衰カーブ。${distanceModelLabels[p.distanceModel]}モデル、基準距離 ${p.refDistance} m。0 m でゲイン ${startGain}%、${p.maxDistance} m で ${endGain}%。`
  const field = (key: keyof typeof spatialRanges) => {
    const [min, max] = spatialRanges[key]
    return <NumberField label={labels[key]} min={min} max={max} value={p[key]} step={0.1} change={v => edit({ [key]: v })} />
  }
  return <>
    <div className="spread flex-wrap"><h3>空間オーディオ（HRTF 3D 試聴）</h3><Audition params={p} /></div>
    <div className="flex flex-wrap gap-5 items-center">
      <div className="flex-1 basis-64">
        <Radar x={p.x} z={p.z} move={(x, z) => edit({ x: +x.toFixed(1), z: +z.toFixed(1) })} />
      </div>
      <div className="stack flex-1 basis-96">
        <div className="grid grid-cols-3 gap-3">
          {field('x')}{field('y')}{field('z')}
          <label className="field min-w-0">減衰モデル
            <select value={p.distanceModel} onChange={e => edit({ distanceModel: e.target.value as SpatialAudioParams['distanceModel'] })}>
              {Object.entries(distanceModelLabels).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </select>
          </label>
          {field('refDistance')}{field('maxDistance')}
        </div>
        <div className="grid grid-cols-2 gap-3">
          {field('rolloffFactor')}{field('occlusionDb')}
        </div>
        <p className="text-muted-foreground">{p.distanceModel === 'linear' ? '線形の減衰係数は最大 1 です。' : '最大距離を超えても減衰が続きます。'}</p>
        <div className="spread flex-wrap"><h3>距離減衰カーブ</h3>
          <span className="num">{distance.toFixed(2)} m　ゲイン {(gain * 100).toFixed(1)}%</span>
        </div>
        <Plot label={plotLabel} end={p.maxDistance} unit="m">
          <polyline points={points.join(' ')} vectorEffect="non-scaling-stroke" className="stroke-accent" />
          {distance <= p.maxDistance && <circle cx={400 * distance / p.maxDistance} cy={100 - gain * 100} r="4" className="fill-foreground" />}
        </Plot>
      </div>
    </div>
    <ExportPanel file={generateSpatialAudioExport(p, engine, audioName)} name={audioName} rename={audioName => update({ audioName })} note={engineNotes[engine]}>
      <select value={engine} onChange={e => update({ engine: e.target.value as Engine })}>
        {Object.entries(engines).map(([id, title]) => <option key={id} value={id}>{title}</option>)}
      </select>
    </ExportPanel>
  </>
}

const formatNotes = {
  'meta-haptic': '時刻は秒、周波数は 40〜320 Hz を 0〜1 に変換します。',
  openxr: '補間した振動を短いパルスに分けて送ります。描画スレッド以外で実行してください。',
  unity: 'XRI 3 の Haptic Impulse Player 用です。周波数の反映はデバイスとプラグインに依存します。',
  webxr: 'pulse は振幅と時間だけを送ります。周波数は反映されません。',
}
function HapticEditor({ draft: { preset, drafts, format, clipName }, update }: EditorProps) {
  const rows = drafts[preset] ?? HAPTIC_PRESETS[preset].keyframes
  const { keyframes, durationMs } = normalizeHapticClip(rows)
  const replace = (list: HapticKeyframe[]) => update({ drafts: { ...drafts, [preset]: list } })
  const group = useRef<HTMLDivElement>(null)
  const addButton = useRef<HTMLButtonElement>(null)
  function focusRow(i: number) {
    requestAnimationFrame(() => {
      const field = group.current?.children[i]?.querySelector('input')
      if (field) field.focus()
      else addButton.current?.focus()
    })
  }
  const plotted = keyframes[0]?.timeMs ? [{ ...keyframes[0], timeMs: 0 }, ...keyframes] : keyframes
  const points = (y: (k: HapticKeyframe) => number) => plotted.map(k =>
    `${400 * k.timeMs / (durationMs || 1)},${100 - 100 * y(k)}`).join(' ')
  return <>
    <div className="spread flex-wrap">
      <h3>ハプティクス（振動波形エディタ）</h3>
      <label className="row">プリセット
        <select value={preset} onChange={e => update({ preset: e.target.value as HapticPreset })}>
          {Object.entries(HAPTIC_PRESETS).map(([id, item]) => <option key={id} value={id}>{item.label}</option>)}
        </select>
      </label>
    </div>
    <div className="flex flex-wrap gap-5">
      <div className="stack flex-1 basis-80">
        <div className="spread flex-wrap"><h3>振動エンベロープ</h3><span className="num">{durationMs} ms</span></div>
        <Plot label="振幅と周波数の時間変化" end={durationMs} unit="ms">
          <polyline points={points(k => k.amplitude)} vectorEffect="non-scaling-stroke" className="stroke-accent" />
          <polyline points={points(k => (k.frequencyHz - 40) / 280)} vectorEffect="non-scaling-stroke"
            strokeDasharray="6 4" className="stroke-foreground" />
          {keyframes.map((k, i) => <circle key={i} cx={400 * k.timeMs / (durationMs || 1)}
            cy={100 - 100 * k.amplitude} r="3" className="fill-accent" />)}
        </Plot>
        <div className="row flex-wrap"><span className="text-accent">実線　振幅 0〜1</span><span>破線　周波数 40〜320 Hz</span></div>
        <p className="text-muted-foreground">波形と出力には時刻順で反映します。プリセットごとに編集中の値を保持します。</p>
      </div>
      <div className="stack flex-1 basis-96">
        <div className="spread"><h3>キーフレーム ({rows.length})</h3>
          <button ref={addButton} onClick={() => {
            replace([...rows, { timeMs: Math.min(2147483647, durationMs + 50), amplitude: 0, frequencyHz: keyframes.at(-1)?.frequencyHz ?? 160 }])
            focusRow(rows.length)
          }}><Plus />追加</button>
        </div>
        <div ref={group} key={preset} className="grid gap-3">
          {rows.map((row, i) => {
            const edit = (patch: Partial<HapticKeyframe>) => replace(rows.map((k, j) => j === i ? { ...k, ...patch } : k))
            return <div key={i} role="group" aria-label={`キーフレーム ${i + 1}`} className="flex items-end gap-2">
              <NumberField label="時刻 (ms)" min={0} max={2147483647} step={1} value={row.timeMs} change={timeMs => edit({ timeMs })} />
              <NumberField label="振幅" min={0} max={1} step={0.01} value={row.amplitude} change={amplitude => edit({ amplitude })} />
              <NumberField label="周波数 (Hz)" min={40} max={320} step={1} value={row.frequencyHz} change={frequencyHz => edit({ frequencyHz })} />
              <button className="destructive" aria-label={`キーフレーム ${i + 1} を削除`} onClick={() => {
                replace(rows.filter((_, j) => j !== i))
                focusRow(Math.min(i, rows.length - 2))
              }}><Trash2 /></button>
            </div>
          })}
        </div>
        {!rows.length && <p>「追加」で最初のキーフレームを作成してください。</p>}
      </div>
    </div>
    <ExportPanel file={generateHapticExport(rows, format, clipName)} blocked={!durationMs || durationMs === keyframes[0]?.timeMs}
      name={clipName} rename={clipName => update({ clipName })} note={formatNotes[format]}>
      <select value={format} onChange={e => update({ format: e.target.value as HapticFormat })}>
        {Object.entries(hapticFormats).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
      </select>
    </ExportPanel>
  </>
}

export function SensoryLabPanel() {
  const draft = useAppStore(s => s.studio.sensory) ?? initialSensory
  const update = (changes: Partial<Draft>) => app().setStudio({ sensory: { ...draft, ...changes } })
  const Editor = draft.mode === 'audio' ? AudioEditor : HapticEditor
  return <section className="panel scroll p-4">
    <div className="stack">
      <div role="group" aria-label="編集対象" className="segmented">
        <button aria-pressed={draft.mode === 'audio'} onClick={() => update({ mode: 'audio' })}>空間オーディオ</button>
        <button aria-pressed={draft.mode === 'haptics'} onClick={() => update({ mode: 'haptics' })}>ハプティクス</button>
      </div>
      <Editor draft={draft} update={update} />
    </div>
  </section>
}
