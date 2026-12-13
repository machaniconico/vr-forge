import * as T from 'three'
import {
  convertVector, convertPose, slerp, eulerToQuaternion, calculateWorldPoses, rotateVector,
  poseMatrix, IDENTITY_POSE, hasGimbalLockWarning, type CoordinateSystem,
} from '@/core/spatialMath'
import { colors as c } from '../sceneColors'
import { stage, label, V, read, solid, type LabScene, type LabSceneController } from './types'

const systems = ['openxr', 'unity', 'unreal', 'blender'] as const
const names = ['OpenXR', 'Unity', 'Unreal', 'Blender']
const tip = new V(0.24, 0.22, -0.57)
const samples = 65

function track(scene: T.Scene, color: string, dashed = false) {
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.BufferAttribute(new Float32Array(samples * 3), 3).setUsage(T.DynamicDrawUsage))
  const line = new T.Line(geometry, dashed ? new T.LineDashedMaterial({ color, dashSize: 0.07, gapSize: 0.04 }) : new T.LineBasicMaterial({ color }))
  if (dashed) geometry.setAttribute('lineDistance', new T.BufferAttribute(new Float32Array(samples), 1))
  scene.add(line)
  return line
}

export const coordinates: LabScene = {
  id: 'coordinates',
  name: 'Coord / Quaternion',
  controls: () => [
    ['from', '入力座標系', systems],
    ['to', '出力座標系', ['unity', 'openxr', 'unreal', 'blender']],
    ['yaw', 'ヨー', 65, -180, 180, 1, 'deg'],
    ['pitch', 'ピッチ', 45, -90, 90, 1, 'deg'],
    ['roll', 'ロール', 30, -180, 180, 1, 'deg'],
    ['interpolation', '補間の進行度', 1, 0, 1, 0.01, ''],
    ['hierarchy', 'トラッキング階層', true],
    ['unrealCentimeters', 'Unreal で cm を使用', true],
  ],
  create(initial) {
    const scene = stage(-1.4)
    const origin = new V(0, 0.36, 0)
    const models = systems.map((sys, i) => {
      const group = new T.Group()
      group.position.set((i % 2 ? 1 : -1) * 1.75, 0.1, i < 2 ? -1.6 : 1.6)
      scene.add(group)
      for (const axis of ['x', 'y', 'z'] as const) {
        const dir = new V().copy(convertVector({ x: 0, y: 0, z: 0, [axis]: 1 }, sys, 'openxr'))
        group.add(new T.ArrowHelper(dir, new V(), 0.89, new T.Color(c[axis]), 0.17, 0.09))
        label(group, axis.toUpperCase(), dir.multiplyScalar(1.04), c[axis])
      }
      label(scene, names[i], group.position.clone().add(new V(0, -0.94, 0)), c.white)
      const body = solid(group, new T.CapsuleGeometry(0.16, 0.53, 6, 16), c.steel, new V(0, 0, 0.13))
      body.rotation.x = Math.PI / 2
      solid(group, new T.SphereGeometry(0.245, 20, 14), c.deep, new V(0.08, 0.06, -0.2)).scale.y = 0.62
      solid(group, new T.CylinderGeometry(0.065, 0.081, 0.09, 16), c.right, new V(0.19, 0.21, -0.21))
      solid(group, new T.BoxGeometry(0.1, 0.095, 0.18), c.left, new V(-0.13, 0.09, -0.38))
      return { group, body }
    })
    const arc = track(scene, c.left)
    const euler = track(scene, c.right, true)
    const markers = [c.left, c.right].map((color) => solid(scene, new T.SphereGeometry(0.047, 14, 10), color, new V()))
    const hierarchy = new T.Group()
    const joints = ['Tracking', 'Head', 'Hand', 'Grabbed'].map((name) => {
      const joint = solid(hierarchy, new T.OctahedronGeometry(0.092), c.violet, new V())
      label(joint, name, new V(0, 0.22, 0), c.white, 0.24)
      return joint
    })
    const boneGeometry = new T.BufferGeometry().setFromPoints(joints.map(() => new V()))
    hierarchy.add(new T.Line(boneGeometry, new T.LineBasicMaterial({ color: c.violet })))
    scene.add(hierarchy)
    const controller: LabSceneController = {
      scene, eye: new V(3.4, 4, 7), target: origin, readings: [],
      updateParams(p, prev) {
        const { yaw, pitch, roll, interpolation } = p as Record<string, number>
        const from = p.from as CoordinateSystem, to = p.to as CoordinateSystem
        const options = { unrealCentimeters: !!p.unrealCentimeters }
        const end = eulerToQuaternion({ yaw, pitch, roll })
        const slerpAt = (t: number) => slerp(IDENTITY_POSE.rotation, end, t)
        const eulerAt = (t: number) => eulerToQuaternion({ yaw: yaw * t, pitch: pitch * t, roll: roll * t })
        const pose = { rotation: slerpAt(interpolation), position: { x: 0.5, y: 1, z: -0.3 } }
        const result = convertPose(pose, from, to, options)
        const world = convertPose(pose, from, 'openxr', options)
        models.forEach(({ group, body }, i) => {
          group.quaternion.copy(world.rotation)
          body.material.color.set(systems[i] === to ? c.violet : c.steel)
        })
        const point = (q: typeof pose.rotation) => new V().copy(rotateVector(tip, convertPose({ ...pose, rotation: q }, from, 'openxr', options).rotation)).multiplyScalar(1.7).add(origin)
        for (const [curve, rotation, marker] of [[arc, slerpAt, markers[0]], [euler, eulerAt, markers[1]]] as const) {
          marker.position.copy(point(rotation(interpolation)))
          if (['yaw', 'pitch', 'roll', 'from'].some((key) => p[key] !== prev[key])) {
            const positions = curve.geometry.getAttribute('position')
            const distances = curve.geometry.getAttribute('lineDistance')
            let distance = 0, previous = point(rotation(0))
            for (let i = 0; i < samples; i++) {
              const at = point(rotation(i / (samples - 1)))
              positions.setXYZ(i, at.x, at.y, at.z)
              distance += at.distanceTo(previous)
              distances?.setX(i, distance)
              previous = at
            }
            positions.needsUpdate = true
            if (distances) distances.needsUpdate = true
            curve.geometry.computeBoundingSphere()
          }
        }
        hierarchy.visible = !!p.hierarchy
        const local = (x: number, y: number, z: number, rotation = IDENTITY_POSE.rotation) => ({ position: { x, y, z }, rotation })
        const poses = calculateWorldPoses({
          tracking: local(-2.2, 1.72, 0), head: local(1, 0.1, 0, world.rotation),
          hand: local(1, -0.15, -0.2), grabbed: local(0.85, 0.1, 0),
        })
        const bones = boneGeometry.getAttribute('position')
        Object.values(poses).forEach(({ position }, i) => {
          joints[i].position.copy(position)
          bones.setXYZ(i, position.x, position.y, position.z)
        })
        bones.needsUpdate = true
        boneGeometry.computeBoundingSphere()
        const lock = hasGimbalLockWarning(pitch)
        const back = convertPose(result, to, from, options)
        const error = new V().copy(back.position).distanceTo(pose.position)
        controller.matrix = poseMatrix(result)
        controller.readings = [
          read('quat', 'クォータニオン xyzw', Object.values(result.rotation).map((x) => x.toFixed(2)).join(' ')),
          read('basis', String(to), ['unity', 'unreal'].includes(to) ? '左手系' : '右手系'),
          read('position', '位置の往復誤差', error.toExponential(1), from === 'unreal' && p.unrealCentimeters ? 'cm' : 'm'),
          read('lock', 'ジンバルロック', lock ? '注意' : '正常', '', lock),
        ]
      },
    }
    controller.updateParams!(initial, {})
    return controller
  },
}
