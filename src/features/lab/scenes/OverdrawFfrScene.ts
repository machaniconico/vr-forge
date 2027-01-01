import * as T from 'three'
import type { HeadsetProfile } from '@/core/headsets'
import { colors as c } from '../sceneColors'
import { dispose, label, line, read, stage, V, type Control, type LabScene, type LabSceneController, type Params } from './types'

const views = ['全景比較', '正面オーバードロー', 'Foveation 視野'] as const
const ffrLevels = ['Off', 'Low', 'Medium', 'High', 'High Top'] as const
const stereoModes = ['Single-Pass Instanced', 'Multi-Pass'] as const
const defaultFfrLevel = 'Medium'
const layersControl = ['transparentLayers', '透明レイヤー', 6, 1, 16, 1, '層'] satisfies Control
const coverageControl = ['coveragePct', '画面カバー率', 65, 10, 100, 5, '%'] satisfies Control

const ffrSavings = { Off: 0, Low: 14, Medium: 28, High: 42, 'High Top': 48 }
const ffrRadii = {
  Off: [1, 1],
  Low: [0.72, 0.91],
  Medium: [0.58, 0.81],
  High: [0.44, 0.71],
  'High Top': [0.38, 0.64],
}

function boundedParam(params: Params, [key, , fallback, min, max]: typeof layersControl) {
  const value = params[key]
  return typeof value === 'number' && Number.isFinite(value) ? T.MathUtils.clamp(value, min, max) : fallback
}

type FillProfile = HeadsetProfile & { eyeWidth?: number; eyeHeight?: number; refreshHz?: number }

export function evaluateOverdrawFfr(params: Params, headset: FillProfile) {
  const view = views.find((option) => option === params.view) ?? views[0]
  const transparentLayers = Math.round(boundedParam(params, layersControl))
  const coveragePct = boundedParam(params, coverageControl)
  const ffrLevel = ffrLevels.find((option) => option === params.ffrLevel) ?? defaultFfrLevel
  const stereoMode = stereoModes.find((option) => option === params.stereoMode) ?? stereoModes[0]
  const showHeatmap = params.showHeatmap !== false
  const showFfrZones = params.showFfrZones !== false

  const ffrSavingsPct = ffrSavings[ffrLevel]
  const effectiveOverdraw = 1 + transparentLayers * (coveragePct / 100)
  const eyeWidth = headset.eyeWidth ?? headset.width
  const eyeHeight = headset.eyeHeight ?? headset.height
  const validEyeDimensions = Number.isFinite(eyeWidth) && eyeWidth > 0
    && Number.isFinite(eyeHeight) && eyeHeight > 0
  const profileMPix = validEyeDimensions ? (eyeWidth * eyeHeight * 2) / 1e6 : 0
  const baseMPix = Number.isFinite(profileMPix) && profileMPix > 0
    ? profileMPix
    : (1832 * 1920 * 2) / 1e6
  const pixelFillMPix = baseMPix * effectiveOverdraw * (1 - ffrSavingsPct / 100)
  const multiPass = stereoMode === 'Multi-Pass'
  const stereoDrawMultiplier = multiPass ? 2.0 : 1.15
  const estimatedGpuMs = 2.0 + pixelFillMPix * 0.28 + (multiPass ? 1.8 : 0.45)
  const refreshHz = headset.refreshHz ?? (headset.refreshRates.includes(90) ? 90 : headset.refreshRates[0])
  const budgetMs = 1000 / (Number.isFinite(refreshHz) && refreshHz > 0 ? refreshHz : 90)
  const overBudget = estimatedGpuMs > budgetMs
  const overdrawWarning = effectiveOverdraw > 4.0

  return {
    view, transparentLayers, coveragePct, ffrLevel, stereoMode, showHeatmap, showFfrZones,
    ffrSavingsPct, effectiveOverdraw, baseMPix, pixelFillMPix, stereoDrawMultiplier, estimatedGpuMs,
    budgetMs, overBudget, overdrawWarning,
  }
}

function frame(parent: T.Object3D, width: number, height: number, color: string, x = 0, y = 0, z = 0) {
  return line(parent, [
    new V(x - width / 2, y - height / 2, z),
    new V(x + width / 2, y - height / 2, z),
    new V(x + width / 2, y + height / 2, z),
    new V(x - width / 2, y + height / 2, z),
    new V(x - width / 2, y - height / 2, z),
  ], color)
}

export const overdrawFfr: LabScene = {
  id: 'overdraw-ffr',
  name: 'Overdraw & FFR',
  controls: () => [
    ['view', '視点', views],
    layersControl,
    coverageControl,
    ['ffrLevel', 'FFR レベル', ffrLevels, defaultFfrLevel],
    ['stereoMode', 'ステレオ描画', stereoModes],
    ['showHeatmap', 'ヒートマップ', true],
    ['showFfrZones', 'FFR ゾーン', true],
  ],
  create(initial, headset) {
    const scene = stage(0)
    const stack = new T.Group()
    stack.name = 'transparent-stack'
    stack.position.set(-1.55, 1.75, 0)
    const planeWidth = 2.5
    const planeHeight = 1.75
    const planeGeometry = new T.PlaneGeometry(planeWidth, planeHeight)
    const layers = Array.from({ length: layersControl[4] }, (_, index) => {
      const layer = new T.Mesh(planeGeometry, new T.MeshBasicMaterial({
        transparent: true, depthWrite: false, side: T.DoubleSide, toneMapped: false,
      }))
      layer.position.z = -index * 0.17
      const edge = frame(layer, planeWidth, planeHeight, c.steel)
      edge.material.transparent = true
      edge.material.opacity = 0.48
      edge.material.depthWrite = false
      stack.add(layer)
      return layer
    })
    frame(stack, planeWidth, planeHeight, c.major, 0, 0, -2.65)

    const foveation = new T.Group()
    foveation.position.set(1.55, 1.75, 0)
    const fieldRadius = 1.23
    const field = new T.Mesh(new T.RingGeometry(fieldRadius, fieldRadius + 0.016, 96), new T.MeshBasicMaterial({
      color: c.major, side: T.DoubleSide,
    }))
    const zones = new T.Group()
    zones.name = 'ffr-zones'
    foveation.add(field, zones)
    const rings = [
      { text: '1/4×', color: c.cold, opacity: 0.14 },
      { text: '1/2×', color: c.glass, opacity: 0.17 },
      { text: '1×', color: c.left, opacity: 0.24 },
    ].map(({ text, color, opacity }, index) => {
      const zone = new T.Group()
      zone.name = 'shading-' + text
      zone.position.z = index * 0.015
      const fill = new T.Mesh(new T.CircleGeometry(1, 96), new T.MeshBasicMaterial({
        color, transparent: true, opacity, depthWrite: false, side: T.DoubleSide,
      }))
      const outline = new T.Mesh(new T.RingGeometry(0.98, 1, 96), new T.MeshBasicMaterial({
        color, side: T.DoubleSide,
      }))
      outline.position.z = 0.001
      zone.add(fill, outline)
      zones.add(zone)
      const caption = typeof document !== 'undefined' ? label(zone, text, new V(), c.white, 0.12) : undefined
      return { zone, fill, outline, caption }
    })

    const passes = new T.Group()
    passes.position.set(stack.position.x, 0.53, 0)
    const singlePass = new T.Group()
    singlePass.name = 'single-pass-frame'
    frame(singlePass, 1.9, 0.38, c.left)
    const multiPass = new T.Group()
    multiPass.name = 'multi-pass-frames'
    frame(multiPass, 0.88, 0.38, c.left, -0.51)
    frame(multiPass, 0.88, 0.38, c.right, 0.51)
    if (typeof document !== 'undefined') {
      label(singlePass, '1 PASS · L + R', new V(), c.left, 0.14)
      label(multiPass, '1 · L', new V(-0.51, 0, 0), c.left, 0.14)
      label(multiPass, '2 · R', new V(0.51, 0, 0), c.right, 0.14)
    }
    passes.add(singlePass, multiPass)
    scene.add(stack, foveation, passes)

    const warm = new T.Color(c.right)
    const hot = new T.Color(c.heat)
    const controller: LabSceneController = {
      scene, eye: new V(), target: new V(), readings: [],
      updateParams(next) {
        const result = evaluateOverdrawFfr(next, headset)
        const coverageScale = Math.sqrt(result.coveragePct / 100)
        layers.forEach((layer, index) => {
          layer.visible = index < result.transparentLayers
          layer.scale.set(coverageScale, coverageScale, 1)
          layer.material.blending = result.showHeatmap ? T.AdditiveBlending : T.NormalBlending
          layer.material.color.set(result.showHeatmap ? warm : c.steel)
          if (result.showHeatmap) layer.material.color.lerp(hot, index / (layers.length - 1))
          layer.material.opacity = result.showHeatmap ? 0.12 : 0.19
        })

        zones.visible = result.showFfrZones
        const [full, half] = ffrRadii[result.ffrLevel]
        const enabled = result.ffrLevel !== 'Off'
        const radii = [1, half, full]
        rings.forEach(({ zone, fill, outline, caption }, index) => {
          zone.visible = enabled || index === 2
          const radius = radii[index] * fieldRadius
          const inner = (radii[index + 1] ?? 0) * fieldRadius
          fill.scale.setScalar(radius)
          outline.scale.setScalar(radius)
          caption?.position.set(0, (radius + inner) / 2, 0)
        })
        multiPass.visible = result.stereoMode === 'Multi-Pass'
        singlePass.visible = !multiPass.visible

        const overview = result.view === views[0]
        stack.visible = result.view !== views[2]
        foveation.visible = result.view !== views[1]
        passes.visible = overview
        if (overview) {
          controller.eye.set(3.4, 3.1, 8.5)
          controller.target.set(0, 1.55, -0.35)
        } else {
          const focus = result.view === views[1] ? stack : foveation
          controller.target.copy(focus.position)
          controller.eye.copy(focus.position).add(new V(0, 0, result.view === views[1] ? 3.9 : 3.6))
        }
        const viewChanged = controller.view !== result.view
        controller.view = result.view
        controller.readings = [
          read('estimatedGpuMs', '推定 GPU 時間', result.estimatedGpuMs.toFixed(2), 'ms', result.overBudget),
          read('effectiveOverdraw', '実効オーバードロー', result.effectiveOverdraw.toFixed(2), 'x', result.overdrawWarning),
          read('ffrSavingsPct', 'FFR ピクセル削減', result.ffrSavingsPct, '%'),
          read('pixelFillMPix', '両眼フィル量', result.pixelFillMPix.toFixed(2), 'MPix/f'),
          read('stereoDrawMultiplier', 'ステレオ描画倍率', result.stereoDrawMultiplier.toFixed(2), 'x'),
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
