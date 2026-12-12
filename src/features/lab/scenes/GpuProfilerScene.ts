import * as T from 'three'
import { estimateRenderCost } from '@/core/optics'
import { colors as c } from '../sceneColors'
import { stage, V, read, type LabScene } from './types'
export const gpu: LabScene = {
  id: 'gpu',
  name: 'GPU Profiler',
  controls: (h) => [
    ['objects', 'オブジェクト', 100, 10, 500, 10, ''],
    ['density', 'ポリゴン密度', 2, 0, 5, 1, ''],
    ['overdraw', '半透明レイヤー', 3, 0, 12, 1, ''],
    ['scale', 'レンダースケール', 1, 0.5, 2, 0.1, 'x'],
    ['hz', '目標', 90, 60, 144, 1, 'Hz'],
    ['asw', 'ASW', false],
    ['auto', '自動デモ', !matchMedia('(prefers-reduced-motion: reduce)').matches],
  ],
  create(p, h) {
    const { objects, density, overdraw, scale, hz } = p as Record<string, number>
    const scene = stage(-1.8),
      group = new T.Group()
    scene.add(group)
    const geom = new T.IcosahedronGeometry(0.21, density)
    const mesh = new T.InstancedMesh(geom, new T.MeshStandardMaterial({ flatShading: true }), objects)
    const cols = Math.ceil(Math.sqrt(objects)),
      space = 6 / cols
    const matrix = new T.Matrix4().makeScale(space * 1.85, space * 1.85, space * 1.85)
    for (let i = 0; i < objects; i++) {
      const x = ((i % cols) - cols / 2 + 0.5) * space,
        z = (Math.floor(i / cols) - cols / 2 + 0.5) * space
      mesh.setMatrixAt(i, matrix.setPosition(x, Math.sin(x * 2 + z) * 0.4, z))
      mesh.setColorAt(
        i,
        new T.Color(c.cold).lerp(new T.Color(c.heat), (Math.max(0, 1 - Math.hypot(x, z) / 4) * overdraw) / 9),
      )
    }
    group.add(mesh)
    for (let i = 0; i < overdraw; i++) {
      const layer = new T.Mesh(
        new T.PlaneGeometry(3.8, 3.8),
        new T.MeshBasicMaterial({
          color: c.heat,
          transparent: true,
          opacity: 0.09,
          depthWrite: false,
          side: T.DoubleSide,
        }),
      )
      layer.rotation.x = -Math.PI / 2
      layer.position.set(Math.sin(i) * 0.52, 0.7 + i * 0.09, Math.cos(i) * 0.52)
      group.add(layer)
      layer.add(
        new T.LineSegments(
          new T.EdgesGeometry(layer.geometry),
          new T.LineBasicMaterial({ color: c.right, transparent: true, opacity: 0.44 }),
        ),
      )
    }
    const calls = objects + overdraw
    const r = estimateRenderCost({
      hz,
      architecture: h.gpuArchitecture,
      baseGpuMs:
        1 + calls * 0.022 + objects * (density + 1) ** 2 * 0.001 + scale ** 2 * (1.8 + overdraw * 0.95),
      asw: !!p.asw,
      ffr: 'off',
      msaa4x: false,
    })
    const interval = (Math.ceil(r.gpuMs / r.appBudgetMs) * 1000) / r.appRenderHz
    return {
      scene,
      eye: new V(6, 5, 7),
      target: new V(),
      interval,
      readings: [
        read('load', 'Overdraw', 1 + overdraw, 'x'),
        read('draw', 'Draw calls', calls),
        read('gpu', '推定 frame', r.gpuMs.toFixed(2), 'ms', !r.fitsBudget),
        read('budget', 'Budget', r.appBudgetMs.toFixed(2), 'ms'),
        read('asw', 'ASW', p.asw ? 'ON' : 'OFF'),
      ],
      frame(dt) {
        if (p.auto) group.rotation.y += dt * 0.65
      },
    }
  },
}
