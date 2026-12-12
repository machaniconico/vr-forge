import * as T from 'three'
import {
  convertVector,
  convertPose,
  slerp,
  eulerToQuaternion,
  calculateWorldPoses,
  IDENTITY_POSE,
  hasGimbalLockWarning,
  type CoordinateSystem,
} from '@/core/spatialMath'
import { colors as c } from '../sceneColors'
import { stage, label, line, V, read, solid, type LabScene } from './types'
const systems = ['openxr', 'unity', 'unreal', 'blender'] as const
const names = ['OpenXR', 'Unity', 'Unreal', 'Blender']
export const coordinates: LabScene = {
  id: 'coordinates',
  name: 'Coord / Quaternion',
  controls: () => [
    ['from', '入力', systems],
    ['to', '出力', ['unity', 'openxr', 'unreal', 'blender']],
    ['yaw', 'Yaw', 30, -180, 180, 1, 'deg'],
    ['pitch', 'Pitch', 15, -90, 90, 1, 'deg'],
    ['roll', 'Roll', 0, -180, 180, 1, 'deg'],
    ['interpolation', 'SLERP', 1, 0, 1, 0.01, ''],
    ['hierarchy', 'Tracking → Head → Hand → Grabbed', true],
    ['unrealCentimeters', 'Unreal cm', true],
  ],
  create(p) {
    const scene = stage(-1.6),
      { yaw, pitch, roll, interpolation } = p as Record<string, number>
    const from = p.from as CoordinateSystem,
      to = p.to as CoordinateSystem
    const q = slerp(IDENTITY_POSE.rotation, eulerToQuaternion({ yaw, pitch, roll }), interpolation)
    const convert = (dest: CoordinateSystem) =>
      convertPose({ rotation: q, position: { x: 0.5, y: 1, z: -0.3 } }, from, dest, {
        unrealCentimeters: !!p.unrealCentimeters,
      })
    const result = convert(to),
      lock = hasGimbalLockWarning(pitch)
    systems.forEach((sys, i) => {
      const base = new V((i % 2 ? 1 : -1) * 1.95, 0.1, i < 2 ? -1.55 : 1.55)
      const group = new T.Group()
      group.position.copy(base)
      scene.add(group)
      const rotation = convert('openxr').rotation
      group.quaternion.copy(rotation)
      for (const axis of ['x', 'y', 'z'] as const) {
        const dir = new V().copy(convertVector({ x: 0, y: 0, z: 0, [axis]: 1 }, sys, 'openxr'))
        group.add(new T.ArrowHelper(dir, new V(), 0.96, new T.Color(c[axis]), 0.19, 0.1))
        label(group, axis.toUpperCase(), dir.multiplyScalar(1.12), c[axis])
      }
      solid(group, new T.BoxGeometry(0.32, 0.28, 0.5), sys === to ? c.violet : c.steel, new V())
      label(scene, names[i], base.clone().add(new V(0, -1.15, 0)), c.white, 0.34)
    })
    const origin = new V(0, 0.4, 0)
    const axes = [new V(0, 1, 0), new V(1, 0, 0), new V(0, 0, 1)]
    const gimbal = new T.Quaternion()
    axes.forEach((axis, i) => {
      gimbal.multiply(new T.Quaternion().setFromAxisAngle(axis, ([yaw, pitch, roll][i] * Math.PI) / 180))
      solid(scene, new T.TorusGeometry(0.78 - i * 0.1, 0.018, 8, 72), [c.y, c.x, c.z][i], origin)
        .quaternion.setFromUnitVectors(axes[2], axis)
        .premultiply(gimbal)
    })
    if (p.hierarchy) {
      const pose = (x: number, y: number, z: number, rotation = IDENTITY_POSE.rotation) => ({
        position: { x, y, z },
        rotation,
      })
      const world = calculateWorldPoses({
        tracking: pose(-2.32, 1.72, 0),
        head: pose(1, 0.1, 0, convert('openxr').rotation),
        hand: pose(1, -0.15, -0.2),
        grabbed: pose(0.85, 0.1, 0),
      })
      const path = Object.values(world).map((x) => new V().copy(x.position))
      line(scene, path, c.white)
      path.forEach((pt, i) => {
        solid(scene, new T.OctahedronGeometry(0.115), c.violet, pt)
        label(
          scene,
          ['Tracking', 'Head', 'Hand', 'Grabbed'][i],
          pt.clone().add(new V(0, 0.25, 0)),
          c.white,
          0.28,
        )
      })
    }
    return {
      scene,
      eye: new V(3, 4.6, 8),
      target: new V(0, 0.35, 0),
      readings: [
        read(
          'quat',
          'xyzw',
          Object.values({
            x: result.rotation.x,
            y: result.rotation.y,
            z: result.rotation.z,
            w: result.rotation.w,
          })
            .map((x) => x.toFixed(2))
            .join(' '),
        ),
        read('euler', 'Y / X / Z', [yaw, pitch, roll].join(' / '), 'deg'),
        read('basis', String(to), ['unity', 'unreal'].includes(to) ? 'LH' : 'RH'),
        read(
          'position',
          'xyz',
          Object.values(result.position).join(' '),
          to === 'unreal' && p.unrealCentimeters ? 'cm' : 'm',
        ),
        read('lock', 'Gimbal', lock ? 'ロック注意' : '正常', '', lock),
      ],
    }
  },
}
