import * as T from 'three'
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
  | [string, string, readonly string[]]
export interface LabSceneController {
  scene: T.Scene
  eye: T.Vector3
  target: T.Vector3
  readings: InstrumentReadout[]
  frame?: (dt: number, keys: Set<string>, camera: T.PerspectiveCamera) => void
  interval?: number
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
export function stage(y: number, size = 16) {
  const scene = new T.Scene()
  scene.background = new T.Color(c.space)
  const grid = new T.GridHelper(size, 40, c.major, c.grid)
  grid.position.y = y
  const key = new T.DirectionalLight(c.white, 2.5)
  key.position.set(4, 6, 3)
  scene.add(grid, key, new T.HemisphereLight(c.white, c.deep, 1.7))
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
  ctx.fillStyle = color
  ctx.fillText(text, 256, 48)
  const map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  const sprite = new T.Sprite(new T.SpriteMaterial({ map, depthTest: false, depthWrite: false }))
  sprite.position.copy(at)
  sprite.scale.set(8 * scale, scale, 1)
  sprite.renderOrder = 100
  scene.add(sprite)
}
export function dispose(scene: T.Scene) {
  scene.traverse((o) => {
    if (o instanceof T.Mesh || o instanceof T.Line || o instanceof T.Sprite) {
      if (o instanceof T.InstancedMesh) o.dispose()
      if (!(o instanceof T.Sprite)) o.geometry.dispose()
      for (const mat of Array.isArray(o.material) ? o.material : [o.material]) {
        mat.map?.dispose()
        mat.dispose()
      }
    }
  })
}

export function axesOf(camera: T.Camera) {
  const view = camera.quaternion.clone().invert()
  return (['x', 'y', 'z'] as const).map((key, i) => {
    const direction = new V().setComponent(i, 1).applyQuaternion(view)
    return { color: c[key], name: key.toUpperCase(), x: direction.x * 18, y: -direction.y * 18 }
  })
}
