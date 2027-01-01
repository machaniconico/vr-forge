import { AdditiveBlending, Mesh, MeshBasicMaterial, NormalBlending, type BufferGeometry } from 'three'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CUSTOM_HEADSET, HEADSETS } from '@/core/headsets'
import { overdrawFfr, evaluateOverdrawFfr } from '../OverdrawFfrScene'
import type { LabSceneController, Params } from '../types'

const headset = HEADSETS[0]

describe('evaluateOverdrawFfr', () => {
  it('calculates the default fill, overhead, and frame budget for the selected headset', () => {
    const result = evaluateOverdrawFfr({}, headset)
    const baseMPix = 2064 * 2208 * 2 / 1e6
    const fill = baseMPix * 4.9 * 0.72
    expect(result).toMatchObject({
      transparentLayers: 6, coveragePct: 65, view: '全景比較', ffrLevel: 'Medium',
      stereoMode: 'Single-Pass Instanced', showHeatmap: true, showFfrZones: true,
      effectiveOverdraw: 4.9, ffrSavingsPct: 28, stereoDrawMultiplier: 1.15,
      overdrawWarning: true, overBudget: true,
    })
    expect(result.baseMPix).toBeCloseTo(baseMPix, 10)
    expect(result.pixelFillMPix).toBeCloseTo(fill, 10)
    expect(result.estimatedGpuMs).toBeCloseTo(2 + fill * 0.28 + 0.45, 10)
    expect(result.budgetMs).toBeCloseTo(1000 / 90, 10)
  })

  it('clamps both numeric controls and defaults invalid values', () => {
    expect(evaluateOverdrawFfr({ transparentLayers: -2, coveragePct: 140 }, headset))
      .toMatchObject({ transparentLayers: 1, coveragePct: 100 })
    expect(evaluateOverdrawFfr({ transparentLayers: 24, coveragePct: 3 }, headset))
      .toMatchObject({ transparentLayers: 16, coveragePct: 10 })
    expect(evaluateOverdrawFfr({ transparentLayers: 5.8 }, headset).transparentLayers).toBe(6)
    expect(evaluateOverdrawFfr({
      transparentLayers: NaN, coveragePct: Infinity, ffrLevel: 'constructor', stereoMode: 'invalid',
      view: 'invalid', showHeatmap: 'false', showFfrZones: 0,
    }, headset)).toEqual(evaluateOverdrawFfr({}, headset))
  })

  it('uses explicit headset inputs and falls back for invalid or unset values', () => {
    const result = evaluateOverdrawFfr({}, {
      ...headset, eyeWidth: 1000, eyeHeight: 2000, refreshHz: 120,
    })
    expect(result.baseMPix).toBe(4)
    expect(result.budgetMs).toBe(1000 / 120)
    for (const profile of [
      CUSTOM_HEADSET,
      { ...headset, eyeWidth: Infinity, refreshHz: NaN },
      { ...headset, eyeHeight: -1, refreshHz: -60 },
    ]) {
      expect(evaluateOverdrawFfr({}, profile)).toMatchObject({
        baseMPix: 1832 * 1920 * 2 / 1e6, budgetMs: 1000 / 90,
      })
    }
  })

  it('uses the fallback fill when both eye dimensions are negative', () => {
    const result = evaluateOverdrawFfr({}, { ...headset, eyeWidth: -1, eyeHeight: -1 })
    expect(result.baseMPix).toBe((1832 * 1920 * 2) / 1e6)
  })

  it('reduces fill and estimated GPU time monotonically with FFR', () => {
    const results = ['Off', 'Low', 'Medium', 'High', 'High Top']
      .map((ffrLevel) => evaluateOverdrawFfr({ ffrLevel }, headset))
    expect(results.map(({ ffrSavingsPct }) => ffrSavingsPct)).toEqual([0, 14, 28, 42, 48])
    results.slice(1).forEach((result, index) => {
      expect(result.pixelFillMPix).toBeLessThan(results[index].pixelFillMPix)
      expect(result.estimatedGpuMs).toBeLessThan(results[index].estimatedGpuMs)
    })
  })

  it('adds Multi-Pass draw cost with the same pixel fill', () => {
    const single = evaluateOverdrawFfr({}, headset)
    const multi = evaluateOverdrawFfr({ stereoMode: 'Multi-Pass' }, headset)
    expect(multi.stereoDrawMultiplier).toBe(2)
    expect(multi.pixelFillMPix).toBe(single.pixelFillMPix)
    expect(multi.estimatedGpuMs - single.estimatedGpuMs).toBeCloseTo(1.8 - 0.45, 10)
  })

  it('warns only above 4x overdraw and above the frame budget', () => {
    const params = { transparentLayers: 5, coveragePct: 60 }
    const exactOverdraw = evaluateOverdrawFfr(params, headset)
    expect(exactOverdraw.effectiveOverdraw).toBe(4)
    expect(exactOverdraw.overdrawWarning).toBe(false)
    expect(evaluateOverdrawFfr({ ...params, coveragePct: 61 }, headset).overdrawWarning).toBe(true)

    const refreshHz = 1000 / exactOverdraw.estimatedGpuMs
    const atBudget = evaluateOverdrawFfr(params, { ...headset, refreshHz })
    expect(atBudget.estimatedGpuMs).toBe(atBudget.budgetMs)
    expect(atBudget.overBudget).toBe(false)
    expect(evaluateOverdrawFfr(params, { ...headset, refreshHz: refreshHz + 0.01 }).overBudget).toBe(true)
  })
})

describe('overdrawFfr', () => {
  let controller: LabSceneController | undefined

  function create(initial: Params = {}) {
    controller = overdrawFfr.create(initial, headset)
    return controller
  }

  afterEach(() => {
    controller?.dispose?.()
    controller = undefined
  })

  it('exposes the ordered FFR options and default to the Lab controls', () => {
    expect(overdrawFfr.controls(headset)).toContainEqual([
      'ffrLevel', 'FFR レベル', ['Off', 'Low', 'Medium', 'High', 'High Top'], 'Medium',
    ])
  })

  it('creates the scene and releases shared geometry and layer materials once', () => {
    const initial = { transparentLayers: 16, coveragePct: 100, ffrLevel: 'Off', stereoMode: 'Multi-Pass' }
    const { scene, readings, dispose } = create(initial)
    const layers = scene.getObjectByName('transparent-stack')!.children.filter((object) => object instanceof Mesh)
    expect(layers).toHaveLength(16)
    expect(layers.every((layer) => layer.visible)).toBe(true)
    expect(scene.getObjectByName('single-pass-frame')!.visible).toBe(false)
    expect(scene.getObjectByName('multi-pass-frames')!.visible).toBe(true)
    expect(scene.getObjectByName('shading-1/4×')!.visible).toBe(false)
    expect(scene.getObjectByName('shading-1×')!.visible).toBe(true)
    expect(readings).toEqual([
      { id: 'estimatedGpuMs', label: '推定 GPU 時間', value: evaluateOverdrawFfr(initial, headset).estimatedGpuMs.toFixed(2), unit: 'ms', level: 'warning' },
      { id: 'effectiveOverdraw', label: '実効オーバードロー', value: '17.00', unit: 'x', level: 'warning' },
      { id: 'ffrSavingsPct', label: 'FFR ピクセル削減', value: '0', unit: '%', level: 'normal' },
      { id: 'pixelFillMPix', label: '両眼フィル量', value: evaluateOverdrawFfr(initial, headset).pixelFillMPix.toFixed(2), unit: 'MPix/f', level: 'normal' },
      { id: 'stereoDrawMultiplier', label: 'ステレオ描画倍率', value: '2.00', unit: 'x', level: 'normal' },
    ])

    const mesh = layers[0] as Mesh<BufferGeometry, MeshBasicMaterial>
    const onGeometryDispose = vi.fn()
    const onMaterialDispose = vi.fn()
    mesh.geometry.addEventListener('dispose', onGeometryDispose)
    mesh.material.addEventListener('dispose', onMaterialDispose)
    dispose!()
    dispose!()
    expect(onGeometryDispose).toHaveBeenCalledTimes(1)
    expect(onMaterialDispose).toHaveBeenCalledTimes(1)
  })

  it('updates layer area, heat blending, FFR guides, and readouts in place', () => {
    const lab = create()
    const { scene, updateParams } = lab
    const stack = scene.getObjectByName('transparent-stack')!
    const layer = stack.children[0] as Mesh<BufferGeometry, MeshBasicMaterial>
    const zones = scene.getObjectByName('ffr-zones')!
    const fullZone = scene.getObjectByName('shading-1×')!
    const mediumRadius = fullZone.children[0].scale.x
    expect(layer.material.blending).toBe(AdditiveBlending)

    const next = { transparentLayers: 2, coveragePct: 25, ffrLevel: 'High', showHeatmap: false, showFfrZones: false }
    expect(updateParams!(next, {})).toBeUndefined()
    expect(stack.children.filter((object) => object instanceof Mesh && object.visible)).toHaveLength(2)
    expect(layer.scale.toArray()).toEqual([0.5, 0.5, 1])
    expect(layer.material.blending).toBe(NormalBlending)
    expect(zones.visible).toBe(false)
    expect(fullZone.children[0].scale.x).toBeLessThan(mediumRadius)
    expect(lab.readings).toContainEqual(expect.objectContaining({ id: 'ffrSavingsPct', value: '42' }))
    expect(lab.readings).toContainEqual(expect.objectContaining({ id: 'effectiveOverdraw', value: '1.50', level: 'normal' }))
    updateParams!({}, next)
    expect(zones.visible).toBe(true)
    expect(layer.material.blending).toBe(AdditiveBlending)
  })

  it('switches among the three camera presets and keeps the camera on ordinary edits', () => {
    const lab = create()
    const { eye, target, updateParams } = lab
    const overview = eye.clone()
    const front = { view: '正面オーバードロー' }
    const foveation = { view: 'Foveation 視野' }
    expect(updateParams!(front, {})).toBe(true)
    expect(lab.view).toBe(front.view)
    expect(eye.x).toBe(target.x)
    expect(eye.y).toBe(target.y)
    expect(target.x).toBeLessThan(0)
    expect(updateParams!(foveation, front)).toBe(true)
    expect(lab.view).toBe(foveation.view)
    expect(eye.x).toBe(target.x)
    expect(eye.y).toBe(target.y)
    expect(target.x).toBeGreaterThan(0)
    expect(updateParams!({ ...foveation, ffrLevel: 'Low' }, foveation)).toBeUndefined()
    expect(updateParams!({}, foveation)).toBe(true)
    expect(eye.equals(overview)).toBe(true)
  })
})
