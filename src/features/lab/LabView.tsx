import { HEADSETS } from '@/core/headsets'
import { snapshotTitle as title } from '@/core/snapshots'
import { errorMessage } from '@/core/display'
import { useCallback, useEffect, useRef, useState } from 'react'
import * as T from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { Camera, PanelRight, RotateCcw, Settings2, TriangleAlert, Images, Save, X, Video, Square, Download } from 'lucide-react'
import { useAppStore } from '@/store/useAppStore'
import { app, artifact, fail, headset, Tabs, useKey, toast } from '@/components/ui/common'
import { InlineError } from '@/components/ui/InlineError'
import { exportPngFile, exportVideoFile } from '@/lib/tauriBridge'
import { CAPTURE_EVENT } from '@/components/ui/CommandPalette'
import type { Snapshot } from '@/core/portfolioBuilder'
import { stereo } from './scenes/StereoFrustumScene'
import { coordinates } from './scenes/CoordQuaternionScene'
import { locomotion } from './scenes/LocomotionVignetteScene'
import { gpu } from './scenes/GpuProfilerScene'
import { avatarScaleLighting } from './scenes/AvatarScaleLightingScene'
import { overdrawFfr } from './scenes/OverdrawFfrScene'
import { passthroughDepthAnchor } from './scenes/PassthroughDepthAnchorScene'
import {
  axesOf,
  read,
  dispose,
  renderLabScene,
  type InstrumentReadout,
  type Params,
  type LabScene,
  type LabSceneController,
} from './scenes/types'
import { capture, corners, group } from './capture'
import { openRenderer, createGpuTimer } from '@/graphics/RendererHost'
import { summarizeWebGL } from '@/core/profiler'
import { colors as sceneColors } from './sceneColors'
import { QualityManager, type RenderQuality } from '@/graphics/QualityManager'
import { Waveform } from '@/components/instruments/Waveform'

import { ShaderPlayground, shaderScene } from './ShaderPlayground'
import { ModelAuditMode } from './ModelAuditMode'
import { modelAuditScene, modelReadings, type AuditedModel } from './modelAuditScene'
import { isVideoCaptureSupported, recordCanvasLoop } from './videoCapture'
import { labFrameTiming } from './frameTiming'
import { VrColorLabPanel } from './VrColorLabPanel'
import { TextureBudgetPanel } from './TextureBudgetPanel'

const scenes = [stereo, coordinates, locomotion, gpu, avatarScaleLighting, overdrawFfr, passthroughDepthAnchor, modelAuditScene, shaderScene]

function installModel(controller: LabSceneController, model: AuditedModel) {
  const preview = controller.scene.getObjectByName('audit-preview')!
  preview.clear()
  preview.add(model.preview)
  controller.readings = modelReadings(model)
}
function Overlay({ rows }: { rows: InstrumentReadout[] }) {
  return (
    <div className="absolute inset-0 pointer-events-none num text-[12px]">
      {corners.map((corner, i) => (
        <div
          key={corner}
          className={
            'lab-hud absolute border rounded-[4px] px-[10px] py-[6px] ' +
            (i % 2 ? 'right-[12px] ' : 'left-[12px] ') +
            (i > 1 ? 'bottom-[12px]' : 'top-[12px]')
          }
        >
          {group(rows, corner).map((r, j) => (
            <div key={r.id} className={r.axes ? 'spread' : 'spread h-[22px]'}>
              {r.axes ? (
                <svg width="72" height="72" viewBox="-36 -36 72 72" aria-label="XYZ">
                  {r.axes.map((a) => (
                    <g key={a.name}>
                      <line x1="0" y1="0" x2={a.x} y2={a.y} stroke={a.color} strokeWidth="2" />
                      <text x={a.x * 1.43} y={a.y * 1.43 + 4} textAnchor="middle" fill={a.color}>
                        {a.name}
                      </text>
                    </g>
                  ))}
                </svg>
              ) : (
                <span className="text-muted-foreground">{r.label}</span>
              )}
              {r.level === 'warning' && <TriangleAlert className="text-warning" />}
              <span
                className={
                  'text-right min-w-[5ch] ' +
                  (r.level === 'warning' ? 'text-warning' : !j && i === 1 ? 'text-accent' : '')
                }
              >
                {r.value}
                {r.unit && <span className="text-muted-foreground"> {r.unit}</span>}
              </span>
            </div>
          ))}
        </div>
      ))}
    </div>
  )
}
function Card({ shot, close }: { shot: Snapshot; close: () => void }) {
  const quota = useAppStore((s) => !!s.persistenceError)
  const works = useAppStore((s) => s.artifacts).filter((a) => !a.isSample)
  const deepLinkArtifactId = useAppStore((s) => s.deepLinkPayload?.presetParams.artifactId)
  const [work, set] = useState(() =>
    typeof deepLinkArtifactId === 'string' && works.some((item) => item.id === deepLinkArtifactId)
      ? deepLinkArtifactId
      : works[0]?.id ?? '',
  ),
    [hover, pause] = useState(false),
    [focus, hold] = useState(false)
  useEffect(() => {
    if (!hover && !focus && !quota) {
      const timer = setTimeout(close, 8000)
      return () => clearTimeout(timer)
    }
  }, [hover, focus, shot, quota])
  function attach() {
    const a =
      works.find((x) => x.id === work) ??
      artifact(title(shot), { category: '3D Lab', targetHeadset: shot.headsetId })
    app().saveArtifact({ ...a, snapshotIds: [...new Set([...a.snapshotIds, shot.id])] })
    toast('作品に添付しました', a.id)
    close()
  }
  return (
    <div
      className="absolute bottom-4 right-4 panel p-4 stack max-w-[420px] max-h-[95%] overflow-auto"
      onMouseEnter={() => pause(true)}
      onMouseLeave={() => pause(false)}
      onFocus={() => hold(true)}
      onBlur={() => hold(false)}
    >
      <div className="spread">
        <b className="num">{title(shot)}</b>
        <button aria-label="撮影カードを閉じる" onClick={close}>
          <X />
        </button>
      </div>
      <div className="row">
        {shot.pngBase64 && <img className="w-[160px]" alt={shot.alt} src={shot.pngBase64} />}
        <small className="num">
          {shot.width} × {shot.height}
          <br />
          {Object.entries(shot.params)
            .slice(0, 4)
            .map(([k, v]) => k + '=' + v)
            .join(' / ')}
        </small>
      </div>
      <select className="num" aria-label="添付先" value={work} onChange={(e) => set(e.target.value)}>
        <option value="">新規作品</option>
        {works.map((a) => (
          <option key={a.id} value={a.id}>
            {a.title}
          </option>
        ))}
      </select>
      <div className="actions">
        <button
          className="text-destructive"
          onClick={() => {
            app().removeSnapshot(shot.id)
            close()
          }}
        >
          破棄
        </button>
        <button
          onClick={() =>
            exportPngFile(shot.id + '.png', shot.pngBase64).then((path) => {
              if (path) toast(path)
            }, fail)
          }
        >
          PNG 保存
        </button>
        <button className="primary" onClick={attach}>
          作品に添付
        </button>
      </div>
    </div>
  )
}
type Runtime = {
  renderer: T.WebGLRenderer
  camera: T.PerspectiveCamera
  controls: OrbitControls
  current: LabSceneController
  keys: Set<string>
  invalidate: () => void
  refresh: () => void
  applyView: () => void
  interruptSampling: () => void
  measured?: WebGLReading
  measuredDpr?: number
}
const WINDOW_SIZE = 180
type WebGLReading = ReturnType<typeof summarizeWebGL>
const noKeys = new Set<string>()
const formatMs = (ms?: number) => ms === undefined ? '取得待ち' : ms.toFixed(2) + ' ms'

function ProfilerPanel({ mode, measured }: { mode: NonNullable<LabSceneController['modes']>; measured?: WebGLReading }) {
  if (mode.mode === 'simulation') return <section className="lab-diagnostics">
    <h3><span className="measure-tag text-warning">推定</span> GPU Simulator</h3>
    <p>上面投影で半透明層の重なりを表示します。</p>
    <div className="row" aria-label="ヒートマップ凡例">
      {[[sceneColors.cold, '0 層'], [sceneColors.right, '6 層'], [sceneColors.heat, '12 層']].map(([color, label]) =>
        <span key={label} className="row"><svg aria-hidden="true" width="12" height="12" viewBox="0 0 12 12"><rect width="12" height="12" fill={color} /></svg>{label}</span>)}
    </div>
  </section>
  return <section className="lab-diagnostics stack">
    <h3><span className="measure-tag text-success">実測</span> WebGL Profiler</h3>
    <p>この端末の描画統計とブラウザのフレーム間隔。比較目標 {mode.budgetMs.toFixed(2)} ms。</p>
    <dl className="lab-stats num">
      {[['描画呼び出し', measured?.calls], ['三角形', measured?.triangles], ['GPU タイマー', measured?.gpuMs === undefined ? '取得待ち / 非対応' : formatMs(measured.gpuMs)],
        ['P50', formatMs(measured?.p50)], ['P95', formatMs(measured?.p95)], ['P99', formatMs(measured?.p99)]].map(([label, value]) =>
        <div key={label}><dt>{label}</dt><dd>{value ?? '取得待ち'}</dd></div>)}
    </dl>
    <Waveform label={'直近 ' + (measured?.samples.length ?? 0) + ' フレーム'} unit="ms" target={mode.budgetMs}
      points={measured?.samples.map((y, x) => ({ x, y })) ?? []} />
  </section>
}
function Experiment({ spec }: { spec: LabScene }) {
  const h = headset(),
    schema = spec.controls(h)
  const auditing = spec === modelAuditScene
  const editingShader = spec === shaderScene
  const fixedPanel = auditing || editingShader
  const [params, update] = useState<Params>(() => {
    const preset = app().deepLinkPayload?.presetParams
    return Object.fromEntries(
      schema.map(([key, , initial, min, max]) => {
        const value = preset?.sceneId === spec.id ? preset[key] : undefined
        if (typeof initial === 'number')
          return [
            key,
            typeof value === 'number' &&
            typeof min === 'number' &&
            max !== undefined &&
            value >= min &&
            value <= max
              ? value
              : initial,
          ]
        if (typeof initial === 'boolean') return [key, typeof value === 'boolean' ? value : initial]
        const defaultOption = typeof min === 'string' && initial.includes(min) ? min : initial[0]
        return [key, typeof value === 'string' && initial.includes(value) ? value : defaultOption]
      }),
    )
  })
  const canvas = useRef<HTMLCanvasElement>(null),
    rt = useRef<Runtime | null>(null),
    fallback = useRef<LabSceneController | null>(null),
    desired = useRef(params),
    pausedRef = useRef(false),
    qualityRef = useRef<RenderQuality>('自動')
  const model = useRef<AuditedModel>(undefined)
  const [modelReady, setModelReady] = useState(false)
  const [modelLoading, setModelLoading] = useState(false)
  const recording = useRef<{ abort: AbortController; stop: AbortController }>(undefined)
  const [duration, setDuration] = useState<3 | 5>(3)
  const [progress, setProgress] = useState<number>()
  const [stopping, setStopping] = useState(false)
  const [video, setVideo] = useState<Awaited<ReturnType<typeof recordCanvasLoop>>>()
  const [videoUrl, setVideoUrl] = useState('')
  const [videoError, setVideoError] = useState('')
  const [videoSaving, setVideoSaving] = useState(false)
  const [videoSupported] = useState(isVideoCaptureSupported)
  useEffect(() => () => {
    const session = recording.current
    recording.current = undefined
    session?.abort.abort()
  }, [])
  useEffect(() => {
    if (!video) return
    const url = URL.createObjectURL(video.blob)
    setVideoUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [video])
  desired.current = params
  const [paused, setPaused] = useState(false)
  const [quality, setQuality] = useState<RenderQuality>('自動')
  const [reduced, setReduced] = useState(false)
  const [diagnostics, setDiagnostics] = useState<{ matrix?: LabSceneController['matrix']; mode?: LabSceneController['modes']; measured?: WebGLReading; disparity?: LabSceneController['disparity'] }>({})
  const [initialized, setInitialized] = useState(0)
  const [version, restart] = useState(0),
    [loading, load] = useState(true),
    [error, setError] = useState(''),
    [rows, display] = useState<InstrumentReadout[]>([]),
    [visible, toggle] = useState(true),
    [panel, expand] = useState(true),
    [factor, resolution] = useState(1),
    [include, burn] = useState(true),
    [shot, show] = useState<Snapshot>(),
    [busy, setBusy] = useState(false),
    [savingMeasurement, setSavingMeasurement] = useState(false),
    [flash, light] = useState(false),
    [popover, pop] = useState('')
  const snapshots = useAppStore((s) => s.snapshots).filter((shot) => shot.sceneId !== 'external')
  const reset = useCallback(() => {
    for (const t of app().toastQueue) if (t.action === reset) app().dismissToast(t.id)
    restart((x) => x + 1)
  }, [])
  function instruments(controller: LabSceneController) {
    const stats = rt.current?.measured
    return [
      read('title', spec.name, h.name),
      ...controller.readings,
      ...(stats ? [
        read('calls', '描画呼び出し数', stats.calls),
        read('triangles', '三角形数', stats.triangles),
        read('time', 'フレーム間隔 P95', stats.p95?.toFixed(2) ?? '取得待ち', 'ms'),
      ] : []),
      ...(rt.current ? [{ ...read('axes', 'X Y Z', 'OpenXR RH Y-up'), axes: axesOf(rt.current.camera) }] : []),

    ]
  }
  function failure(e: unknown) {
    app().pushToast({ level: 'error', message: errorMessage(e, '撮影できませんでした'), action: reset })
  }
  useEffect(() => {
    const el = canvas.current!
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
    const resize = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(() => rt.current?.invalidate())
    let host: ReturnType<typeof openRenderer> | undefined
    let controls: OrbitControls | undefined
    let timer: ReturnType<typeof createGpuTimer>
    let frame = 0, dirty = true, stopped = false, published = -Infinity
    let last: number | undefined
    let width = 0, height = 0, ratio = 0, gpuMs: number | undefined
    const qualityManager = new QualityManager()
    const intervals: number[] = []
    const cancel = () => {
      cancelAnimationFrame(frame)
      frame = 0
      last = undefined
    }
    const interruptSampling = () => {
      last = undefined
      timer?.reset()
    }
    const resetSampling = () => {
      interruptSampling()
      intervals.length = 0
      gpuMs = undefined
      published = -Infinity
    }
    const invalidate = () => {
      dirty = true
      if (!frame && !document.hidden && !stopped) frame = requestAnimationFrame(tick)
    }
    const publishFallback = () => {
      const controller = rt.current?.current ?? fallback.current
      if (!controller) return
      display([read('title', spec.name, h.name), ...controller.readings])
      setDiagnostics({ matrix: controller.matrix, mode: controller.modes, disparity: controller.disparity })
    }
    function tick(now: number) {
      frame = 0
      if (stopped || document.hidden) return
      try {
        if (!host) {
          host = openRenderer(el)
          const camera = new T.PerspectiveCamera(48, 1, 0.01, 150)
          const orbit = controls = new OrbitControls(camera, el)
          orbit.enablePan = false
          orbit.minDistance = 0.15
          orbit.maxDistance = 80
          const current = spec.create(desired.current, h)
          if (model.current) installModel(current, model.current)
          current.scene.environment = host.environment
          current.scene.environmentIntensity = spec === avatarScaleLighting ? 0 : 0.45
          const runtime: Runtime = {
            renderer: host.renderer, camera, controls: orbit, current, keys: new Set(), invalidate,
            refresh() {
              runtime.measured = undefined
              resetSampling()
              invalidate()
            },
            interruptSampling,
            applyView() {
              const c = runtime.current
              camera.position.copy(c.eye)
              if (auditing && model.current) {
                const halfVertical = T.MathUtils.degToRad(camera.fov / 2)
                const halfHorizontal = Math.atan(Math.tan(halfVertical) * camera.aspect)
                const distance = 1.12 / Math.sin(Math.min(halfVertical, halfHorizontal))
                camera.position.setLength(distance)
                camera.far = Math.max(150, distance * 4)
                orbit.maxDistance = Math.max(80, distance * 2)
              }
              const eyeView = c.view?.startsWith('Left Eye') || c.view?.startsWith('Right Eye') || c.view?.startsWith('左右眼比較')
              orbit.target.copy(eyeView ? c.eye.clone().add(new T.Vector3(0, 0, -1)) : c.target)
              orbit.enabled = !eyeView
              camera.fov = eyeView ? Number(desired.current.vertical) : 48
              camera.updateProjectionMatrix()
              orbit.update()
              orbit.saveState()
            },
          }
          rt.current = runtime
          previous.current = desired.current
          runtime.applyView()
          orbit.addEventListener('change', invalidate)
          timer = spec === gpu ? createGpuTimer(host.renderer) : undefined
          setInitialized((v) => v + 1)
        }
        const runtime = rt.current!
        const { current, renderer, camera, keys } = runtime
        const running = !motion.matches && !pausedRef.current
        const continuous = running && (!!current.continuous?.() || keys.size > 0)
        const profiling = current.modes?.mode === 'webgl'
        const w = el.clientWidth, viewportHeight = el.clientHeight
        if (!w || !viewportHeight) { last = undefined; return }
        const timing = labFrameTiming(now, last, continuous, !!recording.current)
        const { ms, dt } = timing
        if (ms !== undefined && !profiling && qualityRef.current === '自動') qualityManager.observe(ms)
        const nextRatio = qualityManager.ratio(window.devicePixelRatio, qualityRef.current, profiling)
        if (w !== width || viewportHeight !== height || nextRatio !== ratio) {
          width = w
          height = viewportHeight
          ratio = nextRatio
          renderer.setPixelRatio(ratio)
          renderer.setSize(w, viewportHeight, false)
          const previousAspect = camera.aspect
          camera.aspect = w / viewportHeight
          camera.updateProjectionMatrix()
          if (auditing && model.current && w / viewportHeight !== previousAspect) runtime.applyView()
        }
        current.frame?.(editingShader && !running ? 0 : dt, running ? keys : noKeys, ms)
        if (profiling && running) {
          const sample = timer?.poll()
          if (sample !== undefined) gpuMs = sample ?? undefined
          timer?.begin(now)
        }
        try { renderLabScene(renderer, camera, current) } finally { timer?.end() }
        if (profiling && ms !== undefined) {
          intervals.push(ms)
          if (intervals.length > WINDOW_SIZE) intervals.shift()
        }
        if (dirty || now - published >= 200) {
          runtime.measured = profiling ? summarizeWebGL(renderer.info.render, intervals, gpuMs) : undefined
          runtime.measuredDpr = ratio
          display(instruments(current))
          setDiagnostics({ matrix: current.matrix, mode: current.modes, disparity: current.disparity, measured: runtime.measured })
          published = now
          load(false)
        }
        dirty = false
        last = timing.last
        if (timing.keepRendering && !frame) frame = requestAnimationFrame(tick)
      } catch (e) {
        stopped = true
        cancel()
        setError(errorMessage(e, 'WebGL を描画できませんでした'))
        if (!rt.current) {
          try {
            fallback.current = spec.create(desired.current, h)
            if (model.current) installModel(fallback.current, model.current)
            previous.current = desired.current
          } catch { /* 2D コンテキストも利用できない場合は再初期化を案内する。 */ }
        }
        publishFallback()
        recording.current?.abort.abort(new Error('描画エラーのため録画を停止しました。'))
        load(false)
      }
    }
    const visibility = () => {
      if (document.hidden) {
        recording.current?.abort.abort(new Error('ビューが非表示になったため録画を停止しました。'))
        cancel()
        rt.current?.keys.clear()
        timer?.reset()
      } else invalidate()
    }
    const preferences = () => {
      setReduced(motion.matches)
      cancel()
      invalidate()
    }
    const lost = (e: Event) => {
      e.preventDefault()
      stopped = true
      cancel()
      setError('WebGL コンテキストを失いました。')
      recording.current?.abort.abort(new Error('WebGL コンテキストを失ったため録画を停止しました。'))
      publishFallback()
      load(false)
    }
    setError('')
    load(true)
    setDiagnostics({})
    motion.addEventListener('change', preferences)
    document.addEventListener('visibilitychange', visibility)
    window.addEventListener('resize', invalidate)
    el.addEventListener('webglcontextlost', lost)
    resize?.observe(el)
    preferences()
    return () => {
      stopped = true
      cancel()
      resize?.disconnect()
      motion.removeEventListener('change', preferences)
      document.removeEventListener('visibilitychange', visibility)
      window.removeEventListener('resize', invalidate)
      el.removeEventListener('webglcontextlost', lost)
      timer?.reset()
      controls?.dispose()
      if (rt.current) {
        rt.current.current.dispose?.()
        dispose(rt.current.current.scene)
      }
      if (fallback.current) {
        fallback.current.dispose?.()
        dispose(fallback.current.scene)
        fallback.current = null
      }
      rt.current = null
      host?.dispose()
    }
  }, [version])
  const previous = useRef(params)
  useEffect(() => {
    const runtime = rt.current
    if (previous.current === params) return
    if (error && (fallback.current || runtime)) {
      const controller = fallback.current ?? runtime!.current
      controller.updateParams?.(params, previous.current)
      previous.current = params
      display([read('title', spec.name, h.name), ...controller.readings])
      setDiagnostics({ matrix: controller.matrix, mode: controller.modes, disparity: controller.disparity })
      return
    }
    if (!runtime) return
    const old = runtime.current
    const priorView = old.view
    if (!old.updateParams || old.updateParams(params, previous.current) === false) {
      const next = spec.create(params, h)
      next.scene.environment = old.scene.environment
      next.scene.environmentIntensity = old.scene.environmentIntensity
      runtime.current = next
      old.dispose?.()
      dispose(old.scene)
    }
    previous.current = params
    if (runtime.current !== old || priorView !== old.view) runtime.applyView()
    runtime.refresh()
  }, [params, initialized, error])
  async function saveMeasurement() {
    const runtime = rt.current
    const mode = (runtime?.current ?? fallback.current)?.modes
    if (!mode || savingMeasurement || (mode.mode === 'webgl' && error)) return
    const measured = runtime?.measured
    const simulated = mode.mode === 'simulation'
    if (!simulated && (!measured || measured.samples.length < 2)) return
    const rounded = (n: number) => Number(n.toFixed(3))
    const renderSize = runtime?.renderer.getDrawingBufferSize(new T.Vector2())
    const afterMetrics = simulated
      ? { 'GPU 時間 ms': rounded(mode.gpuMs), '想定描画呼び出し数': mode.estimatedDraws, '予算 ms': rounded(mode.budgetMs) }
      : {
        '描画呼び出し数': measured!.calls, '三角形数': measured!.triangles,
        'フレーム間隔 P50 ms': rounded(measured!.p50!), 'フレーム間隔 P95 ms': rounded(measured!.p95!),
        'フレーム間隔 P99 ms': rounded(measured!.p99!),
        ...(measured!.gpuMs === undefined ? {} : { 'GPU 時間 ms': rounded(measured!.gpuMs) }),
        'サンプル数': measured!.samples.length,
      }
    setSavingMeasurement(true)
    app().saveBenchmark({
      id: crypto.randomUUID(), title: (simulated ? 'GPU Simulator' : 'WebGL Profiler') + ' / ' + h.name,
      headsetId: h.id, category: 'frame-budget', createdAt: new Date().toISOString(), beforeMetrics: {},
      afterMetrics: Object.fromEntries(Object.entries(afterMetrics).filter((entry): entry is [string, number] => typeof entry[1] === 'number')),
      source: simulated ? 'simulation' : 'webgl',
      inputs: simulated
        ? { ...params, architecture: h.gpuArchitecture }
        : { objects: params.objects, density: params.density, overdraw: params.overdraw, hz: params.hz,
          auto: params.auto, quality, width: renderSize?.x ?? 0, height: renderSize?.y ?? 0, dpr: runtime?.measuredDpr ?? 1 },
      notes: simulated ? 'ヘッドセットの GPU アーキテクチャに基づく推定。'
        : 'この端末で取得した描画統計とブラウザのフレーム間隔。',
    })
    try {
      await app().savePersistence()
      if (!app().persistenceError) toast('ベンチマークを保存しました', true)
    } finally {
      setSavingMeasurement(false)
    }
  }
  function selectModel(next: AuditedModel) {
    model.current = next
    setModelReady(true)
    const runtime = rt.current
    const controller = runtime?.current ?? fallback.current
    if (!controller) return
    installModel(controller, next)
    runtime?.applyView()
    runtime?.invalidate()
    if (error) display(instruments(controller))
  }
  async function recordVideo() {
    const runtime = rt.current
    const element = canvas.current
    if (!element || !runtime || recording.current || !captureReady) return
    const session = { abort: new AbortController(), stop: new AbortController() }
    recording.current = session
    setProgress(0)
    setStopping(false)
    setVideoError('')
    try {
      runtime.invalidate()
      const result = await recordCanvasLoop(element, {
        durationSec: duration, fps: 30, signal: session.abort.signal, stopSignal: session.stop.signal, onProgress: setProgress,
      })
      if (recording.current === session) setVideo(result)
    } catch (cause) {
      if (recording.current === session) setVideoError(errorMessage(cause, 'WebM の録画に失敗しました。'))
    } finally {
      if (recording.current === session) {
        recording.current = undefined
        setProgress(undefined)
        setStopping(false)
      }
    }
  }
  async function saveVideo() {
    if (!video || videoSaving) return
    setVideoSaving(true)
    setVideoError('')
    try {
      const path = await exportVideoFile('vr-forge-' + spec.id + '.webm', video.blob)
      if (path) toast(path)
    } catch (cause) {
      setVideoError(errorMessage(cause, 'WebM を保存できませんでした。'))
    } finally { setVideoSaving(false) }
  }
  const captureReady = !busy && !loading && !error && (!auditing || (modelReady && !modelLoading))
  async function snap() {
    const runtime = rt.current
    if (!runtime || !captureReady || recording.current) return
    setBusy(true)
    pop('')
    try {
      const rows = instruments(runtime.current)
      const data = await capture(runtime.renderer, runtime.camera, runtime.current, rows, factor, include)
      const snapshot: Snapshot = {
        ...data,
        id: crypto.randomUUID(),
        params: auditing ? { ...params, sampleAvatar: model.current?.sample === true && !model.current.materialPreview } : params,
        sceneId: spec.id,
        headsetId: h.id,
        capturedAt: new Date().toISOString(),
        alt: rows.map((r) => [r.label, r.value, r.unit].join(' ')).join('、'),
      }
      app().saveSnapshot(snapshot)
      show(snapshot)
      if (!reduced) light(true)
      if (!reduced) window.setTimeout(() => light(false), 100)
    } catch (e) {
      if (!runtime.renderer.getContext().isContextLost()) failure(e)
    } finally {
      setBusy(false)
    }
  }
  useKey((e) => {
    if (e.target instanceof Element && e.target.closest('input, select, textarea, [contenteditable]')) return
    if (!e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === 'r') rt.current?.controls.reset()
    if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 's') {
      e.preventDefault()
      void snap()
    }
    if (!e.ctrlKey && !e.metaKey && !e.altKey && !e.repeat && e.key.toLowerCase() === 'h') toggle((v) => !v)
    if (e.key === 'Escape') {
      pop('')
      show(undefined)
    }
  })
  // コマンドパレットの「撮影」: 表示中は即時、他の画面から来たときは初回描画のあとに 1 回
  const pendingCapture = useRef(app().deepLinkPayload?.presetParams.action === 'capture')
  useEffect(() => {
    const listen = () => void snap()
    window.addEventListener(CAPTURE_EVENT, listen)
    return () => window.removeEventListener(CAPTURE_EVENT, listen)
  })
  useEffect(() => {
    if (!pendingCapture.current || loading || error) return
    pendingCapture.current = false
    app().clearDeepLink()
    void snap()
  }, [loading, error])
  function keydown(e: React.KeyboardEvent) {
    const r = rt.current
    if (!r) return
    const key = e.key.toLowerCase(),
      { camera, controls } = r
    if (['w', 'a', 's', 'd'].includes(key)) {
      r.keys.add(key)
      r.invalidate()
      return
    }
    if (!['arrowleft', 'arrowright', 'arrowup', 'arrowdown', '+', '=', '-'].includes(key)) return
    e.preventDefault()
    if (!controls.enabled) return
    const orbit = new T.Spherical().setFromVector3(camera.position.clone().sub(controls.target))
    if (key === 'arrowleft') orbit.theta -= 0.1
    if (key === 'arrowright') orbit.theta += 0.1
    if (key === 'arrowup') orbit.phi -= 0.1
    if (key === 'arrowdown') orbit.phi += 0.1
    if (key === '+' || key === '=') orbit.radius *= 0.9
    if (key === '-') orbit.radius *= 1.1
    camera.position.setFromSpherical(orbit.makeSafe()).add(controls.target)
    controls.update()
  }
  return (
    <div className="column flex-1 gap-2">
      <div className="lab-layout flex flex-1 min-h-0 gap-2">
        <div className="lab-stage relative flex-1 min-w-0 min-h-[400px] panel">
          <canvas
            key={version}
            className="absolute w-full h-full rounded-[6px]"
            ref={canvas}
            tabIndex={0}
            aria-label={spec.name + ' 矢印で回転、+ と - でズーム、R でリセット、H で計器切替、WASD で移動'}
            onKeyDown={keydown}
            onKeyUp={(e) => { rt.current?.keys.delete(e.key.toLowerCase()); rt.current?.invalidate() }}
            onBlur={() => { rt.current?.keys.clear(); rt.current?.invalidate() }}
          />
          {error ? (
            <div className="lab-fallback absolute inset-0 grid content-center gap-3 p-6 bg-surface-0 overflow-auto">
              <InlineError message={error} retry={reset} label="再初期化" />
              {rows.length > 0 && <dl className="lab-stats num">
                {rows.filter((row) => !row.axes).map((row) => <div key={row.id}><dt>{row.label}</dt><dd>{row.value} {row.unit}</dd></div>)}
              </dl>}
            </div>
          ) : loading ? (
            <div className="absolute inset-0 grid place-content-center bg-surface-1">
              {spec.name}
              <progress />
            </div>
          ) : (
            auditing && !modelReady ? (
              <div className="absolute inset-0 grid place-items-center pointer-events-none">
                <div className="text-center bg-surface-1 rounded-control p-4" role="status">
                  {modelLoading ? 'モデルを読み込み中' : <>
                    <h3>GLB / VRM 監査</h3>
                    <p className="text-muted-foreground">「監査するモデル」からファイルを選択</p>
                  </>}
                </div>
              </div>
            ) : visible && <Overlay rows={rows} />
          )}
          <div
            className="lab-flash absolute inset-0 pointer-events-none border-2 border-foreground"
            data-flash={flash}
          />
          {params.view === '左右眼比較' && !loading && !error && <div className="lab-eye-labels" aria-label="左眼と右眼の比較"><span>左眼</span><span>右眼</span></div>}
          {shot && <Card key={shot.id} shot={shot} close={() => show(undefined)} />}
        </div>
        {(panel || fixedPanel) && (
          <aside className={'lab-controls panel scroll pad !flex-none ' + (fixedPanel ? 'w-[420px]' : 'w-[300px]')}>
            <div className="stack">
              {editingShader ? <ShaderPlayground runtime={error ? null : rt.current} /> : auditing ? <ModelAuditMode
                invalidate={() => rt.current?.invalidate()} onModel={selectModel}
                onLoading={setModelLoading} recording={progress !== undefined}
                initialSample={app().deepLinkPayload?.presetParams.sampleAvatar === true} /> : <h2>パラメータ</h2>}
              {schema.filter(([k]) => !(params.mode === 'WebGL Profiler' && ['scale', 'asw'].includes(k))).map(([k, label, d, min, max, step, unit]) => (
                <label key={k} className={typeof d === 'boolean' ? 'spread' : 'field'}>
                  {typeof d === 'number' ? (
                    <>
                      <span className="spread">
                        {label}
                        <span className="num text-foreground">
                          {params[k]} <span className="text-muted-foreground">{unit}</span>
                        </span>
                      </span>
                      <input
                        aria-label={label}
                        type="range"
                        min={min}
                        max={max}
                        step={step}
                        value={Number(params[k])}
                        onChange={(e) => update({ ...params, [k]: +e.target.value })}
                      />
                    </>
                  ) : typeof d === 'boolean' ? (
                    <>
                      {label}
                      <input
                        type="checkbox"
                        checked={!!params[k]}
                        onChange={(e) => update({ ...params, [k]: e.target.checked })}
                      />
                    </>
                  ) : (
                    <>
                      <span className="whitespace-nowrap">{label}</span>
                      <select
                        className="w-full"
                        value={String(params[k])}
                        onChange={(e) => update({ ...params, [k]: e.target.value })}
                      >
                        {d.map((x) => (
                          <option key={x}>{x}</option>
                        ))}
                      </select>
                    </>
                  )}
                </label>
              ))}
              <label className="spread">描画品質
                <select value={quality} onChange={(e) => {
                  const next = e.target.value as RenderQuality
                  qualityRef.current = next
                  setQuality(next)
                  rt.current?.refresh()
                }}>
                  {['自動', '低', '中', '高'].map((item) => <option key={item}>{item}</option>)}
                </select>
              </label>
              {diagnostics.mode && <>
                <ProfilerPanel mode={diagnostics.mode} measured={diagnostics.measured} />
                <button disabled={savingMeasurement || (!!error && diagnostics.mode.mode === 'webgl') || (diagnostics.mode.mode === 'webgl' && (diagnostics.measured?.samples.length ?? 0) < 2)}
                  onClick={() => void saveMeasurement()}><Save />{savingMeasurement ? '保存中' : 'ベンチマークに保存'}</button>
              </>}
              {diagnostics.disparity && <section className="lab-diagnostics stack">
                <h3>両眼視差マップ</h3>
                <Waveform label="近クリップ → 遠クリップ" unit="deg" points={diagnostics.disparity} />
              </section>}
              {diagnostics.matrix && <section className="lab-diagnostics stack">
                <h3>変換後のポーズ行列</h3>
                <p><span className="text-success">実線 SLERP</span> / <span className="text-accent">破線 Euler</span></p>
                <table className="num" aria-label="4 × 4 ポーズ行列"><tbody>
                  {diagnostics.matrix.map((row, i) => <tr key={i}>{row.map((v, j) => <td key={j}>{Number(v.toFixed(3))}</td>)}</tr>)}
                </tbody></table>
              </section>}
              {spec === locomotion && <kbd>W / S　前後移動　 A / D　旋回</kbd>}
            </div>
          </aside>
        )}
      </div>
      <div className="relative row flex-wrap min-h-[44px] shrink-0">
        <button title="視点リセット (R)" onClick={() => rt.current?.controls.reset()}>
          <RotateCcw />
          <kbd className="border border-border-strong rounded-[4px] px-1">R</kbd> 視点
        </button>
        <button aria-pressed={paused || reduced} disabled={reduced} onClick={() => {
          pausedRef.current = !paused
          setPaused(!paused)
          rt.current?.interruptSampling()
          rt.current?.invalidate()
        }}>{reduced ? 'モーション軽減中' : paused ? '再開' : '一時停止'}</button>
        <button aria-pressed={visible} onClick={() => toggle(!visible)}>
          <kbd className="border border-border-strong rounded-[4px] px-1">H</kbd> 計器
        </button>
        {!fixedPanel && <button aria-expanded={panel} onClick={() => expand(!panel)}>
          <PanelRight />
          パラメータ
        </button>}
        <button
          className="ml-auto"
          aria-expanded={popover === 'tray'}
          onClick={() => {
            show(undefined)
            pop(popover === 'tray' ? '' : 'tray')
          }}
        >
          <Images />
          保存済み <span className="num">{snapshots.length}</span>
        </button>
        <button
          aria-label="撮影設定"
          aria-expanded={popover === 'options'}
          onClick={() => {
            show(undefined)
            pop(popover === 'options' ? '' : 'options')
          }}
        >
          <Settings2 />
          <span className="num">{factor}x</span>
        </button>
        <button className="primary" title={auditing && !modelReady ? 'モデルを読み込むと撮影できます' : 'Ctrl+Shift+S'} disabled={!captureReady || progress !== undefined} onClick={snap}>
          <Camera />
          {busy ? '撮影中' : '1 枚撮影'}
        </button>
        <label className="row text-sm border-l border-border-strong pl-3">録画時間
          <select aria-label="WebM の録画時間" disabled={!videoSupported || progress !== undefined} value={duration}
            onChange={event => setDuration(Number(event.target.value) === 5 ? 5 : 3)}>
            <option value="3">3 秒</option><option value="5">5 秒</option>
          </select>
        </label>
        {progress === undefined ? <button type="button" onClick={() => void recordVideo()}
          disabled={!videoSupported || !captureReady} aria-describedby={!videoSupported ? 'lab-video-support' : undefined}>
          <Video />動画録画（WebM）
        </button> : <div className="row flex-wrap">
          <progress aria-label="録画の進捗" className="w-16" max={1} value={progress} />
          <span role="status" className="num">{stopping || progress === 1 ? '処理中' : '残り ' + Math.ceil(duration * (1 - progress)) + ' 秒'}</span>
          <button type="button" disabled={stopping || progress === 1} onClick={() => {
            setStopping(true)
            recording.current?.stop.abort()
          }}><Square />停止</button>
        </div>}
        {popover && (
          <div className="panel absolute right-0 bottom-full pad stack max-h-[360px] overflow-auto">
            {popover === 'options' ? (
              <>
                <label>
                  解像度
                  <select className="num" value={factor} onChange={(e) => resolution(+e.target.value)}>
                    <option value={1}>1x</option>
                    <option value={2}>2x</option>
                  </select>
                </label>
                <label>
                  <input type="checkbox" checked={include} onChange={(e) => burn(e.target.checked)} />
                  計器を含める
                </label>
              </>
            ) : snapshots.length ? (
              snapshots
                .slice()
                .reverse()
                .map((s) => (
                  <button
                    key={s.id}
                    className="num !min-h-[64px]"
                    onClick={() => {
                      show(s)
                      pop('')
                    }}
                  >
                    {s.pngBase64 && <img className="w-20 max-h-[52px]" alt="" src={s.pngBase64} />}
                    {title(s)}
                  </button>
                ))
            ) : (
              '撮影はまだありません'
            )}
          </div>
        )}
      </div>
      {!videoSupported && <p id="lab-video-support" className="text-sm text-muted-foreground">
        この環境では Canvas Capture または WebM MediaRecorder を利用できません。
      </p>}
      {videoError && <p role="alert" className="row text-destructive"><TriangleAlert />{videoError}</p>}
      {video && videoUrl && <section className="panel pad row flex-wrap shrink-0" aria-label="WebM 録画結果">
        <video className="w-64 max-w-full max-h-36 rounded-control bg-surface-0" aria-label="WebM プレビュー"
          src={videoUrl} controls loop muted playsInline />
        <div className="stack">
          <p className="num">{(video.sizeBytes / 1024).toLocaleString('ja-JP', { maximumFractionDigits: 1 })} KiB</p>
          <button type="button" disabled={videoSaving} onClick={() => void saveVideo()}>
            <Download />{videoSaving ? '保存中' : 'WebM を保存'}
          </button>
        </div>
      </section>}
    </div>
  )
}
export default function LabView() {
  const [i, set] = useState(() => {
    const presetParams = app().deepLinkPayload?.presetParams
    if (presetParams?.panel === 'vr-color-lab' || presetParams?.sceneId === 'vr-color-lab') return scenes.length + 1
    if (presetParams?.panel === 'texture-budget' || presetParams?.sceneId === 'texture-budget') return scenes.length
    return Math.max(0, scenes.findIndex((scene) => scene.id === presetParams?.sceneId))
  })
  const id = useAppStore((s) => s.selectedHeadsetId)
  const labScene = scenes[i]?.id ?? (i === scenes.length ? 'texture-budget' : 'vr-color-lab')
  useEffect(() => app().remember({ labScene }), [labScene])
  const preset = useAppStore((s) => s.deepLinkPayload?.presetParams)
  useEffect(() => {
    const saved = HEADSETS.find((h) => h.id === preset?.headsetId)
    if (saved && saved.id !== app().selectedHeadsetId) app().selectHeadset(saved.id)
  }, [preset])
  return (
    <Tabs names={[...scenes.map((s) => s.name), 'テクスチャ圧縮・VRAM', 'VR カラー・OLED']} index={i} change={set}>
      {labScene === 'vr-color-lab' ? <VrColorLabPanel />
        : labScene === 'texture-budget' ? <TextureBudgetPanel /> : <Experiment key={i + id} spec={scenes[i]} />}
    </Tabs>
  )
}
