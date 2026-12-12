import * as T from 'three'
import { calculatePpd } from '@/core/optics'
import { colors as c } from '../sceneColors'
import { V, stage, line, label, solid, read, type LabScene } from './types'
export const stereo: LabScene = {
  id: 'stereo',
  name: 'Stereo Frustum',
  controls: (h) => [
    ['ipdMm', 'IPD', 64, 50, 80, 0.5, 'mm'],
    ['distanceM', '収束面', 1.5, 0.2, 5, 0.1, 'm'],
    ['horizontal', '水平 FOV', h.fovHorizontal || 104, 30, 150, 1, 'deg'],
    ['vertical', '垂直 FOV', h.fovVertical || 96, 30, 150, 1, 'deg'],
    ['near', 'Near', 0.15, 0.01, 0.9, 0.01, 'm'],
    ['far', 'Far', 2.5, 1, 6, 0.1, 'm'],
  ],
  create(p, h) {
    const { ipdMm, distanceM, horizontal, vertical, near, far } = p as Record<string, number>
    const scene = stage(-1.8, 18),
      w = Math.tan((horizontal * Math.PI) / 360),
      v = Math.tan((vertical * Math.PI) / 360)
    for (const sign of [-1, 1]) {
      const color = sign < 0 ? c.left : c.right,
        x = (sign * ipdMm) / 2000,
        origin = new V(x, 0, 0)
      solid(scene, new T.BoxGeometry(0.052, 0.05, 0.1), color, new V(x, 0, 0.05))
      const tag = new V(sign * 0.68, 0.48, 0.55)
      line(scene, [origin, tag], color)
      label(scene, sign < 0 ? 'L' : 'R', tag, color, 0.4)
      const corners = (d: number) =>
        [
          [-1, 1],
          [1, 1],
          [1, -1],
          [-1, -1],
        ].map(([a, b]) => new V(x * (1 - d / distanceM) + a * w * d, b * v * d, -d))
      for (const d of [near, far]) {
        const pts = corners(d)
        line(scene, [...pts, pts[0]], color)
      }
      for (const target of corners(far)) line(scene, [origin, target], color)
      line(scene, [origin, new V(0, 0, -distanceM)], color)
    }
    const plane = new T.Mesh(
      new T.PlaneGeometry(w * distanceM * 2, v * distanceM * 2),
      new T.MeshBasicMaterial({
        color: c.glass,
        transparent: true,
        opacity: 0.16,
        side: T.DoubleSide,
        depthWrite: false,
      }),
    )
    plane.position.z = -distanceM
    scene.add(plane)
    const edges = new T.LineSegments(
      new T.EdgesGeometry(plane.geometry),
      new T.LineBasicMaterial({ color: c.glass }),
    )
    plane.add(edges)
    solid(scene, new T.TorusGeometry(0.15, 0.012, 10, 64), c.white, new V(0, 0, -distanceM))
    label(scene, 'Convergence', new V(0, v * distanceM + 0.14, -distanceM), c.glass, 0.32)
    label(scene, 'Near', new V(0, -v * near - 0.24, -near), c.white, 0.39)
    label(scene, 'Far', new V(0, -v * far - 0.25, -far), c.white, 0.39)
    const size = Math.max(2, far, (far * v) / 1.25, (far * w) / 1.6, distanceM)
    return {
      scene,
      eye: new V(3.75 * size, 1.5 * size, 1.1 * size),
      target: new V(0, 0, -far * 0.58),
      readings: [
        read('ipd', 'IPD', ipdMm, 'mm'),
        read('fov', 'FOV H/V', horizontal + ' / ' + vertical, 'deg'),
        read(
          'ppd',
          'PPD',
          h.width ? calculatePpd(h.width, h.height, horizontal, vertical).average.toFixed(2) : '--',
          'px/deg',
        ),
        read('convergence', '輻輳距離', distanceM, 'm', distanceM < near || distanceM > far),
      ],
    }
  },
}
