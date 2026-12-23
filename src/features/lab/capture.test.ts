import { expect, it } from 'vitest'
import { Mesh, PerspectiveCamera, Scene, Vector3, type Vector2, type WebGLRenderer } from 'three'
import { capture, group, corners } from './capture'
import { axesOf, dispose, read, type Params } from './scenes/types'
import { stereo } from './scenes/StereoFrustumScene'
import { coordinates } from './scenes/CoordQuaternionScene'
import { gpu } from './scenes/GpuProfilerScene'
import { locomotion } from './scenes/LocomotionVignetteScene'
import { HEADSETS } from '@/core/headsets'
import { vi } from 'vitest'

it('places each instrument in exactly one corner in DOM and PNG order', () => {
  const rows = ['title', 'frame', 'load', 'axes', 'time'].map((id) => read(id, id, 1))
  expect(corners.flatMap((corner) => group(rows, corner))).toEqual(rows)
  expect(group(rows, 'stack').map((r) => r.id)).toEqual(['frame', 'load'])
})
it('projects the camera orientation onto the axis indicator', () => {
  const camera = new PerspectiveCamera()
  expect(axesOf(camera)[0].x).toBe(18)
  camera.rotateY(Math.PI / 2)
  expect(axesOf(camera)[0].x).toBeCloseTo(0)
})
it('provides valid defaults and pauses both demos under reduced motion', () => {
  vi.stubGlobal('matchMedia', () => ({ matches: true }))
  try {
    for (const scene of [stereo, coordinates, gpu, locomotion]) {
      const fields = scene.controls(HEADSETS[0])
      expect(new Set(fields.map((f) => f[0])).size).toBe(fields.length)
      for (const [key, , value, min, max] of fields) {
        if (key === 'auto') expect(value).toBe(false)
        if (typeof value === 'number') {
          expect(value).toBeGreaterThanOrEqual(min!)
          expect(value).toBeLessThanOrEqual(max!)
        }
      }
    }
  } finally {
    vi.unstubAllGlobals()
  }
})

it('updates geometry, controls and measurement modes without replacing scene objects', () => {
  vi.stubGlobal('document', { createElement: () => ({
    width: 0, height: 0, getContext: () => ({ fillText: vi.fn(), fillRect: vi.fn(), measureText: () => ({ width: 120 }) }),
  }) })
  try {
    const h = HEADSETS[0]
    for (const spec of [stereo, coordinates, gpu, locomotion]) {
      const initial = Object.fromEntries(spec.controls(h).map(([key, , value]) => [key, typeof value === 'object' ? value[0] : value]))
      const controller = spec.create(initial, h)
      const scene = controller.scene
      const children = [...scene.children]
      const keys = new Set(['d', 'w'])
      const change: Params = spec === gpu ? { mode: 'WebGL Profiler', objects: 310, density: 4 }
        : spec === stereo ? { view: 'Left Eye', ipdMm: 72 }
        : spec === coordinates ? { yaw: -90, interpolation: 0.5 }
        : { rotation: 'smooth', speedMps: 3, vignettePercent: 100, targetHz: 120 }
      controller.updateParams?.({ ...initial, ...change }, initial)
      expect(controller.scene).toBe(scene)
      expect(controller.scene.children.every((child, i) => child === children[i])).toBe(true)
      if (spec === stereo) expect(controller.eye.x).toBeCloseTo(-0.036)
      if (spec === coordinates) expect(controller.matrix?.[3]).toEqual([0, 0, 0, 1])
      if (spec === gpu) {
        expect(controller.modes).toMatchObject({ mode: 'webgl' })
        expect(controller.readings).toEqual([read('source', '計測区分', 'ローカル実測')])
      }
      if (spec === locomotion) {
        for (let i = 0; i < 24; i++) controller.frame?.(0.05, keys, 16)
        expect(controller.readings.find((r) => r.id === 'speed')?.value).toBe('3.0')
        expect(controller.readings.find((r) => r.id === 'turn')?.value).toBe('60')
        expect(controller.readings.find((r) => r.id === 'frame')?.value).toBe('16.0 / 8.3')
        const score = Number(controller.readings.find((r) => r.id === 'score')?.value)
        controller.updateParams?.({ ...initial, ...change, vignettePercent: 0 }, { ...initial, ...change })
        expect(Number(controller.readings.find((r) => r.id === 'score')?.value)).toBeLessThan(score)
      }
      dispose(controller.scene)
    }
  } finally {
    vi.unstubAllGlobals()
  }
})

it('keeps default bench frusta clear of the top and bottom instrument bands', () => {
  vi.stubGlobal('document', { createElement: () => ({
    getContext: () => ({ fillText() {}, fillRect() {}, measureText: () => ({ width: 120 }) }),
  }) })
  try {
    const h = HEADSETS[0]
    const params = Object.fromEntries(stereo.controls(h).map(([k, , value]) => [k, typeof value === 'object' ? value[0] : value]))
    const bench = stereo.create(params, h)
    try {
      for (const [w, height] of [[640, 480], [890, 640]]) {
        const camera = new PerspectiveCamera(48, w / height, 0.01, 150)
        camera.position.copy(bench.eye)
        camera.lookAt(bench.target)
        camera.updateMatrixWorld()
        const volumes = bench.scene.children.filter(child => child instanceof Mesh && child.geometry.attributes.position.count === 36)
        expect(volumes).toHaveLength(2)
        for (const volume of volumes) {
          const vertices = (volume as Mesh).geometry.attributes.position
          for (let i = 0; i < vertices.count; i++) {
            const point = new Vector3().fromBufferAttribute(vertices, i).project(camera)
            expect(Math.abs(point.x)).toBeLessThan(1)
            expect((1 - Math.abs(point.y)) * height / 2).toBeGreaterThan(70)
          }
        }
      }
    } finally {
      dispose(bench.scene)
    }
  } finally {
    vi.unstubAllGlobals()
  }
})

it('keeps both eye frustum angles below 89 degrees at maximum FOV and offset', () => {
  vi.stubGlobal('document', { createElement: () => ({
    width: 0, height: 0, getContext: () => ({ fillText: vi.fn(), fillRect: vi.fn(), measureText: () => ({ width: 120 }) }),
  }) })
  try {
    const h = HEADSETS[0]
    const initial = { view: 'Optical Bench', ipdMm: 64, distanceM: 1.5, horizontal: 150, vertical: 96, offset: 15, near: 0.15, far: 2.5 }
    const controller = stereo.create(initial, h)
    try {
      const render = vi.fn((_scene: Scene, _camera: PerspectiveCamera) => {})
      const renderer = { render } as unknown as WebGLRenderer
      for (const view of ['Left Eye', 'Right Eye']) {
        controller.updateParams?.({ ...initial, view }, initial)
        controller.render?.(renderer, new PerspectiveCamera())
        const camera = render.mock.lastCall![1]
        const shift = -camera.position.x * initial.near / initial.distanceM
        for (const side of [-1, 1]) {
          const corner = new Vector3(side, 0, -1).applyMatrix4(camera.projectionMatrixInverse)
          const angle = Math.atan2(side * (corner.x - shift), -corner.z) * 180 / Math.PI
          expect(angle).toBeGreaterThan(0)
          expect(angle).toBeLessThan(89)
        }
      }
    } finally {
      dispose(controller.scene)
    }
  } finally {
    vi.unstubAllGlobals()
  }
})

it('copies the freshly rendered drawing buffer before restoring the interactive viewport', async () => {
  const events: string[] = []
  const source = { clientWidth: 100, clientHeight: 50 }
  const renderer = {
    domElement: source,
    getSize: (size: Vector2) => size.set(100, 50),
    getPixelRatio: () => 1.5,
    getContext: () => ({ isContextLost: () => false }),
    setDrawingBufferSize: (w: number, h: number, dpr: number) => events.push(`size ${w} × ${h} @ ${dpr}`),
    render: () => events.push('render'),
  } as unknown as WebGLRenderer
  vi.stubGlobal('document', { createElement: () => ({
    getContext: () => ({ drawImage: () => events.push('copy') }),
    toBlob: (resolve: BlobCallback) => resolve(new Blob()),
  }) })
  vi.stubGlobal('FileReader', class {
    result = 'data:image/png;base64,stub'
    onload?: () => void
    readAsDataURL() { this.onload?.() }
  })
  try {
    const result = await capture(renderer, new PerspectiveCamera(), {
      scene: new Scene(), eye: new Vector3(), target: new Vector3(), readings: [],
    }, [], 2, false)
    expect(result).toMatchObject({ width: 300, height: 150, includeOverlay: false })
    expect(events).toEqual(['size 300 × 150 @ 1', 'render', 'copy', 'size 100 × 50 @ 1.5', 'render'])
  } finally {
    vi.unstubAllGlobals()
  }
})
