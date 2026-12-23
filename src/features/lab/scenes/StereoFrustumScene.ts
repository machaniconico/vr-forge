import * as T from 'three'
import { calculatePpd } from '@/core/optics'
import { opticalGlass, opticalGlow } from '@/graphics/materials'
import { colors as c } from '../sceneColors'
import { V, stage, label, solid, read, type LabScene, type LabSceneController } from './types'

const faces = [0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4,
  1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7]
const edgeOrder = [0, 1, 1, 2, 2, 3, 3, 0, 4, 5, 5, 6, 6, 7, 7, 4, 0, 4, 1, 5, 2, 6, 3, 7]
const tanDegrees = (degrees: number) => Math.tan(degrees * Math.PI / 180)
const horizontalSlope = (degrees: number) => tanDegrees(T.MathUtils.clamp(degrees, -88.9, 88.9))

function vertexBuffer(count: number) {
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.BufferAttribute(new Float32Array(count * 3), 3).setUsage(T.DynamicDrawUsage))
  return geometry
}

function write(geometry: T.BufferGeometry, points: readonly T.Vector3[], indices: readonly number[]) {
  const position = geometry.getAttribute('position')
  indices.forEach((index, i) => {
    const p = points[index]
    position.setXYZ(i, p.x, p.y, p.z)
  })
  position.needsUpdate = true
  geometry.computeBoundingSphere()
}

export const stereo: LabScene = {
  id: 'stereo',
  name: 'Stereo Frustum',
  controls: (h) => [
    ['view', '視点', ['Optical Bench', 'Left Eye', 'Right Eye', '左右眼比較']],
    ['ipdMm', 'IPD', 64, 50, 80, 0.5, 'mm'],
    ['distanceM', '輻輳面', 1.5, 0.2, 5, 0.1, 'm'],
    ['horizontal', '水平 FOV', h.fovHorizontal || 104, 30, 150, 1, 'deg'],
    ['vertical', '垂直 FOV', h.fovVertical || 96, 10, 150, 1, 'deg'],
    ['offset', '左右非対称オフセット', 0, -15, 15, 1, 'deg'],
    ['near', '近クリップ', 0.15, 0.01, 0.9, 0.01, 'm'],
    ['far', '遠クリップ', 2.5, 1, 6, 0.1, 'm'],
  ],
  create(initial, h) {
    const scene = stage(-1.8)
    const eyes = [-1, 1].map((sign) => {
      const color = sign < 0 ? c.left : c.right
      const eye = solid(scene, new T.SphereGeometry(0.028, 20, 12), color, new V())
      const tag = label(scene, sign < 0 ? 'LEFT' : 'RIGHT', new V(sign * 0.85, 0.85, 0.38), color, 0.38)
      const volume = new T.Mesh(vertexBuffer(faces.length), opticalGlass(color, 0.11))
      const edges = new T.LineSegments(vertexBuffer(edgeOrder.length), new T.LineBasicMaterial({ color, transparent: true, opacity: 0.8 }))
      const ray = new T.Line(vertexBuffer(2), new T.LineBasicMaterial({ color }))
      scene.add(volume, edges, ray)
      return { sign, eye, tag, volume, edges, ray }
    })
    const plane = new T.Mesh(new T.PlaneGeometry(2, 2), opticalGlass(c.glass, 0.29))
    plane.add(new T.LineSegments(new T.EdgesGeometry(plane.geometry), new T.LineBasicMaterial({ color: c.glass })))
    scene.add(plane)
    const focus = solid(scene, new T.TorusGeometry(0.13, 0.012, 8, 48), c.white, new V())
    const glow = new T.Mesh(new T.PlaneGeometry(0.6, 0.6), opticalGlow(c.glass))
    scene.add(glow)
    const eyeCameras = [new T.PerspectiveCamera(), new T.PerspectiveCamera()]
    const size = new T.Vector2()
    let parameters = initial
    function eyeCamera(index: number) {
      const camera = eyeCameras[index]
      const sign = eyes[index].sign
      const { near, far, horizontal, vertical, distanceM, ipdMm } = parameters as Record<string, number>
      const offset = Number(parameters.offset ?? 0)
      const x = sign * ipdMm / 2000
      const shift = -x * near / distanceM
      const left = shift - horizontalSlope(horizontal / 2 - sign * offset) * near
      const right = shift + horizontalSlope(horizontal / 2 + sign * offset) * near
      const top = tanDegrees(vertical / 2) * near
      camera.near = near
      camera.far = far
      camera.position.set(x, 0, 0)
      camera.projectionMatrix.makePerspective(left, right, top, -top, near, far)
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
      return camera
    }
    const mark = label(scene, 'CONVERGENCE', new V(), c.glass)
    const controller: LabSceneController = {
      scene, eye: new V(), target: new V(), readings: [],
      render(renderer, camera) {
        if (parameters.view === 'Left Eye' || parameters.view === 'Right Eye') {
          renderer.render(scene, eyeCamera(parameters.view === 'Left Eye' ? 0 : 1))
          return
        }
        if (parameters.view !== '左右眼比較') {
          renderer.render(scene, camera)
          return
        }
        renderer.getSize(size)
        const half = Math.floor(size.x / 2)
        renderer.setScissorTest(true)
        try {
          for (let index = 0; index < 2; index++) {
            const x = index * half
            const width = index === 0 ? half : size.x - half
            renderer.setViewport(x, 0, width, size.y)
            renderer.setScissor(x, 0, width, size.y)
            renderer.render(scene, eyeCamera(index))
          }
        } finally {
          renderer.setScissor(0, 0, size.x, size.y)
          renderer.setViewport(0, 0, size.x, size.y)
          renderer.setScissorTest(false)
        }
      },
      updateParams(p) {
        parameters = p
        const { ipdMm, distanceM, horizontal, vertical, near, far } = p as Record<string, number>
        const offset = Number(p.offset ?? 0)
        const v = tanDegrees(vertical / 2)
        const view = String(p.view ?? 'Optical Bench')
        const bench = view === 'Optical Bench'
        const split = view === '左右眼比較'
        const selected = view === 'Left Eye' ? -1 : 1
        for (const { sign, eye, tag, volume, edges, ray } of eyes) {
          const x = sign * ipdMm / 2000
          const corners = (d: number) => {
            const midpoint = x * (1 - d / distanceM)
            const left = midpoint - d * horizontalSlope(horizontal / 2 - sign * offset)
            const right = midpoint + d * horizontalSlope(horizontal / 2 + sign * offset)
            return [new V(left, v * d, -d), new V(right, v * d, -d), new V(right, -v * d, -d), new V(left, -v * d, -d)]
          }
          const points = [...corners(near), ...corners(far)]
          write(volume.geometry, points, faces)
          volume.geometry.computeVertexNormals()
          write(edges.geometry, points, edgeOrder)
          eye.position.set(x, 0, 0)
          eye.visible = tag.visible = ray.visible = bench
          volume.visible = bench
          edges.visible = bench || (!split && sign === selected)
          write(ray.geometry, [eye.position, new V(0, 0, -distanceM)], [0, 1])
        }
        const w = horizontalSlope(horizontal / 2) * distanceM
        plane.scale.set(w, v * distanceM, 1)
        plane.position.z = focus.position.z = glow.position.z = -distanceM
        glow.visible = bench
        mark.position.set(0, v * distanceM + 0.18, -distanceM)
        mark.visible = bench
        // 計器が重なる上下の余白を初期のベンチ視点に確保する。
        const size = 1.7 * Math.max(2, far, far * v / 1.25, far * horizontalSlope(horizontal / 2 + Math.abs(offset)) / 1.6, distanceM)
        controller.eye.set(bench ? 2.25 * size : selected * ipdMm / 2000, bench ? 1.19 * size : 0, bench ? size : 0)
        controller.target.set(0, 0, bench ? -far * 0.55 : -distanceM)
        controller.view = bench ? view : [view, ipdMm, distanceM, vertical, horizontal, offset].join('/')
        const disparityAt = (depth: number) =>
          2 * (Math.atan(ipdMm / 2000 / depth) - Math.atan(ipdMm / 2000 / distanceM)) * 180 / Math.PI
        controller.disparity = Array.from({ length: 41 }, (_, i) => {
          const x = near + (far - near) * i / 40
          return { x, y: disparityAt(x) }
        })
        controller.readings = [
          read('ipd', 'IPD', ipdMm, 'mm'),
          read('fov', '水平 / 垂直 FOV', horizontal + ' / ' + vertical, 'deg'),
          read('ppd', '平均 PPD', h.width ? calculatePpd(h.width, h.height, horizontal, vertical).average.toFixed(2) : '--', 'px/deg'),
          read('convergence', '輻輳距離', distanceM, 'm', distanceM < near || distanceM > far),
          read('disparity', '画面中央の水平視差', disparityAt(near).toFixed(2), 'deg（近面）'),
        ]
      },
    }
    controller.updateParams!(initial, {})
    return controller
  },
}
