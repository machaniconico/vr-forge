import { Box3, Color, DirectionalLight, HemisphereLight, Mesh } from 'three'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { HEADSETS } from '@/core/headsets'
import { avatarScaleLighting, evaluateAvatarScaleLighting } from '../AvatarScaleLightingScene'
import { dispose, type LabSceneController, type Params } from '../types'

describe('evaluateAvatarScaleLighting', () => {
  it('computes the default scale and light readings', () => {
    const result = evaluateAvatarScaleLighting({})
    expect(result.avatarHeightM).toBe(1.6)
    expect(result.eyeRatio).toBe(0.9)
    expect(result.eyeHeightM).toBeCloseTo(1.44)
    expect(result.doorClearanceM).toBeCloseTo(0.4, 10)
    expect(result.heightRatioPercent).toBeCloseTo(96.97)
    expect(result.deskEyeDeltaM).toBeCloseTo(0.72)
    expect(result.totalLight).toBeCloseTo(3.3, 10)
    expect(result.doorWarning).toBe(false)
    expect(result.lightWarning).toBe(false)
    expect(result.lightStatus).toBe('適正')
    expect(result.lighting).toBe('Studio 昼光')
  })

  it.each([
    [0.8, 1.2, false],
    [1.95, 0.05, false],
    [1.95001, 0.04999, true],
    [1.96, 0.04, true],
    [2.2, -0.2, true],
  ])('checks clearance at %s m', (avatarHeightM, clearance, warning) => {
    const result = evaluateAvatarScaleLighting({ avatarHeightM })
    expect(result.doorClearanceM).toBeCloseTo(clearance, 10)
    expect(result.doorWarning).toBe(warning)
  })

  it.each([
    [0.5, 0.2, '暗所注意', true],
    [0.5, 0.25, '適正', false],
    [4, 1.8, '適正', false],
    [5, 1, '白飛び注意', true],
  ])('checks light status with key %s and ambient %s', (keyIntensity, ambientIntensity, status, warning) => {
    const result = evaluateAvatarScaleLighting({ keyIntensity, ambientIntensity })
    expect(result.lightStatus).toBe(status)
    expect(result.lightWarning).toBe(warning)
  })

  it.each([
    [4.9, 0.9, 5.8, '適正', false],
    [4.90001, 0.9, 5.80001, '白飛び注意', true],
    [0.65, 0.1, 0.75, '適正', false],
    [0.5, 0.24999, 0.74999, '暗所注意', true],
  ])('checks light near the limits with key %s and ambient %s', (keyIntensity, ambientIntensity, total, status, warning) => {
    const result = evaluateAvatarScaleLighting({ keyIntensity, ambientIntensity })
    expect(result.totalLight).toBeCloseTo(total, 10)
    expect(result.lightStatus).toBe(status)
    expect(result.lightWarning).toBe(warning)
  })

  it('defaults invalid inputs and clamps out-of-range numbers', () => {
    const belowAndAbove = evaluateAvatarScaleLighting({
      avatarHeightM: 0.1, eyeRatio: 1.2, keyIntensity: -1, ambientIntensity: 3, keyAzimuthDeg: -200,
    })
    expect(belowAndAbove).toMatchObject({
      avatarHeightM: 0.8, eyeRatio: 0.95, keyIntensity: 0, ambientIntensity: 2.5, keyAzimuthDeg: -180,
    })

    const aboveAndBelow = evaluateAvatarScaleLighting({
      avatarHeightM: 3, eyeRatio: 0.7, keyIntensity: 6, ambientIntensity: -1, keyAzimuthDeg: 200,
    })
    expect(aboveAndBelow).toMatchObject({
      avatarHeightM: 2.2, eyeRatio: 0.82, keyIntensity: 5, ambientIntensity: 0, keyAzimuthDeg: 180,
    })

    expect(evaluateAvatarScaleLighting({
      avatarHeightM: NaN, eyeRatio: NaN, keyIntensity: NaN, ambientIntensity: NaN, keyAzimuthDeg: NaN,
      lighting: 'constructor',
    })).toEqual(evaluateAvatarScaleLighting({}))
  })
})

describe('avatarScaleLighting', () => {
  let controller: LabSceneController | undefined

  function create(initial: Params = {}) {
    controller = avatarScaleLighting.create(initial, HEADSETS[0])
    return controller
  }

  afterEach(() => {
    if (controller) dispose(controller.scene)
    controller = undefined
  })

  it('creates a synchronized scene in Node and releases its geometry and material', () => {
    const initial = { avatarHeightM: 1.96, lighting: 'Dark 暗所', keyIntensity: 0, ambientIntensity: 0, showGuides: false }
    const { scene, eye, target, readings } = create(initial)
    expect(eye.toArray()).toEqual([-0.35, 1.65, 5.1])
    expect(target.toArray()).toEqual([-0.35, 1, 0])
    expect(scene.getObjectByName('height-guides')!.visible).toBe(false)
    const avatar = scene.getObjectByName('avatar-mannequin')!
    expect(avatar.scale.y).toBe(1.96)
    const referenceBounds = new Box3().setFromObject(scene.getObjectByName('reference-mannequin')!)
    expect(referenceBounds.min.y).toBeCloseTo(0)
    expect(referenceBounds.max.y).toBeCloseTo(1.65)
    const deskBounds = new Box3().setFromObject(scene.getObjectByName('desk')!)
    expect(deskBounds.max.y).toBeCloseTo(0.72)
    expect(readings).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'eyeHeightM', value: '1.76' }),
      expect.objectContaining({ id: 'doorClearanceM', value: '0.04', level: 'warning' }),
      expect.objectContaining({ id: 'lighting', value: 'Dark 暗所' }),
      expect.objectContaining({ id: 'lightStatus', value: '暗所注意', level: 'warning' }),
    ]))

    const mesh = avatar.children[0] as Mesh
    const onGeometryDispose = vi.fn()
    const onMaterialDispose = vi.fn()
    mesh.geometry.addEventListener('dispose', onGeometryDispose)
    const material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material
    material.addEventListener('dispose', onMaterialDispose)
    dispose(scene)
    controller = undefined
    expect(onGeometryDispose).toHaveBeenCalledTimes(1)
    expect(onMaterialDispose).toHaveBeenCalledTimes(1)
  })

  it('updates the camera presets and follows eye height in the close views', () => {
    const { eye, target, updateParams } = create()
    const firstPerson = { view: '一人称アイレベル', avatarHeightM: 2, eyeRatio: 0.9 }
    expect(updateParams!(firstPerson, {})).toBe(true)
    expect(eye.toArray()).toEqual([0, 1.8, 0.18])
    expect(target.toArray()).toEqual([0.6, 1.8, -2.5])

    const lowerEyes = { ...firstPerson, eyeRatio: 0.85 }
    expect(updateParams!(lowerEyes, firstPerson)).toBe(true)
    expect(eye.y).toBeCloseTo(1.7)
    expect(target.y).toBeCloseTo(1.7)

    const portrait = { ...lowerEyes, view: '正面ポートレート' }
    expect(updateParams!(portrait, lowerEyes)).toBe(true)
    expect(eye.z).toBe(1.6)
    expect(eye.y).toBeCloseTo(1.7 * 0.95)
    expect(target.y).toBeCloseTo(1.7 * 0.85)
    expect(updateParams!({ ...portrait, lighting: 'Sunset 夕景' }, portrait)).toBeUndefined()
    expect(updateParams!({}, portrait)).toBe(true)
    expect(eye.toArray()).toEqual([-0.35, 1.65, 5.1])
  })

  it('updates existing lights, background, guides, and mannequin in place', () => {
    const { scene, updateParams } = create()
    const key = scene.getObjectByName('key-light') as DirectionalLight
    const rim = scene.getObjectByName('rim-light') as DirectionalLight
    const hemisphere = scene.getObjectByName('hemisphere-light') as HemisphereLight
    const guides = scene.getObjectByName('height-guides')!
    const avatar = scene.getObjectByName('avatar-mannequin')!
    const studioColors = [key.color, rim.color, hemisphere.color, hemisphere.groundColor, scene.background as Color]
      .map((color) => color.getHex())

    const next = {
      avatarHeightM: 2.2, eyeRatio: 0.85, lighting: 'Sunset 夕景', keyIntensity: 4, ambientIntensity: 1.2,
      keyAzimuthDeg: -90, showGuides: false,
    }
    updateParams!(next, {})
    const preset = evaluateAvatarScaleLighting(next).preset
    const updatedColors = [key.color, rim.color, hemisphere.color, hemisphere.groundColor, scene.background as Color]
    const expectedColors = [preset.key, preset.rim, preset.sky, preset.ground, preset.background]
    updatedColors.forEach((color, i) => {
      expect(color.equals(new Color(expectedColors[i]))).toBe(true)
      expect(color.getHex()).not.toBe(studioColors[i])
    })
    expect(key.intensity).toBe(4)
    expect(key.position.x).toBeCloseTo(-4)
    expect(key.position.z).toBeCloseTo(0)
    expect(hemisphere.intensity).toBe(1.2)
    expect(guides.visible).toBe(false)
    expect(avatar.scale.toArray()).toEqual([2.2, 2.2, 2.2])
    const bounds = new Box3().setFromObject(avatar)
    expect(bounds.min.y).toBeCloseTo(0)
    expect(bounds.max.y).toBeCloseTo(2.2)
    const eyeRing = avatar.getObjectByName('eye-level-ring')!
    expect(eyeRing.position.y * avatar.scale.y).toBeCloseTo(2.2 * 0.85)

    updateParams!({ ...next, avatarHeightM: 0.8, showGuides: true }, next)
    expect(guides.visible).toBe(true)
    expect(avatar.scale.y).toBe(0.8)
  })
})
