import { HEADSETS } from '@/core/headsets'
import { snapshotTitle as title } from '@/core/snapshots'
import { errorMessage } from '@/core/display'
import { useCallback, useEffect, useRef, useState } from 'react'
import * as T from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { Camera, PanelRight, RotateCcw, Settings2, TriangleAlert, Images, X } from 'lucide-react'
import { useAppStore } from '@/store/useAppStore'
import { app, artifact, fail, headset, Tabs, useKey, toast } from '@/components/ui/common'
import { InlineError } from '@/components/ui/InlineError'
import { exportPngFile } from '@/lib/tauriBridge'
import { CAPTURE_EVENT } from '@/components/ui/CommandPalette'
import type { Snapshot } from '@/core/portfolioBuilder'
import { stereo } from './scenes/StereoFrustumScene'
import { coordinates } from './scenes/CoordQuaternionScene'
import { locomotion } from './scenes/LocomotionVignetteScene'
import { gpu } from './scenes/GpuProfilerScene'
import {
  axesOf,
  read,
  dispose,
  type InstrumentReadout,
  type Params,
  type LabScene,
  type LabSceneController,
} from './scenes/types'
import { capture, corners, group } from './capture'

const scenes = [stereo, coordinates, locomotion, gpu]
function Overlay({ rows }: { rows: InstrumentReadout[] }) {
  return (
    <div className="absolute inset-0 pointer-events-none num text-[12px]">
      {corners.map((corner, i) => (
        <div
          key={corner}
          className={
            'absolute border rounded-[4px] px-[10px] py-[6px] ' +
            (i % 2 ? 'right-[12px] ' : 'left-[12px] ') +
            (i > 1 ? 'bottom-[12px]' : 'top-[12px]')
          }
          style={{ background: 'color-mix(in srgb, var(--color-surface-0) 88%, transparent)' }}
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
  const [work, set] = useState(works[0]?.id ?? ''),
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
}
function Experiment({ spec }: { spec: LabScene }) {
  const h = headset(),
    schema = spec.controls(h)
  const [params, update] = useState<Params>(() => {
    const preset = app().deepLinkPayload?.presetParams
    return Object.fromEntries(
      schema.map(([key, , initial, min, max]) => {
        const value = preset?.sceneId === spec.id ? preset[key] : undefined
        if (typeof initial === 'number')
          return [
            key,
            typeof value === 'number' &&
            min !== undefined &&
            max !== undefined &&
            value >= min &&
            value <= max
              ? value
              : initial,
          ]
        if (typeof initial === 'boolean') return [key, typeof value === 'boolean' ? value : initial]
        return [key, typeof value === 'string' && initial.includes(value) ? value : initial[0]]
      }),
    )
  })
  const canvas = useRef<HTMLCanvasElement>(null),
    rt = useRef<Runtime | null>(null),
    timing = useRef(read('time', 'frame', '-- ms / --', 'FPS'))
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
    [flash, light] = useState(false),
    [popover, pop] = useState('')
  const snapshots = useAppStore((s) => s.snapshots).filter((shot) => shot.sceneId !== 'external')
  const reset = useCallback(() => {
    for (const t of app().toastQueue) if (t.action === reset) app().dismissToast(t.id)
    restart((x) => x + 1)
  }, [])
  function instruments(controller: LabSceneController) {
    return [
      read('title', spec.name, h.name),
      ...controller.readings,
      { ...read('axes', 'X Y Z', 'OpenXR RH Y-up'), axes: axesOf(rt.current!.camera) },
      timing.current,
    ]
  }
  function failure(e: unknown) {
    app().pushToast({ level: 'error', message: errorMessage(e, '撮影できませんでした'), action: reset })
  }
  useEffect(() => {
    const el = canvas.current!
    let renderer: T.WebGLRenderer | undefined,
      controls: OrbitControls | undefined,
      frame = 0
    const lost = (e: Event) => {
      e.preventDefault()
      cancelAnimationFrame(frame)
      setError('WebGL コンテキストを失いました。')
    }
    el.addEventListener('webglcontextlost', lost)
    setError('')
    load(true)
    frame = requestAnimationFrame(() => {
      try {
        renderer = new T.WebGLRenderer({ canvas: el, antialias: true, preserveDrawingBuffer: true })
        const camera = new T.PerspectiveCamera(48, 1, 0.01, 150)
        controls = new OrbitControls(camera, el)
        controls.enablePan = false
        controls.minDistance = 0.5
        controls.maxDistance = 45
        const current = spec.create(params, h)
        camera.position.copy(current.eye)
        controls.target.copy(current.target)
        controls.update()
        controls.saveState()
        const runtime: Runtime = { renderer, camera, controls, current, keys: new Set() }
        rt.current = runtime
        let last = 0,
          start = 0,
          count = 0,
          width = 0,
          height = 0
        function tick(now: number) {
          const { current, renderer, keys } = runtime
          frame = requestAnimationFrame(tick)
          if (now - last < (current.interval ?? 0) - 0.5) return
          const w = el.clientWidth,
            h = el.clientHeight
          if (!w || !h) return
          if (w !== width || h !== height) {
            width = w
            height = h
            renderer.setSize(w, h, false)
            camera.aspect = w / h
            camera.updateProjectionMatrix()
          }
          const dt = last ? Math.min(0.15, (now - last) / 1000) : 0
          current.frame?.(dt, keys, camera)
          renderer.render(current.scene, camera)
          if (!last) {
            load(false)
            start = now
            display(instruments(current))
          } else count++
          last = now
          if (now - start >= 100) {
            const ms = (now - start) / count
            timing.current = read('time', 'frame', ms.toFixed(1) + ' ms / ' + Math.round(1000 / ms), 'FPS')
            display(instruments(current))
            count = 0
            start = now
          }
        }
        frame = requestAnimationFrame(tick)
      } catch (e) {
        setError(errorMessage(e, 'WebGL を初期化できませんでした'))
        load(false)
      }
    })
    return () => {
      el.removeEventListener('webglcontextlost', lost)
      cancelAnimationFrame(frame)
      controls?.dispose()
      if (rt.current) dispose(rt.current.current.scene)
      rt.current = null
      if (renderer && !renderer.getContext().isContextLost()) renderer.forceContextLoss()
      renderer?.dispose()
    }
  }, [version])
  const previous = useRef(params)
  useEffect(() => {
    const runtime = rt.current
    if (!runtime || previous.current === params) return
    previous.current = params
    dispose(runtime.current.scene)
    runtime.current = spec.create(params, h)
  }, [params])
  async function snap() {
    const runtime = rt.current
    if (!runtime || busy || loading || error) return
    setBusy(true)
    pop('')
    try {
      const rows = instruments(runtime.current)
      const data = await capture(runtime.renderer, runtime.camera, runtime.current, rows, factor, include)
      const snapshot: Snapshot = {
        ...data,
        id: crypto.randomUUID(),
        params,
        sceneId: spec.id,
        headsetId: h.id,
        capturedAt: new Date().toISOString(),
        alt: rows.map((r) => [r.label, r.value, r.unit].join(' ')).join('、'),
      }
      app().saveSnapshot(snapshot)
      show(snapshot)
      light(true)
      requestAnimationFrame(() => requestAnimationFrame(() => light(false)))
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
      return
    }
    if (!['arrowleft', 'arrowright', 'arrowup', 'arrowdown', '+', '=', '-'].includes(key)) return
    e.preventDefault()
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
      <div className="flex flex-1 min-h-0 gap-2">
        <div className="relative flex-1 min-w-[640px] min-h-[400px] panel">
          <canvas
            key={version}
            className="absolute w-full h-full rounded-[6px]"
            ref={canvas}
            tabIndex={0}
            aria-label={spec.name + ' 矢印で回転、+ と - でズーム、R でリセット、H で計器切替、WASD で移動'}
            onKeyDown={keydown}
            onKeyUp={(e) => rt.current?.keys.delete(e.key.toLowerCase())}
            onBlur={() => rt.current?.keys.clear()}
          />
          {error ? (
            <div className="absolute inset-0 grid place-items-center p-6 bg-background">
              <InlineError message={error} retry={reset} label="再初期化" />
            </div>
          ) : loading ? (
            <div className="absolute inset-0 grid place-content-center bg-background">
              {spec.name}
              <progress />
            </div>
          ) : (
            visible && <Overlay rows={rows} />
          )}
          <div
            className="absolute inset-0 pointer-events-none rounded-[6px] border-2 border-foreground"
            style={{ opacity: flash ? 1 : 0, transition: flash ? 'none' : 'opacity 120ms ease-out' }}
          />
          {shot && <Card key={shot.id} shot={shot} close={() => show(undefined)} />}
        </div>
        {panel && (
          <aside className="panel scroll pad !flex-none w-[300px]">
            <div className="stack">
              <h2>パラメータ</h2>
              {schema.map(([k, label, d, min, max, step, unit]) => (
                <label key={k} className={typeof d === 'number' ? 'field' : 'spread'}>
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
                  ) : (
                    <>
                      {label}
                      {typeof d === 'boolean' ? (
                        <input
                          type="checkbox"
                          checked={!!params[k]}
                          onChange={(e) => update({ ...params, [k]: e.target.checked })}
                        />
                      ) : (
                        <select
                          value={String(params[k])}
                          onChange={(e) => update({ ...params, [k]: e.target.value })}
                        >
                          {d.map((x) => (
                            <option key={x}>{x}</option>
                          ))}
                        </select>
                      )}
                    </>
                  )}
                </label>
              ))}
              {spec === locomotion && <kbd>W / S　前後移動　 A / D　旋回</kbd>}
            </div>
          </aside>
        )}
      </div>
      <div className="relative row h-[44px] shrink-0">
        <button title="視点リセット (R)" onClick={() => rt.current?.controls.reset()}>
          <RotateCcw />
          <kbd className="border border-border-strong rounded-[4px] px-1">R</kbd> 視点
        </button>
        <button aria-pressed={visible} onClick={() => toggle(!visible)}>
          <kbd className="border border-border-strong rounded-[4px] px-1">H</kbd> 計器
        </button>
        <button aria-expanded={panel} onClick={() => expand(!panel)}>
          <PanelRight />
          パラメータ
        </button>
        <button
          className="ml-auto"
          aria-expanded={popover === 'tray'}
          onClick={() => {
            show(undefined)
            pop(popover === 'tray' ? '' : 'tray')
          }}
        >
          <Images />
          スナップショット <span className="num">{snapshots.length}</span>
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
        <button className="primary" title="Ctrl+Shift+S" disabled={busy || loading || !!error} onClick={snap}>
          <Camera />
          {busy ? '撮影中' : '撮影'}
        </button>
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
    </div>
  )
}
export default function LabView() {
  const [i, set] = useState(
    Math.max(
      0,
      scenes.findIndex((x) => x.id === app().deepLinkPayload?.presetParams.sceneId),
    ),
  )
  const id = useAppStore((s) => s.selectedHeadsetId)
  useEffect(() => app().remember({ labScene: scenes[i].id }), [i])
  const preset = useAppStore((s) => s.deepLinkPayload?.presetParams)
  useEffect(() => {
    const saved = HEADSETS.find((h) => h.id === preset?.headsetId)
    if (saved && saved.id !== app().selectedHeadsetId) app().selectHeadset(saved.id)
  }, [preset])
  return (
    <Tabs names={scenes.map((s) => s.name)} index={i} change={set}>
      <Experiment key={i + id} spec={scenes[i]} />
    </Tabs>
  )
}
