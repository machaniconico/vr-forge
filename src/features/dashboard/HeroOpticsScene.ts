/*
 * Dashboard のヒーロー 3D。three を静的 import するので、このモジュールは必ず動的 import() で読む。
 * 形は模式図: 画角は実値、眼間と奥行きは見やすさのために拡大している。
 */
import * as T from 'three'

export interface HeroOptics {
  fovHorizontal: number
  fovVertical: number
}
export interface HeroSceneHandle {
  update: (optics: HeroOptics) => void
  setRunning: (running: boolean) => void
  dispose: () => void
}

const EYE_SPACING = 0.5
const NEAR = 0.26
const CONVERGENCE = 0.68
const FAR = 0.98
const LENS = 0.17
const FRAME_MS = 1000 / 30
const TARGET = new T.Vector3(0, -0.02, -0.36)
const RADIUS = 4.9
const BASE_AZIMUTH = 0.7
const BASE_ELEVATION = 0.4

function palette() {
  const style = getComputedStyle(document.documentElement)
  const color = (name: string) => new T.Color(style.getPropertyValue(name).trim())
  return {
    space: color('--color-surface-0'),
    metal: color('--color-surface-3'),
    grid: color('--color-border'),
    gridMajor: color('--color-border-strong'),
    steel: color('--color-muted-foreground'),
    wire: color('--color-foreground'),
    heat: color('--color-accent'),
    glow: color('--color-temper-a'),
  }
}
type Palette = ReturnType<typeof palette>

function segments(points: T.Vector3[], color: T.Color, opacity = 1) {
  return new T.LineSegments(
    new T.BufferGeometry().setFromPoints(points),
    new T.LineBasicMaterial({ color, transparent: opacity < 1, opacity, fog: false }),
  )
}
const loop = (points: T.Vector3[]) => points.flatMap((point, i) => [point, points[(i + 1) % points.length]])

function label(text: string, color: T.Color, background: T.Color, at: T.Vector3) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 64
  const context = canvas.getContext('2d')!
  context.font = '500 44px "JetBrains Mono", monospace'
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  context.fillStyle = background.getStyle()
  context.fillRect(6, 4, 52, 56)
  context.fillStyle = '#' + color.getHexString()
  context.fillText(text, 32, 34)
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  const sprite = new T.Sprite(new T.SpriteMaterial({ map, depthTest: false, depthWrite: false, fog: false }))
  sprite.position.copy(at)
  sprite.scale.setScalar(0.2)
  return sprite
}

/** 左右の視錐台と輻輳面。画角が変わるたびに作り直す */
function frusta({ fovHorizontal, fovVertical }: HeroOptics, c: Palette) {
  const group = new T.Group()
  const tanH = Math.tan((Math.min(150, fovHorizontal) * Math.PI) / 360)
  const tanV = Math.tan((Math.min(150, fovVertical) * Math.PI) / 360)
  for (const sign of [-1, 1]) {
    const x = (sign * EYE_SPACING) / 2
    const color = sign < 0 ? c.heat : c.wire
    const corners = (d: number) =>
      [
        [-1, 1],
        [1, 1],
        [1, -1],
        [-1, -1],
      ].map(([a, b]) => new T.Vector3(x * (1 - d / CONVERGENCE) + a * tanH * d, b * tanV * d, -d))
    const near = corners(NEAR)
    const far = corners(FAR)
    const eye = new T.Vector3(x, 0, 0)
    group.add(
      segments(loop(far), color, 0.95),
      segments(loop(near), color, 0.7),
      segments(far.flatMap((point) => [eye, point]), color, 0.5),
    )
    const sides = near.flatMap((point, i) => {
      const next = (i + 1) % 4
      return [point, far[i], far[next], point, far[next], near[next]]
    })
    group.add(
      new T.Mesh(
        new T.BufferGeometry().setFromPoints(sides),
        new T.MeshBasicMaterial({
          color,
          transparent: true,
          opacity: sign < 0 ? 0.075 : 0.035,
          side: T.DoubleSide,
          depthWrite: false,
          blending: T.AdditiveBlending,
          fog: false,
        }),
      ),
    )
    group.add(label(sign < 0 ? 'L' : 'R', color, c.space, new T.Vector3(x + sign * 0.06, LENS + 0.3, 0)))
  }
  const w = tanH * CONVERGENCE
  const h = tanV * CONVERGENCE
  const plane = new T.Mesh(
    new T.PlaneGeometry(w * 2, h * 2),
    new T.MeshBasicMaterial({ color: c.glow, transparent: true, opacity: 0.05, side: T.DoubleSide, depthWrite: false, fog: false }),
  )
  plane.position.z = -CONVERGENCE
  const outline = [
    new T.Vector3(-w, h, -CONVERGENCE),
    new T.Vector3(w, h, -CONVERGENCE),
    new T.Vector3(w, -h, -CONVERGENCE),
    new T.Vector3(-w, -h, -CONVERGENCE),
  ]
  const cross = [
    [-0.16, 0, 0.16, 0],
    [0, -0.16, 0, 0.16],
  ].flatMap(([x1, y1, x2, y2]) => [new T.Vector3(x1, y1, -CONVERGENCE), new T.Vector3(x2, y2, -CONVERGENCE)])
  const reticle = new T.Mesh(new T.TorusGeometry(0.09, 0.006, 8, 64), new T.MeshBasicMaterial({ color: c.glow, fog: false }))
  reticle.position.z = -CONVERGENCE
  group.add(plane, segments(loop(outline), c.glow, 0.65), segments(cross, c.glow, 0.8), reticle)
  return group
}

/** レンズ鏡筒、刻印目盛り、表示パネル、外装の輪郭 */
function headsetModule(c: Palette) {
  const group = new T.Group()
  const metal = new T.MeshStandardMaterial({ color: c.metal, metalness: 0.75, roughness: 0.34, side: T.DoubleSide, fog: false })
  const rim = new T.MeshStandardMaterial({ color: c.steel, metalness: 0.85, roughness: 0.28, fog: false })
  const glass = new T.MeshStandardMaterial({
    color: c.steel,
    emissive: c.heat,
    emissiveIntensity: 0.14,
    metalness: 0.9,
    roughness: 0.08,
    transparent: true,
    opacity: 0.3,
    side: T.DoubleSide,
    depthWrite: false,
    fog: false,
  })
  const capRadius = 0.32
  for (const sign of [-1, 1]) {
    const x = (sign * EYE_SPACING) / 2
    const barrel = new T.Mesh(new T.CylinderGeometry(LENS + 0.012, LENS, 0.18, 56, 1, true), metal)
    barrel.rotation.x = -Math.PI / 2
    barrel.position.set(x, 0, 0)
    const front = new T.Mesh(new T.TorusGeometry(LENS + 0.012, 0.014, 12, 72), rim)
    front.position.set(x, 0, -0.09)
    const back = new T.Mesh(new T.TorusGeometry(LENS, 0.01, 10, 72), rim)
    back.position.set(x, 0, 0.09)
    const lens = new T.Mesh(new T.SphereGeometry(capRadius, 48, 12, 0, Math.PI * 2, 0, Math.asin(LENS / capRadius)), glass)
    lens.rotation.x = -Math.PI / 2
    lens.position.set(x, 0, -0.03 + Math.sqrt(capRadius ** 2 - LENS ** 2))
    const ticks = Array.from({ length: 48 }, (_, i) => {
      const angle = (i / 48) * Math.PI * 2
      const outer = LENS + (i % 4 ? 0.048 : 0.07)
      return [LENS + 0.032, outer].map((r) => new T.Vector3(x + Math.cos(angle) * r, Math.sin(angle) * r, -0.09))
    }).flat()
    const panel = new T.PlaneGeometry(LENS * 1.75, LENS * 1.75)
    const screen = new T.Mesh(
      panel,
      new T.MeshBasicMaterial({ color: c.heat, transparent: true, opacity: 0.16, side: T.DoubleSide, depthWrite: false, fog: false }),
    )
    screen.position.set(x, 0, 0.22)
    const frame = new T.LineSegments(new T.EdgesGeometry(panel), new T.LineBasicMaterial({ color: c.heat, fog: false }))
    frame.position.copy(screen.position)
    group.add(barrel, front, back, lens, segments(ticks, c.steel, 0.7), screen, frame)
  }
  const bridge = new T.Mesh(new T.BoxGeometry(EYE_SPACING - LENS * 2, 0.035, 0.05), metal)
  const width = EYE_SPACING / 2 + LENS + 0.12
  const height = LENS + 0.11
  const corner = 0.13
  const shape = new T.Shape()
    .moveTo(-width + corner, height)
    .lineTo(width - corner, height)
    .quadraticCurveTo(width, height, width, height - corner)
    .lineTo(width, -height + corner)
    .quadraticCurveTo(width, -height, width - corner, -height)
    .lineTo(0.09, -height)
    .quadraticCurveTo(0, -height + 0.14, -0.09, -height)
    .lineTo(-width + corner, -height)
    .quadraticCurveTo(-width, -height, -width, -height + corner)
    .lineTo(-width, height - corner)
    .quadraticCurveTo(-width, height, -width + corner, height)
  const outline = loop(shape.getPoints(10).map((p) => new T.Vector3(p.x, p.y, 0)))
  const shellFront = segments(outline, c.gridMajor)
  shellFront.position.z = -0.02
  const shellBack = segments(outline, c.gridMajor, 0.45)
  shellBack.position.z = 0.24
  group.add(bridge, shellFront, shellBack)
  return group
}

/** 光軸の距離目盛りと、距離で減衰する床の方眼 */
function bench(c: Palette) {
  const group = new T.Group()
  const floor = -1.3
  const grid = new T.GridHelper(14, 56, c.gridMajor, c.gridMajor)
  grid.position.y = floor
  const material = grid.material as T.LineBasicMaterial
  material.transparent = true
  material.opacity = 0.34
  const axis = [new T.Vector3(0, 0, 0), new T.Vector3(0, 0, -FAR - 0.25)]
  for (let i = 1; i <= 9; i++) {
    const z = -i * 0.125
    const half = i % 4 ? 0.022 : 0.05
    axis.push(new T.Vector3(-half, 0, z), new T.Vector3(half, 0, z))
  }
  const post = [new T.Vector3(0, floor, 0), new T.Vector3(0, -LENS - 0.11, 0)]
  group.add(grid, segments(axis, c.glow, 0.6), segments(post, c.gridMajor, 0.8))
  return group
}

function release(root: T.Object3D) {
  root.traverse((object) => {
    const item = object as T.Object3D & { geometry?: T.BufferGeometry; material?: T.Material | T.Material[] }
    if (!(object instanceof T.Sprite)) item.geometry?.dispose()
    for (const material of [item.material ?? []].flat()) {
      ;(material as T.Material & { map?: T.Texture | null }).map?.dispose()
      material.dispose()
    }
  })
}

export function mountHeroScene(host: HTMLElement, optics: HeroOptics, onLost: () => void): HeroSceneHandle {
  const canvas = document.createElement('canvas')
  canvas.className = 'hero-canvas'
  canvas.tabIndex = 0
  canvas.setAttribute('role', 'application')
  canvas.setAttribute('aria-roledescription', '3D 模式図')
  canvas.setAttribute('aria-label', '左右の視錐台の 3D 模式図。ドラッグか矢印キーで回転')
  // 失敗時は例外が呼び出し元へ伝わり、SVG の代替表示になる
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'low-power' })
  const scene = new T.Scene()
  let observer: ResizeObserver | undefined
  let frame = 0
  let mounted = false
  let disposed = false

  /** dispose 後に旧 canvas で発火しても onLost を重ねて呼ばない。dispose() から外せるよう try の外で宣言する */
  function handleContextLost(event: Event) {
    if (disposed) return
    event.preventDefault()
    onLost()
  }

  /** 初期化の途中で失敗した場合も呼ぶので、未生成の資源があっても動くようにする。二重に呼ばれても 1 回だけ解放する */
  function dispose() {
    if (disposed) return
    disposed = true
    canvas.removeEventListener('webglcontextlost', handleContextLost)
    cancelAnimationFrame(frame)
    frame = 0
    observer?.disconnect()
    release(scene)
    delete host.dataset.running
    canvas.remove()
    if (!renderer.getContext().isContextLost()) renderer.forceContextLoss()
    renderer.dispose()
  }

  try {
    host.append(canvas)

    const c = palette()
    scene.fog = new T.Fog(c.space, 4.2, 9)
    const camera = new T.PerspectiveCamera(36, 1, 0.05, 40)
    const key = new T.DirectionalLight(c.wire, 2.4)
    key.position.set(2, 3, 2)
    const rim = new T.DirectionalLight(c.heat, 3)
    rim.position.set(-3, 0.5, -2)
    scene.add(new T.HemisphereLight(c.wire, c.space, 1.3), key, rim, bench(c), headsetModule(c))
    let view = frusta(optics, c)
    scene.add(view)

    let azimuth = 0
    let elevation = 0
    let elapsed = 0
    let last = 0
    let running = false

    function draw() {
      const theta = BASE_AZIMUTH + azimuth + Math.sin(elapsed * 0.24) * 0.17
      const phi = BASE_ELEVATION + elevation
      // 横に狭い舞台では距離を取って全体を収める
      const radius = RADIUS * Math.max(1, 1.45 / camera.aspect)
      camera.position.set(
        TARGET.x + radius * Math.cos(phi) * Math.sin(theta),
        TARGET.y + radius * Math.sin(phi),
        TARGET.z + radius * Math.cos(phi) * Math.cos(theta),
      )
      camera.lookAt(TARGET)
      try {
        renderer.render(scene, camera)
      } catch (error) {
        // 初期化中は呼び出し元へ投げて SVG に切り替えさせる。描画開始後は rAF を止めて解放し、代替表示を通知する
        if (!mounted) throw error
        dispose()
        onLost()
      }
    }
    function tick(now: number) {
      if (disposed) return
      frame = requestAnimationFrame(tick)
      const delta = now - last
      if (delta < FRAME_MS - 1) return
      last = now
      elapsed += Math.min(delta, 100) / 1000
      draw()
    }
    /** 停止中の操作やリサイズは 1 フレームだけ描く */
    function request() {
      if (disposed || running || frame) return
      frame = requestAnimationFrame(() => {
        frame = 0
        draw()
      })
    }
    function rotate(dx: number, dy: number) {
      azimuth += dx
      elevation = Math.max(-0.45, Math.min(0.85, elevation + dy))
      request()
    }

    let pointer: { id: number; x: number; y: number } | null = null
    const endDrag = () => (pointer = null)
    canvas.addEventListener('pointerdown', (event) => {
      if (pointer || event.button !== 0) return
      pointer = { id: event.pointerId, x: event.clientX, y: event.clientY }
      canvas.setPointerCapture(event.pointerId)
    })
    canvas.addEventListener('pointermove', (event) => {
      if (pointer?.id !== event.pointerId) return
      rotate((pointer.x - event.clientX) * 0.006, (event.clientY - pointer.y) * 0.004)
      pointer = { id: pointer.id, x: event.clientX, y: event.clientY }
    })
    canvas.addEventListener('pointerup', endDrag)
    canvas.addEventListener('pointercancel', endDrag)
    canvas.addEventListener('lostpointercapture', endDrag)
    canvas.addEventListener('keydown', (event) => {
      const steps: Record<string, [number, number]> = {
        ArrowLeft: [-0.12, 0],
        ArrowRight: [0.12, 0],
        ArrowUp: [0, 0.08],
        ArrowDown: [0, -0.08],
      }
      const step = steps[event.key]
      if (!step) return
      event.preventDefault()
      rotate(...step)
    })
    canvas.addEventListener('webglcontextlost', handleContextLost)

    function resize() {
      const width = host.clientWidth
      const height = host.clientHeight
      if (!width || !height) return
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5))
      renderer.setSize(width, height, false)
      camera.aspect = width / height
      camera.updateProjectionMatrix()
      draw()
    }
    observer = new ResizeObserver(resize)
    observer.observe(host)
    resize()
    host.dataset.running = 'false'
    mounted = true

    return {
      update(next) {
        scene.remove(view)
        release(view)
        view = frusta(next, c)
        scene.add(view)
        request()
      },
      setRunning(next) {
        if (disposed) return
        host.dataset.running = String(next)
        if (next === running) return
        running = next
        cancelAnimationFrame(frame)
        frame = 0
        if (running) {
          last = performance.now()
          frame = requestAnimationFrame(tick)
        }
      },
      dispose,
    }
  } catch (error) {
    dispose()
    throw error
  }
}
