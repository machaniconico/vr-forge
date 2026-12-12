import { describe, expect, it } from 'vitest'
import { axisAngleToEuler, axisAngleToQuaternion, calculateIpd, calculateWorldPoses, convertPose, convertQuaternion,
  convertVector, eulerToAxisAngle, eulerToQuaternion, hasGimbalLockWarning, IDENTITY_POSE, quaternionToAxisAngle,
  quaternionToEuler, rotateVector, slerp, type CoordinateSystem, type Quaternion, type Vector3 } from '../spatialMath'

const systems = ['openxr', 'unity', 'unreal', 'blender'] as const
const pairs = systems.flatMap((from) => systems.map((to) => [from, to] as const))
const vector = { x: 1.25, y: -3, z: 2 }
const rotation = eulerToQuaternion({ yaw: 31, pitch: 17, roll: -41 })
function expectVector(actual: Vector3, expected: Vector3) {
  for (const axis of ['x', 'y', 'z'] as const) expect(actual[axis]).toBeCloseTo(expected[axis], 10)
}
function expectRotation(actual: Quaternion, expected: Quaternion) {
  expect(Math.abs(actual.x * expected.x + actual.y * expected.y + actual.z * expected.z + actual.w * expected.w)).toBeCloseTo(1, 10)
}
describe('coordinate conversion', () => {
  it.each(pairs)('round-trips %s to %s, preserving vector rotation across handedness', (from, to) => {
    const options = { unrealCentimeters: true }
    const changed = convertPose({ position: vector, rotation }, from, to, options)
    const original = convertPose(changed, to, from, options)
    expectVector(original.position, vector)
    expectRotation(original.rotation, rotation)
    expectVector(rotateVector(changed.position, changed.rotation), convertVector(rotateVector(vector, rotation), from, to, options))
  })
  it('maps physical forward and up into the expected local axes', () => {
    const forward: Record<CoordinateSystem, Vector3> = {
      openxr: { x: 0, y: 0, z: -1 }, unity: { x: 0, y: 0, z: 1 },
      unreal: { x: 100, y: 0, z: 0 }, blender: { x: 0, y: 1, z: 0 },
    }
    for (const to of systems) expect(convertVector(forward.openxr, 'openxr', to, { unrealCentimeters: true })).toEqual(forward[to])
    expect(convertVector({ x: 0, y: 1, z: 0 }, 'openxr', 'unreal')).toEqual({ x: 0, y: 0, z: 1 })
    expect(convertQuaternion(IDENTITY_POSE.rotation, 'openxr', 'unity')).toEqual(IDENTITY_POSE.rotation)
  })
})
describe('rotations and perception', () => {
  it.each([-90, -86, -20, 0, 85, 86, 90])('round-trips Y-X-Z at pitch %i degrees', (pitch) => {
    const input = { yaw: 30, pitch, roll: 15 }
    const q = eulerToQuaternion(input)
    expectRotation(eulerToQuaternion(quaternionToEuler(q)), q)
    expectRotation(axisAngleToQuaternion(quaternionToAxisAngle(q)), q)
    expectRotation(eulerToQuaternion(axisAngleToEuler(eulerToAxisAngle(input))), q)
    expect(quaternionToEuler(q).gimbalLock).toBe(Math.abs(pitch) > 85)
  })
  it('uses the shortest arc including opposite quaternion signs', () => {
    expect(hasGimbalLockWarning(-85)).toBe(false)
    const end = eulerToQuaternion({ yaw: 90, pitch: 0, roll: 0 })
    const negated = { x: -end.x, y: -end.y, z: -end.z, w: -end.w }
    expectRotation(slerp(IDENTITY_POSE.rotation, negated, 0.5), eulerToQuaternion({ yaw: 45, pitch: 0, roll: 0 }))
    expectRotation(slerp(end, negated, 0.5), end)
  })
  it('composes Tracking, Head, Hand and Grabbed positions in order', () => {
    const world = calculateWorldPoses({
      tracking: { ...IDENTITY_POSE, position: { x: 10, y: 0, z: 0 } },
      head: { position: { x: 0, y: 2, z: 0 }, rotation: eulerToQuaternion({ yaw: 90, pitch: 0, roll: 0 }) },
      hand: { ...IDENTITY_POSE, position: { x: 1, y: 0, z: 0 } },
      grabbed: { ...IDENTITY_POSE, position: { x: 1, y: 0, z: 0 } },
    })
    expectVector(world.hand.position, { x: 10, y: 2, z: -1 })
    expectVector(world.grabbed.position, { x: 10, y: 2, z: -2 })
  })
  it('computes perceptual scale and convergence using rendered eye spacing', () => {
    expect(calculateIpd(64, 80, 1).scale).toBeCloseTo(0.8)
    expect(calculateIpd(64, 64, 1).convergenceDegrees).toBeCloseTo(3.6657)
    expect(calculateIpd(64, 64, 0.5).convergenceDegrees).toBeGreaterThan(7)
  })
})
