import * as T from 'three'
import { infiniteGrid } from '@/graphics/materials'
import { colors as c } from '../sceneColors'
import { label, line, read, solid, V, type Control, type LabScene, type LabSceneController, type Params } from './types'

const referenceHeightM = 1.65
const doorHeightM = 2
const doorWidthM = 0.9
const deskHeightM = 0.72
const EPS = 1e-9

const views = ['全景比較', '一人称アイレベル', '正面ポートレート'] as const
const lightingPresets = [
  { label: 'Studio 昼光', background: c.space, key: c.white, rim: c.left, sky: c.white, ground: c.deep },
  { label: 'Night クラブ', background: 0x140d2b, key: c.violet, rim: c.left, sky: c.cold, ground: 0x342043 },
  { label: 'Sunset 夕景', background: 0x38251f, key: c.right, rim: c.violet, sky: 0xffd0a5, ground: 0x603849 },
  { label: 'Dark 暗所', background: 0x05070d, key: 0x62748e, rim: c.deep, sky: 0x44556f, ground: 0x172030 },
] as const

const avatarHeightControl = ['avatarHeightM', 'アバター身長', 1.6, 0.8, 2.2, 0.05, 'm'] satisfies Control
const eyeRatioControl = ['eyeRatio', '目線比率', 0.9, 0.82, 0.95, 0.01, ''] satisfies Control
const keyIntensityControl = ['keyIntensity', 'キーライト強度', 2.4, 0, 5, 0.1, ''] satisfies Control
const ambientIntensityControl = ['ambientIntensity', '環境光強度', 0.9, 0, 2.5, 0.1, ''] satisfies Control
const keyAzimuthControl = ['keyAzimuthDeg', 'キーライト方位', 35, -180, 180, 5, 'deg'] satisfies Control

function boundedParam(params: Params, [key, , fallback, min, max]: [string, string, number, number, number, number, string]) {
  const value = params[key]
  return typeof value === 'number' && Number.isFinite(value) ? T.MathUtils.clamp(value, min, max) : fallback
}

export function evaluateAvatarScaleLighting(params: Params) {
  const avatarHeightM = boundedParam(params, avatarHeightControl)
  const eyeRatio = boundedParam(params, eyeRatioControl)
  const keyIntensity = boundedParam(params, keyIntensityControl)
  const ambientIntensity = boundedParam(params, ambientIntensityControl)
  const keyAzimuthDeg = boundedParam(params, keyAzimuthControl)
  const eyeHeightM = avatarHeightM * eyeRatio
  const doorClearanceM = doorHeightM - avatarHeightM
  const heightRatioPercent = (avatarHeightM / referenceHeightM) * 100
  const deskEyeDeltaM = eyeHeightM - deskHeightM
  const totalLight = keyIntensity + ambientIntensity
  const doorWarning = doorClearanceM < 0.05 - EPS
  const isDark = totalLight < 0.75 - EPS
  const isOverexposed = totalLight > 5.8 + EPS
  const lightWarning = isDark || isOverexposed
  const lightStatus = isDark ? '暗所注意' : isOverexposed ? '白飛び注意' : '適正'
  const preset = lightingPresets.find(({ label }) => label === params.lighting) ?? lightingPresets[0]
  return {
    avatarHeightM, eyeRatio, keyIntensity, ambientIntensity, keyAzimuthDeg,
    eyeHeightM, doorClearanceM, heightRatioPercent, deskEyeDeltaM, totalLight,
    doorWarning, lightWarning, lightStatus, lighting: preset.label, preset,
  }
}

function mannequin(material: T.Material) {
  const group = new T.Group()
  // Model in fractions of a meter so uniform scaling gives the exact standing height.
  function part(geometry: T.BufferGeometry, x: number, y: number, z = 0) {
    const mesh = new T.Mesh(geometry, material)
    mesh.position.set(x, y, z)
    group.add(mesh)
    return mesh
  }
  part(new T.SphereGeometry(0.073, 24, 16), 0, 0.927)
  part(new T.CapsuleGeometry(0.103, 0.18, 8, 20), 0, 0.657).scale.z = 0.66
  for (const side of [-1, 1]) {
    const arm = part(new T.CapsuleGeometry(0.034, 0.29, 8, 16), side * 0.147, 0.643)
    arm.rotation.z = side * 0.15
    part(new T.CapsuleGeometry(0.044, 0.47, 8, 16), side * 0.059, 0.286)
    part(new T.BoxGeometry(0.091, 0.044, 0.15), side * 0.059, 0.022, 0.027)
  }
  return group
}

function box(parent: T.Object3D, width: number, height: number, depth: number, color: string, x: number, y: number, z: number) {
  solid(parent, new T.BoxGeometry(width, height, depth), color, new V(x, y, z))
}

export const avatarScaleLighting: LabScene = {
  id: 'avatar-scale-lighting',
  name: 'Avatar Scale & Light',
  controls: () => [
    ['view', '視点', views],
    ['lighting', 'ライティング環境', lightingPresets.map(({ label }) => label)],
    avatarHeightControl,
    eyeRatioControl,
    keyIntensityControl,
    ambientIntensityControl,
    keyAzimuthControl,
    ['showGuides', '身長・ドア基準ガイド', true],
  ],
  create(initial) {
    const scene = new T.Scene()
    const background = new T.Color()
    scene.background = background
    const key = new T.DirectionalLight()
    key.name = 'key-light'
    const rim = new T.DirectionalLight()
    rim.name = 'rim-light'
    const hemisphere = new T.HemisphereLight()
    hemisphere.name = 'hemisphere-light'
    scene.add(infiniteGrid(0), key, rim, hemisphere)

    const avatar = mannequin(new T.MeshStandardMaterial({ color: c.white, roughness: 0.55 }))
    avatar.name = 'avatar-mannequin'
    const eyeRing = new T.Mesh(new T.TorusGeometry(0.092, 0.003, 8, 48), new T.MeshBasicMaterial({ color: c.left }))
    eyeRing.name = 'eye-level-ring'
    eyeRing.rotation.x = Math.PI / 2
    avatar.add(eyeRing)
    const reference = mannequin(new T.MeshBasicMaterial({ color: c.steel, transparent: true, opacity: 0.35, depthWrite: false }))
    reference.name = 'reference-mannequin'
    reference.position.x = -1.25
    reference.scale.setScalar(referenceHeightM)
    scene.add(avatar, reference)

    const door = new T.Group()
    door.name = 'doorway'
    door.position.x = 1.15
    const frameThickness = 0.07
    for (const side of [-1, 1]) {
      box(door, frameThickness, doorHeightM, 0.12, c.steel, side * (doorWidthM + frameThickness) / 2, doorHeightM / 2, 0)
    }
    box(door, doorWidthM + 2 * frameThickness, frameThickness, 0.12, c.steel, 0, doorHeightM + frameThickness / 2, 0)
    scene.add(door)

    const desk = new T.Group()
    desk.name = 'desk'
    desk.position.set(-2.45, 0, 0)
    const topThickness = 0.045
    const legHeight = deskHeightM - topThickness
    box(desk, 1.2, topThickness, 0.6, c.glass, 0, deskHeightM - topThickness / 2, 0)
    for (const x of [-0.53, 0.53]) {
      for (const z of [-0.23, 0.23]) box(desk, 0.05, legHeight, 0.05, c.steel, x, legHeight / 2, z)
    }
    scene.add(desk)

    const guides = new T.Group()
    guides.name = 'height-guides'
    scene.add(guides)
    const rulerX = -0.62
    line(guides, [new V(rulerX, 0, 0), new V(rulerX, doorHeightM, 0)], c.major)
    for (const height of [0.5, 1, 1.5, doorHeightM]) {
      line(guides, [new V(rulerX, height, 0), new V(rulerX + 0.09, height, 0)], c.steel)
      if (typeof document !== 'undefined') {
        label(guides, height.toFixed(1) + ' m', new V(rulerX, height + 0.06, 0.05), c.white, 0.088)
      }
    }
    line(guides, [
      new V(door.position.x - doorWidthM / 2, doorHeightM, 0.061),
      new V(door.position.x + doorWidthM / 2, doorHeightM, 0.061),
    ], c.right)

    const controller: LabSceneController = {
      scene, eye: new V(), target: new V(), readings: [],
      updateParams(next) {
        const result = evaluateAvatarScaleLighting(next)
        const { avatarHeightM, eyeRatio, eyeHeightM, keyAzimuthDeg, keyIntensity, ambientIntensity, preset } = result
        avatar.scale.setScalar(avatarHeightM)
        eyeRing.position.y = eyeRatio
        guides.visible = next.showGuides !== false

        background.set(preset.background)
        key.color.set(preset.key)
        rim.color.set(preset.rim)
        hemisphere.color.set(preset.sky)
        hemisphere.groundColor.set(preset.ground)
        key.intensity = keyIntensity
        rim.intensity = keyIntensity * 0.35
        hemisphere.intensity = ambientIntensity
        const azimuth = T.MathUtils.degToRad(keyAzimuthDeg)
        const x = 4 * Math.sin(azimuth), z = 4 * Math.cos(azimuth)
        key.position.set(x, 5, z)
        rim.position.set(-x, 3, -z)

        const firstPerson = next.view === views[1]
        const portrait = next.view === views[2]
        avatar.visible = !firstPerson
        if (firstPerson) {
          controller.eye.set(0, eyeHeightM, 0.18)
          controller.target.set(0.6, eyeHeightM, -2.5)
        } else if (portrait) {
          controller.eye.set(0, eyeHeightM * 0.95, 1.6)
          controller.target.set(0, eyeHeightM * 0.85, 0)
        } else {
          controller.eye.set(-0.35, 1.65, 5.1)
          controller.target.set(-0.35, 1, 0)
        }
        // LabView reapplies the camera when the view key changes, including eye-height edits in close views.
        const view = firstPerson ? views[1] : portrait ? views[2] : views[0]
        const viewKey = firstPerson || portrait ? view + '/' + eyeHeightM : view
        const viewChanged = controller.view !== viewKey
        controller.view = viewKey

        controller.readings = [
          read('eyeHeightM', '目線の高さ', eyeHeightM.toFixed(2), 'm'),
          read('doorClearanceM', 'ドア上端までの余裕', result.doorClearanceM.toFixed(2), 'm', result.doorWarning),
          read('heightRatioPercent', '基準身長 1.65 m 比', result.heightRatioPercent.toFixed(1), '%'),
          read('lighting', 'ライティング環境', result.lighting),
          read('lightStatus', '光量判定', result.lightStatus, '', result.lightWarning),
        ]
        if (viewChanged) return true
      },
    }
    controller.updateParams!(initial, {})
    return controller
  },
}
