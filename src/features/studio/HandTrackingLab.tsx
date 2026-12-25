import { useState, type PointerEvent } from 'react'
import { Copy, Download } from 'lucide-react'
import { StatusIndicator } from '@/components/instruments/StatusIndicator'
import { app, copyCode, digits, fail, toast } from '@/components/ui/common'
import { engines, type Engine } from '@/core/actionMap'
import {
  DEFAULT_GESTURE_RULE, HAND_POSE_PRESETS, HAND_TRACKING_LIMITS, OPENXR_HAND_JOINTS,
  evaluateGesture, generateHandGestureCode, normalizeGestureRule, type GestureRule, type HandPoseInput,
} from '@/core/handTracking'
import { clamp } from '@/core/spatialMath'
import { exportTextFile } from '@/lib/tauriBridge'
import { useAppStore, type StudioSession } from '@/store/useAppStore'
import { CodeHighlight } from './CodeHighlight'

type Draft = NonNullable<StudioSession['handTracking']>
type Point = { x: number; y: number }
const initialDraft: Draft = {
  pose: HAND_POSE_PRESETS[0].pose,
  presetId: HAND_POSE_PRESETS[0].id,
  rule: DEFAULT_GESTURE_RULE,
  engine: 'unity',
  previouslyActive: evaluateGesture(HAND_POSE_PRESETS[0].pose, DEFAULT_GESTURE_RULE, false).active,
}

const modes = { pinch: 'ピンチ', grab: '握る', point: '指差し', 'palm-menu': '掌メニュー' }
const palms = { user: 'ユーザー側', down: '下向き', forward: '前方' }
const modeHints = {
  pinch: 'Enter 以下で発火し、Exit 以上で解除します。',
  grab: '5 本すべての指がカール閾値以上で発火します。',
  point: '人差し指が閾値以下で、中指・薬指・小指が閾値以上で発火します。',
  'palm-menu': '5 本すべての指がカール閾値以下で発火します。',
}
const risks = { low: '低リスク', medium: '中リスク', high: '高リスク' }
const limits = HAND_TRACKING_LIMITS

// Each chain starts at its metacarpal and follows XrHandJointEXT order.
const fingers = [
  { key: 'thumbCurl', label: '親指', joint: 2, x: 137, y: 182, lengths: [28, 23, 18], angle: -0.9, bend: 0.5 },
  { key: 'indexCurl', label: '人差し指', joint: 6, x: 157, y: 174, lengths: [39, 33, 23, 17], angle: -0.17, bend: 0.86 },
  { key: 'middleCurl', label: '中指', joint: 11, x: 181, y: 174, lengths: [43, 37, 26, 18], angle: 0.02, bend: 0.83 },
  { key: 'ringCurl', label: '薬指', joint: 16, x: 204, y: 176, lengths: [41, 32, 22, 16], angle: 0.17, bend: 0.78 },
  { key: 'littleCurl', label: '小指', joint: 21, x: 223, y: 182, lengths: [34, 26, 18, 14], angle: 0.34, bend: 0.7 },
] as const
const unitsPerMm = 0.9

function HandSkeleton({ pose, active, onDistance }: {
  pose: HandPoseInput; active: boolean; onDistance: (mm: number) => void
}) {
  const palm = { x: 177, y: 176 }
  const wrist = { x: 173, y: 219 }
  const chains = fingers.map(({ key, x, y, lengths, angle, bend }) => {
    const points: Point[] = [{ x, y }]
    lengths.forEach((length, i) => {
      const direction = angle + pose[key] / 100 * bend * i
      const previous = points[i]
      points.push({ x: previous.x + length * Math.sin(direction), y: previous.y - length * Math.cos(direction) })
    })
    return points
  })
  const index = chains[1][4]
  const naturalThumb = chains[0][3]
  const direction = Math.atan2(naturalThumb.y - index.y, naturalThumb.x - index.x)
  const distance = pose.pinchDistanceMm * unitsPerMm
  const thumb = { x: index.x + Math.cos(direction) * distance, y: index.y + Math.sin(direction) * distance }

  chains[0] = chains[0].map((point, i) => ({
    x: point.x + (thumb.x - naturalThumb.x) * i / 3,
    y: point.y + (thumb.y - naturalThumb.y) * i / 3,
  }))
  const joints = [palm, wrist, ...chains.flat()]
  const outline = [wrist, ...chains.map(chain => chain[0]), wrist]
  const guide = active ? 'stroke-success' : 'stroke-accent'

  function drag(event: PointerEvent<SVGSVGElement>) {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return
    const transform = event.currentTarget.getScreenCTM()
    if (!transform) return
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(transform.inverse())
    onDistance(clamp(Math.round(Math.hypot(point.x - index.x, point.y - index.y) / unitsPerMm), ...limits.pinchDistanceMm))
  }

  return <figure className="hand-skeleton">
    <svg role="img" aria-label={`OpenXR の手の骨格。26 関節。親指と人差し指の距離 ${pose.pinchDistanceMm} mm。`}
      viewBox="46 30 266 204" className="block w-full max-h-80"
      onPointerMove={drag}>
      <polyline points={outline.map(({ x, y }) => `${x},${y}`).join(' ')}
        className="fill-surface-2 stroke-border-strong" strokeWidth="2" />
      <g className="stroke-border-strong" fill="none" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
        <line x1={wrist.x} y1={wrist.y} x2={palm.x} y2={palm.y} />
        {chains.map((chain, i) => <polyline key={fingers[i].key}
          points={[palm, ...chain].map(({ x, y }) => `${x},${y}`).join(' ')} />)}
      </g>
      {pose.jitterMm > 0 && <circle cx={thumb.x} cy={thumb.y} r={pose.jitterMm * unitsPerMm}
        className={guide} fill="none" strokeDasharray="2 3" />}
      {joints.map(({ x, y }, i) => <circle key={OPENXR_HAND_JOINTS[i]} cx={x} cy={y}
        r={i === 5 || i === 10 ? 5 : 3.3}
        className={i === 5 || i === 10 ? 'fill-accent stroke-surface-0' : 'fill-foreground stroke-surface-0'}>
        <title>{OPENXR_HAND_JOINTS[i]}</title>
      </circle>)}
      <g strokeDasharray="3 2" pointerEvents="none">
        <line x1={thumb.x} y1={thumb.y} x2={index.x} y2={index.y} className="stroke-surface-0" strokeWidth="4" />
        <line x1={thumb.x} y1={thumb.y} x2={index.x} y2={index.y} className={guide} strokeWidth="2" />
      </g>
      <circle cx={thumb.x} cy={thumb.y} r="16" fill="transparent" className="touch-none cursor-grab active:cursor-grabbing"
        onPointerDown={event => {
          if (!event.isPrimary || event.button !== 0) return
          event.currentTarget.ownerSVGElement?.setPointerCapture(event.pointerId)
        }}>
        <title>親指先をドラッグしてピンチ距離を調整</title>
      </circle>
    </svg>
    <figcaption className="row flex-wrap justify-between px-3 pb-3">
      <span className="text-muted-foreground">破線は指先間の距離。親指先をドラッグして調整できます。</span>
      <strong className="text-accent">{digits(`${pose.pinchDistanceMm} mm`)}</strong>
    </figcaption>
  </figure>
}

function RangeField({ label, range, unit, value, onChange }: {
  label: string; range: readonly [number, number]; unit: string; value: number; onChange: (n: number) => void
}) {
  return <div className="field">
    <div className="spread"><span>{label}</span><span aria-hidden="true">{digits(`${value} ${unit}`)}</span></div>
    <input type="range" className="w-full" aria-label={label} aria-valuetext={`${value} ${unit}`}
      min={range[0]} max={range[1]} value={value} onChange={event => onChange(event.target.valueAsNumber)} />
  </div>
}

export function HandTrackingLab() {
  const draft = useAppStore(s => s.studio.handTracking) ?? initialDraft
  const [busy, setBusy] = useState(false)
  const { pose, rule, engine, presetId, previouslyActive } = draft
  const result = evaluateGesture(pose, rule, previouslyActive)
  const pinching = rule.mode === 'pinch'
  const file = generateHandGestureCode(engine, rule)
  const band = pinching ? `${result.hysteresisBandMm} mm` : '対象外'
  const margin = result.marginMm ?? result.marginPct
  const marginText = `${margin >= 0 ? '+' : '−'}${Math.abs(margin)} ${pinching ? 'mm' : 'pt'}`

  function update(changes: Partial<Draft>, reset = false) {
    const next = { ...draft, ...changes }
    next.previouslyActive = evaluateGesture(next.pose, next.rule, !reset && result.active).active
    app().setStudio({ handTracking: next })
  }

  function changePose(changes: Partial<HandPoseInput>) {
    update({ pose: { ...pose, ...changes }, presetId: '' })
  }

  function changeRule(changes: Partial<GestureRule>, reset = false) {
    update({ rule: normalizeGestureRule({ ...rule, ...changes }) }, reset)
  }

  async function save() {
    setBusy(true)
    try {
      if (await exportTextFile(file.filename, file.content)) toast('コードを保存しました')
    } catch (error) { fail(error) }
    finally { setBusy(false) }
  }

  return <div className="split hand-tracking-lab">
    <section className="panel scroll pad stack" aria-labelledby="hand-pose-heading">
      <h2 id="hand-pose-heading">ポーズ入力</h2>
      <label className="field">ポーズプリセット
        <select value={presetId} onChange={event => {
          const preset = HAND_POSE_PRESETS.find(item => item.id === event.target.value)
          if (preset) update({
            pose: preset.pose, presetId: preset.id,
            rule: { ...rule, mode: preset.mode, requirePalmUser: preset.mode === 'palm-menu' },
          }, true)
        }}>
          <option value="" disabled>カスタム</option>
          {HAND_POSE_PRESETS.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
        </select>
      </label>
      <RangeField label="ピンチ距離" range={limits.pinchDistanceMm} unit="mm" value={pose.pinchDistanceMm}
        onChange={pinchDistanceMm => changePose({ pinchDistanceMm })} />
      <fieldset className="stack shrink-0 gap-2">
        <legend className="mb-2">指のカール</legend>
        {fingers.map(({ key, label }) => <RangeField key={key} label={label} range={limits.curlPct} unit="%"
          value={pose[key]} onChange={value => changePose({ [key]: value })} />)}
      </fieldset>
      <label className="field">掌の向き
        <select value={pose.palmFacing} onChange={event => changePose({ palmFacing: event.target.value as HandPoseInput['palmFacing'] })}>
          {Object.entries(palms).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      <RangeField label="ノイズ振幅" range={limits.jitterMm} unit="mm" value={pose.jitterMm}
        onChange={jitterMm => changePose({ jitterMm })} />
      <section className="stack shrink-0 border-t pt-4" aria-labelledby="gesture-rule-heading">
        <h2 id="gesture-rule-heading">ジェスチャー条件</h2>
        <label className="field">判定モード
          <select value={rule.mode} onChange={event => {
            const mode = event.target.value as GestureRule['mode']
            changeRule({ mode, requirePalmUser: mode === 'palm-menu' }, true)
          }}>
            {Object.entries(modes).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <p className="text-muted-foreground">{modeHints[rule.mode]}</p>
        {pinching ? <>
          <RangeField label="Enter（発火）" range={limits.pinchEnterMm} unit="mm" value={rule.pinchEnterMm}
            onChange={pinchEnterMm => changeRule({ pinchEnterMm })} />
          <RangeField label="Exit（解除）" range={[rule.pinchEnterMm + 1, limits.pinchExitMaxMm]} unit="mm" value={rule.pinchExitMm}
            onChange={pinchExitMm => changeRule({ pinchExitMm })} />
        </> : <RangeField label="カール閾値" range={limits.curlThresholdPct} unit="%" value={rule.curlThresholdPct}
          onChange={curlThresholdPct => changeRule({ curlThresholdPct })} />}
        <label className="row">
          <input type="checkbox" checked={rule.requirePalmUser}
            onChange={event => changeRule({ requirePalmUser: event.target.checked })} />
          掌がユーザー側を向いていることを条件にする
        </label>
      </section>
    </section>

    <section className="panel scroll pad stack" aria-labelledby="hand-result-heading">
      <div className="spread flex-wrap">
        <h2 id="hand-result-heading">ジェスチャー判定</h2>
        <span role="status" className="rounded-control border px-2 py-1">
          <StatusIndicator tone={result.active ? 'ok' : 'off'}>{result.active ? '発火中' : '待機中'}</StatusIndicator>
        </span>
      </div>
      <dl className="hand-readouts">
        <div><dt>OpenXR</dt><dd>{digits(`${result.jointCount} 関節`)}</dd></div>
        <div><dt>ヒステリシス幅</dt><dd>{digits(band)}</dd></div>
        <div><dt>チャタリング耐性</dt><dd>{pinching
          ? <StatusIndicator tone={result.chatterRisk === 'high' ? 'error' : result.chatterRisk === 'medium' ? 'warn' : 'ok'}>
            {risks[result.chatterRisk]}
          </StatusIndicator>
          : '対象外'}</dd></div>
        <div><dt>{pinching ? (result.active ? 'Exit までの余裕' : 'Enter の余裕') : 'カール閾値の余裕'}</dt>
          <dd>{digits(marginText)}</dd></div>
      </dl>
      {result.advice.map(message => <p key={message} className="text-warning">{message}</p>)}
      <HandSkeleton pose={pose} active={pinching && result.active} onDistance={pinchDistanceMm => changePose({ pinchDistanceMm })} />
      <section className="stack shrink-0 border-t pt-4" aria-labelledby="hand-export-heading">
        <div className="spread flex-wrap">
          <h3 id="hand-export-heading">エンジン向けコード</h3>
          <label className="row">出力先
            <select value={engine} onChange={event => update({ engine: event.target.value as Engine })}>
              {Object.entries(engines).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </select>
          </label>
        </div>
        <p className="text-muted-foreground">指のカールと掌の向きは、各エンジンのポーズ推定処理から渡します。</p>
        <div className="spread flex-wrap">
          <span className="num break-all">{file.filename}</span>
          <div className="actions flex-wrap">
            <button type="button" onClick={() => void copyCode(file.content)}><Copy />コピー</button>
            <button type="button" disabled={busy} onClick={() => void save()}><Download />{busy ? '保存中' : 'ファイル保存'}</button>
          </div>
        </div>
        <div className="column h-72 min-w-0 shrink-0">
          <CodeHighlight key={engine} code={file.content} language={file.language} label={file.filename} />
        </div>
      </section>
    </section>
  </div>
}
