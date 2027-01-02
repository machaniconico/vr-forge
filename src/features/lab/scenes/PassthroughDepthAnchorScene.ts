import * as T from 'three'
import { colors as c } from '../sceneColors'
import { dispose, line, read, stage, V, type Control, type LabScene, type LabSceneController, type Params } from './types'

const views = ['全景比較', 'オクルージョン境界', 'アンカー上面'] as const
const depthModes = ['Hard Depth', 'Soft Depth', 'Off'] as const
const defaultDepthMode = 'Soft Depth'
const virtualDistanceControl = ['virtualDistanceM', '仮想ターゲット距離', 1.6, 0.5, 4.0, 0.1, 'm'] satisfies Control
const realOccluderControl = ['realOccluderM', '実物の遮蔽面距離', 1.3, 0.5, 4.0, 0.1, 'm'] satisfies Control
const depthNoiseControl = ['depthNoiseMm', '深度ノイズ', 18, 2, 60, 2, 'mm'] satisfies Control
const anchorDriftControl = ['anchorDriftMm', 'アンカードリフト', 8, 0, 40, 1, 'mm'] satisfies Control
const occlusionLabels = {
  occluded: '遮蔽あり', 'boundary-zfight': '境界の干渉', 'front-visible': '手前に表示',
}
const stabilityLabels = { stable: '安定', caution: '注意', 'drift-warning': 'ドリフト警告' }
const stabilityColors = { stable: c.glass, caution: c.right, 'drift-warning': c.heat }
const driftDisplayMPerMm = 0.022

function boundedParam(params: Params, [key, , fallback, min, max]: typeof virtualDistanceControl) {
  const value = params[key]
  return typeof value === 'number' && Number.isFinite(value) ? T.MathUtils.clamp(value, min, max) : fallback
}

export function evaluatePassthroughDepthAnchor(params: Params) {
  const view = views.find((option) => option === params.view) ?? views[0]
  const depthMode = depthModes.find((option) => option === params.depthMode) ?? defaultDepthMode
  const virtualDistanceM = boundedParam(params, virtualDistanceControl)
  const realOccluderM = boundedParam(params, realOccluderControl)
  const depthNoiseMm = boundedParam(params, depthNoiseControl)
  const anchorDriftMm = boundedParam(params, anchorDriftControl)
  const showDepthGrid = params.showDepthGrid !== false
  const showToleranceHalo = params.showToleranceHalo !== false

  const depthSeparationMm = (virtualDistanceM - realOccluderM) * 1000
  // Keep the inclusive boundary stable when decimal distances are subtracted as floats.
  const noiseBoundaryMm = depthNoiseMm + 1e-9
  const occlusionState: keyof typeof occlusionLabels = depthSeparationMm < -noiseBoundaryMm ? 'front-visible'
    : Math.abs(depthSeparationMm) <= noiseBoundaryMm || (depthMode === 'Off' && depthSeparationMm > 0)
      ? 'boundary-zfight'
      : 'occluded'
  const haloEdgeErrorMm = depthMode === 'Off' ? Math.max(0, depthSeparationMm)
    : depthNoiseMm * (depthMode === 'Hard Depth' ? 1.15 : 0.55)
  const anchorStability: keyof typeof stabilityLabels =
    anchorDriftMm <= 8 ? 'stable' : anchorDriftMm <= 20 ? 'caution' : 'drift-warning'
  // Drift contributes up to 70 points and sensor noise up to 30.
  const relocalizeRiskPct = T.MathUtils.clamp(
    70 * (anchorDriftMm / anchorDriftControl[4]) + 30 * (depthNoiseMm / depthNoiseControl[4]), 0, 100,
  )

  return {
    view, depthMode, virtualDistanceM, realOccluderM, depthNoiseMm, anchorDriftMm,
    showDepthGrid, showToleranceHalo, depthSeparationMm, occlusionState, haloEdgeErrorMm,
    anchorStability, relocalizeRiskPct,
  }
}

export const passthroughDepthAnchor: LabScene = {
  id: 'passthrough-depth-anchor',
  name: 'Passthrough Depth & Anchor',
  controls: () => [
    ['view', '視点', views],
    ['depthMode', '深度モード', depthModes, defaultDepthMode],
    virtualDistanceControl,
    realOccluderControl,
    depthNoiseControl,
    anchorDriftControl,
    ['showDepthGrid', '深度センサーグリッド', true],
    ['showToleranceHalo', '許容範囲リング (10 / 20 mm)', true],
  ],
  create(initial) {
    const scene = stage(0)
    const depthDemo = new T.Group()
    const wallWidth = 1.6
    const wallHeight = 1.8
    const wallDepth = 0.16
    const wallEdgeX = 0.1
    const wall = new T.Mesh(
      new T.BoxGeometry(wallWidth, wallHeight, wallDepth).translate(-wallWidth / 2, wallHeight / 2, -wallDepth / 2),
      new T.MeshStandardMaterial({ color: c.deep, roughness: 0.86 }),
    )
    wall.name = 'real-occluder'
    wall.position.x = wallEdgeX

    const grid = new T.GridHelper(1, 10, c.steel, c.major)
    grid.name = 'depth-grid'
    grid.position.set(-wallWidth / 2, wallHeight / 2, 0.003)
    grid.rotation.x = Math.PI / 2
    grid.scale.set(wallWidth, 1, wallHeight)
    grid.material.depthWrite = false
    const edge = line(wall, [new V(0, 0, 0.004), new V(0, wallHeight, 0.004)], c.steel)
    edge.material.depthWrite = false
    wall.add(grid)

    // Layer fading strips at the measured wall edge for the Soft Depth preview.
    const feather = new T.Group()
    feather.name = 'soft-depth-edge'
    const stripGeometry = new T.PlaneGeometry(1, wallHeight)
    for (const [index, opacity] of [0.56, 0.34, 0.16].entries()) {
      const strip = new T.Mesh(stripGeometry, new T.MeshBasicMaterial({
        color: c.steel, opacity, transparent: true, depthWrite: false, side: T.DoubleSide,
      }))
      strip.position.set(index + 0.5, wallHeight / 2, 0.002)
      strip.renderOrder = 3
      feather.add(strip)
    }
    wall.add(feather)

    const hologram = new T.Mesh(new T.OctahedronGeometry(0.61), new T.MeshBasicMaterial({
      color: c.left, transparent: true, depthWrite: false, side: T.DoubleSide, forceSinglePass: true,
    }))
    hologram.name = 'virtual-target'
    hologram.position.set(0.27, 1.07, 0)
    // Keep the target thin along Z so the wall tests the selected virtual distance.
    hologram.scale.z = 0.002
    hologram.renderOrder = 2
    depthDemo.add(wall, hologram)

    const anchors = new T.Group()
    anchors.position.set(1.42, 0.07, -1.35)
    const origin = new T.Mesh(new T.CylinderGeometry(0.055, 0.055, 0.1, 16), new T.MeshBasicMaterial({ color: c.white }))
    origin.name = 'anchor-origin'
    const ghost = new T.Mesh(new T.OctahedronGeometry(0.085), new T.MeshBasicMaterial({
      transparent: true, opacity: 0.82, wireframe: true, depthWrite: false,
    }))
    ghost.name = 'anchor-ghost'
    const drift = line(anchors, [new V(), new V(1, 0, 0)], c.glass)
    const halo = new T.Group()
    halo.name = 'tolerance-halo'
    for (const [mm, color] of [[10, c.glass], [20, c.right]] as const) {
      const radius = mm * driftDisplayMPerMm
      const ring = new T.Mesh(new T.RingGeometry(radius - 0.009, radius, 64), new T.MeshBasicMaterial({
        color, side: T.DoubleSide, transparent: true, opacity: 0.76, depthWrite: false,
      }))
      ring.name = `tolerance-${mm}mm`
      ring.rotation.x = -Math.PI / 2
      halo.add(ring)
    }
    anchors.add(origin, ghost, halo)
    scene.add(depthDemo, anchors)

    const controller: LabSceneController = {
      scene, eye: new V(), target: new V(), readings: [],
      updateParams(next) {
        const result = evaluatePassthroughDepthAnchor(next)
        const depthOff = result.depthMode === 'Off'
        const boundary = result.occlusionState === 'boundary-zfight'
        wall.position.z = -result.realOccluderM
        grid.visible = result.showDepthGrid
        feather.visible = result.depthMode === 'Soft Depth' && result.occlusionState !== 'front-visible'
        feather.scale.x = result.haloEdgeErrorMm / 3000
        hologram.position.z = -result.virtualDistanceM
        hologram.material.depthTest = !depthOff
        hologram.material.wireframe = boundary && result.depthMode === 'Hard Depth'
        hologram.material.color.set(boundary ? c.right : c.left)
        hologram.material.opacity = boundary && !depthOff ? 0.46 : 0.85

        ghost.position.x = result.anchorDriftMm * driftDisplayMPerMm
        ghost.visible = result.anchorDriftMm > 0
        ghost.material.color.set(stabilityColors[result.anchorStability])
        drift.visible = ghost.visible
        drift.scale.x = ghost.position.x
        drift.material.color.copy(ghost.material.color)
        halo.visible = result.showToleranceHalo

        depthDemo.visible = result.view !== views[2]
        anchors.visible = result.view !== views[1]
        const viewChanged = controller.view !== result.view
        if (viewChanged) {
          if (result.view === views[1]) {
            controller.eye.set(wallEdgeX, 1.07, 1.6)
            controller.target.set(wallEdgeX, 1.07, -1.5)
          } else if (result.view === views[2]) {
            controller.target.copy(anchors.position).add(new V(0.32, 0, 0))
            controller.eye.copy(controller.target).add(new V(0, 2.6, 0.14))
          } else {
            controller.eye.set(2.05, 3.0, 3.7)
            controller.target.set(0.46, 0.84, -1.7)
          }
          controller.view = result.view
        }

        controller.readings = [
          read('depthSeparationMm', '仮想と実物の深度差', result.depthSeparationMm.toFixed(1), 'mm'),
          read('occlusionState', '遮蔽状態', occlusionLabels[result.occlusionState], '', boundary),
          read('haloEdgeErrorMm', '境界の推定誤差', result.haloEdgeErrorMm.toFixed(1), 'mm', boundary),
          read('anchorDriftMm', 'アンカードリフト', result.anchorDriftMm.toFixed(1), 'mm'),
          read('anchorStability', 'アンカー安定性', stabilityLabels[result.anchorStability], '', result.anchorStability !== 'stable'),
          read('relocalizeRiskPct', '再ローカライズのリスク', result.relocalizeRiskPct.toFixed(1), '%'),
        ]
        if (viewChanged) return true
      },
      dispose() {
        dispose(scene)
        scene.clear()
      },
    }
    controller.updateParams!(initial, {})
    return controller
  },
}
