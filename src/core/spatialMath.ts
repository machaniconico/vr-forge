export type CoordinateSystem = 'openxr' | 'unity' | 'unreal' | 'blender'
export interface Vector3 { x: number; y: number; z: number }
export interface Quaternion extends Vector3 { w: number }
export interface EulerAngles { yaw: number; pitch: number; roll: number }
export interface AxisAngle { axis: Vector3; angle: number }
export interface Pose { position: Vector3; rotation: Quaternion }
export interface CoordinateOptions { unrealCentimeters?: boolean }
export const IDENTITY_POSE: Pose = { position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0, w: 1 } }

type AxisMapping = readonly [keyof Vector3, 1 | -1]
type Basis = readonly [AxisMapping, AxisMapping, AxisMapping]
const axes = ['x', 'y', 'z'] as const
// Each local unit axis expressed in OpenXR. Quaternion imaginary components transform as axial vectors.
const bases: Record<CoordinateSystem, { basis: Basis; determinant: number }> = {
  openxr: { basis: [['x', 1], ['y', 1], ['z', 1]], determinant: 1 },
  unity: { basis: [['x', 1], ['y', 1], ['z', -1]], determinant: -1 },
  unreal: { basis: [['z', -1], ['x', 1], ['y', 1]], determinant: -1 },
  blender: { basis: [['x', 1], ['z', -1], ['y', 1]], determinant: 1 },
}
const rad = Math.PI / 180
export const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

function transformBasis(value: Vector3, from: CoordinateSystem, to: CoordinateSystem, scale: number): Vector3 {
  const canonical = { x: 0, y: 0, z: 0 }
  for (const [index, [axis, sign]] of bases[from].basis.entries()) canonical[axis] = value[axes[index]] * sign
  const mapped = { x: 0, y: 0, z: 0 }
  for (const [index, [axis, sign]] of bases[to].basis.entries()) {
    const component = canonical[axis] * sign * scale
    mapped[axes[index]] = component === 0 ? 0 : component
  }
  return mapped
}
export function convertVector(value: Vector3, from: CoordinateSystem, to: CoordinateSystem, options: CoordinateOptions = {}): Vector3 {
  const unit = (system: CoordinateSystem) => options.unrealCentimeters && system === 'unreal' ? 0.01 : 1
  return transformBasis(value, from, to, unit(from) / unit(to))
}
export function normalizeQuaternion(q: Quaternion): Quaternion {
  const length = Math.hypot(q.x, q.y, q.z, q.w)
  if (!Number.isFinite(length) || length === 0) throw new RangeError('有効なクォータニオンを指定してください')
  return { x: q.x / length, y: q.y / length, z: q.z / length, w: q.w / length }
}
export function convertQuaternion(q: Quaternion, from: CoordinateSystem, to: CoordinateSystem): Quaternion {
  const { w, ...vector } = normalizeQuaternion(q)
  return { ...transformBasis(vector, from, to, bases[from].determinant * bases[to].determinant), w }
}
export function convertPose(pose: Pose, from: CoordinateSystem, to: CoordinateSystem, options?: CoordinateOptions): Pose {
  return { position: convertVector(pose.position, from, to, options), rotation: convertQuaternion(pose.rotation, from, to) }
}
function multiply(a: Quaternion, b: Quaternion): Quaternion {
  return {
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
  }
}
export function axisAngleToQuaternion({ axis, angle }: AxisAngle): Quaternion {
  const length = Math.hypot(axis.x, axis.y, axis.z)
  if (!Number.isFinite(length) || !Number.isFinite(angle) || (length === 0 && angle !== 0)) throw new RangeError('回転軸または角度が無効です')
  if (angle === 0) return { ...IDENTITY_POSE.rotation }
  const factor = Math.sin(angle * rad / 2) / length
  return { x: axis.x * factor, y: axis.y * factor, z: axis.z * factor, w: Math.cos(angle * rad / 2) }
}
export function quaternionToAxisAngle(q: Quaternion): AxisAngle {
  const { x, y, z, w } = normalizeQuaternion(q)
  const length = Math.hypot(x, y, z)
  if (length < 1e-12) return { axis: { x: 1, y: 0, z: 0 }, angle: 0 }
  const sign = w < 0 ? -1 : 1
  return { axis: { x: sign * x / length, y: sign * y / length, z: sign * z / length }, angle: 2 * Math.atan2(length, Math.abs(w)) / rad }
}
/** Degrees, intrinsic Y-X-Z (yaw, pitch, roll). Quaternion components use algebraic axis rotations. */
export function eulerToQuaternion({ yaw, pitch, roll }: EulerAngles): Quaternion {
  const y = axisAngleToQuaternion({ axis: { x: 0, y: 1, z: 0 }, angle: yaw })
  const x = axisAngleToQuaternion({ axis: { x: 1, y: 0, z: 0 }, angle: pitch })
  const z = axisAngleToQuaternion({ axis: { x: 0, y: 0, z: 1 }, angle: roll })
  return normalizeQuaternion(multiply(multiply(y, x), z))
}
export const hasGimbalLockWarning = (pitch: number) => Math.abs(pitch) > 85
export function quaternionToEuler(q: Quaternion): EulerAngles & { gimbalLock: boolean } {
  const { x, y, z, w } = normalizeQuaternion(q)
  const sinPitch = clamp(2 * (w * x - y * z), -1, 1)
  const locked = 1 - Math.abs(sinPitch) < 1e-12
  const threshold = Math.sin(85 * rad)
  const pitch = locked ? Math.sign(sinPitch) * 90 : Math.asin(sinPitch) / rad
  const yaw = locked
    ? Math.atan2(2 * (w * y - x * z), 1 - 2 * (y * y + z * z)) / rad
    : Math.atan2(2 * (x * z + w * y), 1 - 2 * (x * x + y * y)) / rad
  const roll = locked ? 0 : Math.atan2(2 * (x * y + w * z), 1 - 2 * (x * x + z * z)) / rad
  return { yaw, pitch, roll, gimbalLock: Math.abs(sinPitch) - threshold > 4 * Number.EPSILON }
}
export const eulerToAxisAngle = (value: EulerAngles) => quaternionToAxisAngle(eulerToQuaternion(value))
export const axisAngleToEuler = (value: AxisAngle) => quaternionToEuler(axisAngleToQuaternion(value))

export function slerp(from: Quaternion, to: Quaternion, t: number): Quaternion {
  if (!Number.isFinite(t)) throw new RangeError('補間係数が無効です')
  const a = normalizeQuaternion(from)
  const b = normalizeQuaternion(to)
  const dot = a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w
  const angle = Math.acos(clamp(Math.abs(dot), 0, 1))
  const progress = clamp(t, 0, 1)
  const denominator = Math.sin(angle)
  const start = angle < 1e-5 ? 1 - progress : Math.sin((1 - progress) * angle) / denominator
  const end = (angle < 1e-5 ? progress : Math.sin(progress * angle) / denominator) * (dot < 0 ? -1 : 1)
  return normalizeQuaternion({ x: a.x * start + b.x * end, y: a.y * start + b.y * end, z: a.z * start + b.z * end, w: a.w * start + b.w * end })
}
export function rotateVector(vector: Vector3, rotation: Quaternion): Vector3 {
  const q = normalizeQuaternion(rotation)
  const { x, y, z } = multiply(multiply(q, { ...vector, w: 0 }), { x: -q.x, y: -q.y, z: -q.z, w: q.w })
  return { x, y, z }
}
export function composePose(parent: Pose, local: Pose): Pose {
  const offset = rotateVector(local.position, parent.rotation)
  return {
    position: { x: parent.position.x + offset.x, y: parent.position.y + offset.y, z: parent.position.z + offset.z },
    rotation: normalizeQuaternion(multiply(normalizeQuaternion(parent.rotation), normalizeQuaternion(local.rotation))),
  }
}
export function calculateWorldPoses(local: { tracking: Pose; head: Pose; hand: Pose; grabbed: Pose }) {
  const tracking = composePose(IDENTITY_POSE, local.tracking)
  const head = composePose(tracking, local.head)
  const hand = composePose(head, local.hand)
  return { tracking, head, hand, grabbed: composePose(hand, local.grabbed) }
}
export function calculateIpd(userIpdMm: number, renderedIpdMm: number, distanceM: number) {
  if ([userIpdMm, renderedIpdMm, distanceM].some((value) => !Number.isFinite(value) || value <= 0)) throw new RangeError('IPD と距離は正の有限値を指定してください')
  return { scale: userIpdMm / renderedIpdMm, convergenceDegrees: 2 * Math.atan2(renderedIpdMm / 2000, distanceM) / rad }
}

/** Row-major homogeneous pose matrix, mapping a local column vector to its parent space. */
export function poseMatrix(pose: Pose) {
  const rotation = normalizeQuaternion(pose.rotation)
  const x = rotateVector({ x: 1, y: 0, z: 0 }, rotation)
  const y = rotateVector({ x: 0, y: 1, z: 0 }, rotation)
  const z = rotateVector({ x: 0, y: 0, z: 1 }, rotation)
  return [
    [x.x, y.x, z.x, pose.position.x],
    [x.y, y.y, z.y, pose.position.y],
    [x.z, y.z, z.z, pose.position.z],
    [0, 0, 0, 1],
  ]
}
