import * as T from 'three'
import { infiniteGrid } from '@/graphics/materials'
import type { PresetValue } from '@/data/curriculum'
import type { HeadsetProfile } from '@/core/headsets'
import { colors as c } from '../sceneColors'
export interface InstrumentReadout {
  id: string
  label: string
  value: string
  unit: string
  level: 'normal' | 'warning'
  axes?: ReturnType<typeof axesOf>
}
export type Params = Record<string, PresetValue>
export type Control =
  | [string, string, number, number, number, number, string]
  | [string, string, boolean]
  | [string, string, readonly string[], defaultOption?: string]
export interface LabSceneController {
  scene: T.Scene
  eye: T.Vector3
  target: T.Vector3
  readings: InstrumentReadout[]
  updateParams?: (next: Params, prev: Params) => boolean | void
  frame?: (dt: number, keys: ReadonlySet<string>, frameMs: number | undefined) => void
  continuous?: () => boolean
  view?: string
  render?: (renderer: T.WebGLRenderer, camera: T.PerspectiveCamera) => void
  disparity?: readonly { x: number; y: number }[]
  matrix?: readonly (readonly number[])[]
  modes?: { mode: 'simulation'; budgetMs: number; gpuMs: number; estimatedDraws: number } | { mode: 'webgl'; budgetMs: number }
  dispose?: () => void
}
export interface LabScene {
  id: string
  name: string
  controls: (h: HeadsetProfile) => Control[]
  create: (params: Params, h: HeadsetProfile) => LabSceneController
}
export function read(
  id: string,
  label: string,
  value: string | number,
  unit = '',
  warning = false,
): InstrumentReadout {
  return { id, label, value: String(value), unit, level: warning ? 'warning' : 'normal' }
}
export const V = T.Vector3
export function stage(y: number) {
  const scene = new T.Scene()
  scene.background = new T.Color(c.space)
  const grid = infiniteGrid(y)
  const key = new T.DirectionalLight(c.white, 2.5)
  key.position.set(4, 6, 3)
  const rim = new T.DirectionalLight(c.left, 1.8)
  rim.position.set(-4, 3, -5)
  scene.add(grid, key, rim, new T.HemisphereLight(c.white, c.deep, 1.25))
  return scene
}
export function line(scene: T.Object3D, points: T.Vector3[], color: string) {
  const obj = new T.Line(new T.BufferGeometry().setFromPoints(points), new T.LineBasicMaterial({ color }))
  scene.add(obj)
  return obj
}
export function solid(scene: T.Object3D, geometry: T.BufferGeometry, color: string, at: T.Vector3) {
  const obj = new T.Mesh(geometry, new T.MeshStandardMaterial({ color, roughness: 0.48, metalness: 0.18 }))
  obj.position.copy(at)
  scene.add(obj)
  return obj
}
export function label(scene: T.Object3D, text: string, at: T.Vector3, color = c.white, scale = 0.29) {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 64
  const ctx = canvas.getContext('2d')!
  ctx.font = '500 42px "JetBrains Mono", monospace'
  ctx.textAlign = 'center'
  ctx.fillStyle = c.space
  const width = ctx.measureText(text).width + 24
  ctx.fillRect(256 - width / 2, 0, width, 64)
  ctx.fillStyle = color
  ctx.fillText(text, 256, 48)
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  const sprite = new T.Sprite(new T.SpriteMaterial({ map, depthTest: false, depthWrite: false }))
  sprite.position.copy(at)
  sprite.scale.set(8 * scale, scale, 1)
  sprite.renderOrder = 100
  scene.add(sprite)
  return sprite
}
export function dispose(scene: T.Object3D) {
  const geometries = new Set<T.BufferGeometry>()
  const materials = new Set<T.Material>()
  scene.traverse((o) => {
    if (o instanceof T.Mesh || o instanceof T.Line || o instanceof T.Sprite) {
      if (o instanceof T.InstancedMesh) o.dispose()
      if (!(o instanceof T.Sprite)) geometries.add(o.geometry)
      for (const mat of Array.isArray(o.material) ? o.material : [o.material]) {
        materials.add(mat)
      }
    }
  })
  geometries.forEach((geometry) => geometry.dispose())
  materials.forEach((material) => {
    if ('map' in material && material.map instanceof T.Texture) material.map.dispose()
    material.dispose()
  })
}

export function demoMotionAllowed() {
  return !globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches
}

export function axesOf(camera: T.Camera) {
  const view = camera.quaternion.clone().invert()
  return (['x', 'y', 'z'] as const).map((key, i) => {
    const direction = new V().setComponent(i, 1).applyQuaternion(view)
    return { color: c[key], name: key.toUpperCase(), x: direction.x * 18, y: -direction.y * 18 }
  })
}

export function renderLabScene(renderer: T.WebGLRenderer, camera: T.PerspectiveCamera, controller: LabSceneController) {
  if (controller.render) controller.render(renderer, camera)
  else renderer.render(controller.scene, camera)
}
