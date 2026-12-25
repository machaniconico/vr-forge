import type { OscArg } from '../lib/tauriBridge'
import type { AvatarGimmickItem, AvatarGimmickSpec } from './vrchatAvatarGimmick'

export interface OscGimmickControl extends Pick<AvatarGimmickItem,
  'id' | 'menuLabel' | 'paramName' | 'kind' | 'paramType' | 'defaultValue' | 'synced'> {
  address: string
  optionCount: number
  value: number
}
export interface OscGimmickPad { avatarName: string; controls: OscGimmickControl[] }
export interface OscGimmickPayload { address: string; args: OscArg[]; previewJson: string }

function normalize(type: OscGimmickControl['paramType'], count: number, raw: number | boolean) {
  const n = Number(raw)
  if (!Number.isFinite(n)) return 0
  if (type === 'Bool') return n === 0 ? 0 : 1
  if (type === 'Int') return Math.max(0, Math.min(count - 1, Math.round(n)))
  return Math.max(0, Math.min(1, n))
}

export function buildOscGimmickPad(spec: AvatarGimmickSpec): OscGimmickPad {
  const controls: OscGimmickControl[] = []
  for (const item of spec.items) {
    const paramName = item.paramName.trim()
    // Keep UTF-8 names literal so they match the avatar, excluding OSC patterns and path separators.
    if (!paramName || /[\s\p{Cc}\p{Cs}#*?\[\]{},/]/u.test(paramName)) continue
    const { id, menuLabel, kind, paramType, synced } = item
    const optionCount = Number.isInteger(item.optionCount)
      ? Math.max(2, Math.min(256, item.optionCount!)) : paramType === 'Int' ? 256 : 2
    const defaultValue = normalize(paramType, optionCount, item.defaultValue)
    controls.push({ id, menuLabel, paramName, address: '/avatar/parameters/' + paramName,
      kind, paramType, optionCount, defaultValue, value: defaultValue, synced })
  }
  return { avatarName: spec.avatarName, controls }
}

export function buildOscControlPayload(control: OscGimmickControl, rawValue: number | boolean) {
  const { address, paramType, optionCount } = control
  const nextValue = normalize(paramType, optionCount, rawValue)
  const arg: OscArg = paramType === 'Bool' ? { type: 'bool', value: nextValue !== 0 }
    : { type: paramType === 'Int' ? 'int' : 'float', value: nextValue }
  // JSON numbers alone cannot distinguish Float endpoints from Int values.
  const previewJson = JSON.stringify([arg.type === 'float' && Number.isInteger(nextValue) ? arg : arg.value])
  const payload: OscGimmickPayload = { address, args: [arg], previewJson }
  return { nextValue, payload }
}

export function buildResetAllPayloads(pad: OscGimmickPad) {
  const payloads: OscGimmickPayload[] = []
  const controls = pad.controls.map(control => {
    const { nextValue, payload } = buildOscControlPayload(control, control.defaultValue)
    payloads.push(payload)
    return { ...control, value: nextValue }
  })
  return { pad: { ...pad, controls }, payloads }
}
