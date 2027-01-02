import { Line, Mesh, type BufferGeometry, type Material, type MeshBasicMaterial } from 'three'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { HEADSETS } from '@/core/headsets'
import { evaluatePassthroughDepthAnchor, passthroughDepthAnchor } from '../PassthroughDepthAnchorScene'
import type { LabSceneController, Params } from '../types'

describe('evaluatePassthroughDepthAnchor', () => {
  it('defaults to Soft Depth with the target behind the occluder', () => {
    const result = evaluatePassthroughDepthAnchor({})
    expect(result).toMatchObject({
      view: '全景比較', depthMode: 'Soft Depth', virtualDistanceM: 1.6, realOccluderM: 1.3,
      depthNoiseMm: 18, anchorDriftMm: 8, showDepthGrid: true, showToleranceHalo: true,
      occlusionState: 'occluded', anchorStability: 'stable',
    })
    expect(result.depthSeparationMm).toBeCloseTo(300)
  })

  it.each([
    [1.281, -19, 'front-visible'],
    [1.282, -18, 'boundary-zfight'],
    [1.3, 0, 'boundary-zfight'],
    [1.318, 18, 'boundary-zfight'],
    [1.319, 19, 'occluded'],
  ])('classifies the target at %s m around the depth noise band', (virtualDistanceM, separation, state) => {
    const result = evaluatePassthroughDepthAnchor({ virtualDistanceM })
    expect(result.depthSeparationMm).toBeCloseTo(separation)
    expect(result.occlusionState).toBe(state)
  })

  it('reports bleed with depth Off and preserves front visibility', () => {
    const behind = evaluatePassthroughDepthAnchor({ depthMode: 'Off' })
    expect(behind.occlusionState).toBe('boundary-zfight')
    expect(behind.haloEdgeErrorMm).toBeCloseTo(300)
    const front = evaluatePassthroughDepthAnchor({ depthMode: 'Off', virtualDistanceM: 1 })
    expect(front.occlusionState).toBe('front-visible')
    expect(front.haloEdgeErrorMm).toBe(0)
  })

  it('predicts less halo error with Soft Depth than with Hard Depth', () => {
    const hard = evaluatePassthroughDepthAnchor({ depthMode: 'Hard Depth', depthNoiseMm: 20 })
    const soft = evaluatePassthroughDepthAnchor({ depthMode: 'Soft Depth', depthNoiseMm: 20 })
    expect(hard.haloEdgeErrorMm).toBeCloseTo(23)
    expect(soft.haloEdgeErrorMm).toBeCloseTo(11)
  })

  it.each([[0, 'stable'], [8, 'stable'], [9, 'caution'], [20, 'caution'], [21, 'drift-warning']])(
    'classifies %s mm of drift as %s', (anchorDriftMm, tier) => {
      expect(evaluatePassthroughDepthAnchor({ anchorDriftMm }).anchorStability).toBe(tier)
    },
  )

  it('increases relocalization risk with either drift or noise and caps it at 100%', () => {
    const risk = (anchorDriftMm: number, depthNoiseMm: number) =>
      evaluatePassthroughDepthAnchor({ anchorDriftMm, depthNoiseMm }).relocalizeRiskPct
    expect(risk(0, 2)).toBeGreaterThanOrEqual(0)
    expect(risk(10, 2)).toBeGreaterThan(risk(0, 2))
    expect(risk(0, 20)).toBeGreaterThan(risk(0, 2))
    expect(risk(50, 90)).toBe(100)
  })

  it('defaults invalid inputs and clamps finite inputs at both ends of the control ranges', () => {
    expect(evaluatePassthroughDepthAnchor({
      virtualDistanceM: NaN, realOccluderM: Infinity, depthNoiseMm: -Infinity, anchorDriftMm: '10',
      view: 'invalid', depthMode: 'invalid', showDepthGrid: 'false', showToleranceHalo: 0,
    })).toEqual(evaluatePassthroughDepthAnchor({}))
    expect(evaluatePassthroughDepthAnchor({
      virtualDistanceM: -1, realOccluderM: 8, depthNoiseMm: 90, anchorDriftMm: -4,
    })).toMatchObject({ virtualDistanceM: 0.5, realOccluderM: 4, depthNoiseMm: 60, anchorDriftMm: 0 })
    expect(evaluatePassthroughDepthAnchor({
      virtualDistanceM: 6, realOccluderM: 0, depthNoiseMm: 0, anchorDriftMm: 50,
    })).toMatchObject({ virtualDistanceM: 4, realOccluderM: 0.5, depthNoiseMm: 2, anchorDriftMm: 40 })
  })
})

describe('passthroughDepthAnchor', () => {
  let controller: LabSceneController | undefined

  function create(initial: Params = {}) {
    controller = passthroughDepthAnchor.create(initial, HEADSETS[0])
    return controller
  }

  afterEach(() => {
    controller?.dispose?.()
    controller = undefined
  })

  it('updates depth rendering, drift guides, and instrument readings in place', () => {
    const lab = create()
    const { scene, updateParams } = lab
    const wall = scene.getObjectByName('real-occluder')!
    const grid = scene.getObjectByName('depth-grid')!
    const target = scene.getObjectByName('virtual-target') as Mesh<BufferGeometry, MeshBasicMaterial>
    const feather = scene.getObjectByName('soft-depth-edge')!
    const origin = scene.getObjectByName('anchor-origin')!
    const ghost = scene.getObjectByName('anchor-ghost')!
    const halo = scene.getObjectByName('tolerance-halo')!
    expect(wall.position.z).toBe(-1.3)
    expect(target.position.z).toBe(-1.6)
    expect(target.material.depthTest).toBe(true)
    expect(feather.visible).toBe(true)
    expect(ghost.position.x - origin.position.x).toBeCloseTo(0.176)
    expect(halo.children.map(({ name }) => name)).toEqual(['tolerance-10mm', 'tolerance-20mm'])

    const hard = { depthMode: 'Hard Depth', virtualDistanceM: 1.5, realOccluderM: 1.5 }
    expect(updateParams!(hard, {})).toBeUndefined()
    expect(wall.position.z).toBe(-1.5)
    expect(target.position.z).toBe(-1.5)
    expect(target.material.wireframe).toBe(true)
    expect(feather.visible).toBe(false)

    updateParams!({ depthMode: 'Off', anchorDriftMm: 24, showDepthGrid: false, showToleranceHalo: false }, hard)
    expect(target.material.depthTest).toBe(false)
    expect(target.material.wireframe).toBe(false)
    expect(grid.visible).toBe(false)
    expect(halo.visible).toBe(false)
    expect(ghost.position.x - origin.position.x).toBeCloseTo(0.528)
    expect(lab.readings).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'depthSeparationMm', value: '300.0', unit: 'mm' }),
      expect.objectContaining({ id: 'occlusionState', value: '境界の干渉', level: 'warning' }),
      expect.objectContaining({ id: 'anchorStability', value: 'ドリフト警告', level: 'warning' }),
    ]))
  })

  it('switches camera presets and preserves the camera on ordinary edits', () => {
    const lab = create()
    const { eye, target, updateParams } = lab
    const overviewEye = eye.clone()
    const boundary = { view: 'オクルージョン境界' }
    const top = { view: 'アンカー上面' }
    expect(updateParams!(boundary, {})).toBe(true)
    expect(lab.view).toBe(boundary.view)
    expect(eye.x).toBe(target.x)
    expect(eye.y).toBe(target.y)
    expect(updateParams!(top, boundary)).toBe(true)
    expect(lab.view).toBe(top.view)
    expect(eye.y - target.y).toBeGreaterThan(2)
    expect(Math.abs(eye.z - target.z)).toBeLessThan(0.2)
    const topEye = eye.clone()
    expect(updateParams!({ ...top, anchorDriftMm: 28 }, top)).toBeUndefined()
    expect(eye.equals(topEye)).toBe(true)
    expect(updateParams!({}, top)).toBe(true)
    expect(eye.equals(overviewEye)).toBe(true)
  })

  it('disposes every geometry and material exactly once, including shared and hidden resources', () => {
    const { scene, dispose } = create({ depthMode: 'Off', showDepthGrid: false, showToleranceHalo: false })
    const resources = new Set<BufferGeometry | Material>()
    scene.traverse((object) => {
      if (object instanceof Mesh || object instanceof Line) {
        resources.add(object.geometry)
        for (const material of Array.isArray(object.material) ? object.material : [object.material]) resources.add(material)
      }
    })
    const listeners = [...resources].map((resource) => {
      const listener = vi.fn()
      resource.addEventListener('dispose', listener)
      return listener
    })
    expect(listeners.length).toBeGreaterThan(0)
    dispose!()
    dispose!()
    expect(scene.children).toHaveLength(0)
    listeners.forEach((listener) => expect(listener).toHaveBeenCalledTimes(1))
  })
})
