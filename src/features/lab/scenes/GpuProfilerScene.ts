import * as T from 'three'
import { simulateGpu } from '@/core/profiler'
import { layerCenter, MAX_OVERDRAW_LAYERS, opticalGlass, overdrawHeatmap } from '@/graphics/materials'
import { colors as c } from '../sceneColors'
import { demoMotionAllowed, stage, V, read, type LabScene, type LabSceneController } from './types'

export const gpu: LabScene = {
  id: 'gpu',
  name: 'GPU Profiler',
  controls: () => [
    ['mode', '計測モード', ['GPU Simulator', 'WebGL Profiler']],
    ['objects', 'オブジェクト', 100, 10, 500, 10, ''],
    ['density', 'ポリゴン密度', 2, 0, 5, 1, ''],
    ['overdraw', '半透明レイヤー', 3, 0, MAX_OVERDRAW_LAYERS, 1, ''],
    ['scale', 'レンダースケール（推定）', 1, 0.5, 2, 0.1, 'x'],
    ['hz', '目標', 90, 60, 144, 1, 'Hz'],
    ['asw', 'ASW（推定）', false],
    ['auto', '自動回転', demoMotionAllowed()],
  ],
  create(initial, headset) {
    let p = initial
    const scene = stage(-1.1)
    const group = new T.Group()
    const objects = new T.InstancedMesh(new T.IcosahedronGeometry(0.21, Number(initial.density)),
      new T.MeshStandardMaterial({ color: c.steel, roughness: 0.32, metalness: 0.48, flatShading: true }), 500)
    const layerGeometry = new T.PlaneGeometry(3.8, 3.8)
    const layerMaterial = opticalGlass(c.right, 0.3)
    const layers = Array.from({ length: MAX_OVERDRAW_LAYERS }, (_, i) => {
      const plane = new T.Mesh(layerGeometry, layerMaterial)
      const at = layerCenter(i)
      plane.rotation.x = -Math.PI / 2
      plane.position.set(at.x, 0.45 + i * 0.085, at.y)
      return plane
    })
    group.add(objects, ...layers)
    const heatmap = new T.Mesh(new T.PlaneGeometry(5.8, 5.8), overdrawHeatmap())
    heatmap.rotation.x = -Math.PI / 2
    heatmap.position.y = 0.53
    scene.add(group, heatmap)
    const matrix = new T.Matrix4()
    const controller: LabSceneController = {
      scene, eye: new V(6, 5.8, 7), target: new V(), readings: [],
      continuous: () => p.mode === 'WebGL Profiler' || !!p.auto,
      frame(dt) {
        if (p.auto) {
          group.rotation.y += dt * 0.36
          heatmap.rotation.z = group.rotation.y
        }
      },
      updateParams(next, prev) {
        p = next
        const input = {
          objects: Number(p.objects), density: Number(p.density), overdraw: Number(p.overdraw),
          scale: Number(p.scale), hz: Number(p.hz), asw: !!p.asw,
        }
        if (p.density !== prev.density) {
          objects.geometry.dispose()
          objects.geometry = new T.IcosahedronGeometry(0.21, input.density)
        }
        if (p.objects !== prev.objects) {
          objects.count = input.objects
          const cols = Math.ceil(Math.sqrt(input.objects)), spacing = 6 / cols
          matrix.makeScale(spacing * 1.85, spacing * 1.85, spacing * 1.85)
          for (let i = 0; i < input.objects; i++) {
            const x = (i % cols - (cols - 1) / 2) * spacing
            const z = (Math.floor(i / cols) - (cols - 1) / 2) * spacing
            objects.setMatrixAt(i, matrix.setPosition(x, Math.sin(x * 2 + z) * 0.24, z))
          }
          objects.instanceMatrix.needsUpdate = true
          objects.computeBoundingSphere()
        }
        const webgl = p.mode === 'WebGL Profiler'
        layers.forEach((layer, i) => { layer.visible = webgl && i < input.overdraw })
        heatmap.visible = !webgl
        heatmap.material.uniforms.layers.value = input.overdraw
        if (webgl) {
          controller.modes = { mode: 'webgl', budgetMs: 1000 / input.hz }
          controller.readings = [read('source', '計測区分', 'ローカル実測')]
        } else {
          const result = simulateGpu(input, headset.gpuArchitecture)
          controller.modes = { mode: 'simulation', budgetMs: result.appBudgetMs, gpuMs: result.gpuMs, estimatedDraws: result.estimatedDraws }
          controller.readings = [
            read('source', '計測区分', '推定'),
            read('draw', '想定描画呼び出し', result.estimatedDraws),
            read('gpu', 'GPU 時間', result.gpuMs.toFixed(2), 'ms', !result.fitsBudget),
            read('budget', 'アプリ予算', result.appBudgetMs.toFixed(2), 'ms'),
            read('layers', '最大重複層', input.overdraw),
          ]
        }
      },
    }
    controller.updateParams!(initial, { density: initial.density })
    return controller
  },
}
