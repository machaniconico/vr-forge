import type { OscArg, OscBundleMessage, OscReplayPacket } from '../lib/tauriBridge'

export function argsOf(text: string): OscArg[] {
  const args = JSON.parse(text)
  if (!Array.isArray(args)) throw Error('引数は JSON 配列で指定してください')
  return args.map((v): OscArg => {
    if (v?.type === 'float' && Number.isFinite(v.value)) return { type: 'float', value: v.value }
    if (typeof v === 'string') return { type: 'string', value: v }
    if (typeof v === 'boolean') return { type: 'bool', value: v }
    if (typeof v === 'number' && Number.isFinite(v))
      return { type: Number.isInteger(v) ? 'int' : 'float', value: v }
    throw Error('引数が無効です')
  })
}

type Vector = [number, number, number]
interface Pose { pos: Vector; rotDeg: Vector }
interface Hand extends Pose {
  trigger: number
  grip: number
  thumbX: number
  thumbY: number
  primaryButton: boolean
}
export interface VirtualInputState {
  head: Pose
  leftHand: Hand
  rightHand: Hand
  waist: Pose
  blendShapes: Record<string, number>
}

export function neutralInput(): VirtualInputState {
  const hand = (x: number): Hand => ({
    pos: [x, 1.2, 0.3], rotDeg: [0, 0, 0], trigger: 0, grip: 0, thumbX: 0, thumbY: 0, primaryButton: false,
  })
  return {
    head: { pos: [0, 1.65, 0], rotDeg: [0, 0, 0] },
    leftHand: hand(-0.3), rightHand: hand(0.3),
    waist: { pos: [0, 1, 0], rotDeg: [0, 0, 0] },
    blendShapes: { Joy: 0, Blink: 0, A: 0, Angry: 0 },
  }
}

// Unity rotation order Z, X, Y.
export function eulerDegToQuat(degrees: Vector): [number, number, number, number] {
  const half = degrees.map(d => d * Math.PI / 360)
  const [x, y, z] = half.map(Math.sin)
  const [a, b, c] = half.map(Math.cos)
  return [b*x*c + y*a*z, y*a*c - b*x*z, b*a*z - y*x*c, b*a*c + y*x*z]
}

function message(address: string, ...values: (number | string | boolean)[]): OscBundleMessage {
  return { address, args: values.map((value): OscArg => typeof value === 'number' ? { type: 'float', value }
    : typeof value === 'boolean' ? { type: 'bool', value } : { type: 'string', value }) }
}

export function buildVmcBundle(state: VirtualInputState) {
  const device = (kind: 'Hmd' | 'Con' | 'Tra', name: string, pose: Pose) =>
    message(`/VMC/Ext/${kind}/Pos`, name, ...pose.pos, ...eulerDegToQuat(pose.rotDeg))
  return [
    message('/VMC/Ext/Root/Pos', 'root', 0, 0, 0, 0, 0, 0, 1),
    device('Hmd', 'HMD', state.head),
    device('Con', 'LeftController', state.leftHand),
    device('Con', 'RightController', state.rightHand),
    device('Tra', 'Waist', state.waist),
    ...Object.entries(state.blendShapes).map(([name, value]) => message('/VMC/Ext/Blend/Val', name, value)),
    message('/VMC/Ext/Blend/Apply'),
  ]
}

export function buildVrchatInputMessages({ leftHand: l, rightHand: r, blendShapes }: VirtualInputState) {
  const input = (name: string, value: number) => message('/input/' + name, value)
  const parameter = (name: string, value: number | boolean) => message('/avatar/parameters/VRForge' + name, value)
  return [
    input('Vertical', l.thumbY), input('Horizontal', l.thumbX), input('LookHorizontal', r.thumbX),
    input('UseAxisRight', r.trigger), input('GrabAxisRight', r.grip),
    parameter('Trigger', r.trigger), parameter('Grip', r.grip),
    parameter('LeftPrimary', l.primaryButton), parameter('RightPrimary', r.primaryButton),
    ...Object.entries(blendShapes).map(([name, value]) => parameter(name, value)),
  ]
}

export const scenarios = {
  nod: '頷き', wave: '右手振り', orbit360: '360° 旋回', 'trigger-burst': 'トリガー・グリップ連打', 'expression-cycle': '表情サイクル',
}
export type ScenarioId = keyof typeof scenarios
export function evaluateScenario(id: ScenarioId, tSec: number) {
  const state = neutralInput()
  const t = Math.max(0, tSec)
  const angle = t * 2 * Math.PI
  const hand = state.rightHand
  switch (id) {
    case 'nod':
      state.head.rotDeg[0] = 15 * (1 - Math.cos(angle))
      break
    case 'wave':
      hand.pos = [0.4 + 0.15 * Math.sin(angle), 1.7, 0.25]
      hand.rotDeg[2] = -35 * Math.sin(angle)
      break
    case 'orbit360':
      state.head.rotDeg[1] = state.waist.rotDeg[1] = (t % 4) * 90
      hand.thumbX = 0.5
      break
    case 'trigger-burst':
      hand.trigger = (1 - Math.cos(3 * angle)) / 2
      hand.grip = (1 - Math.cos(2 * angle)) / 2
      break
    case 'expression-cycle':
      Object.keys(state.blendShapes).forEach((name, i, names) => {
        const distance = Math.abs(t % names.length - i)
        state.blendShapes[name] = Math.max(0, 1 - Math.min(distance, names.length - distance))
      })
  }
  return state
}

export const exportOscRecordingToJson = (packets: readonly OscReplayPacket[]) => JSON.stringify(packets)

function csvCell(value: string) {
  const safe = /^[\t\r\n]|^\s*[=+@＝＋－＠-]/.test(value) ? "'" + value : value
  return '"' + safe.replaceAll('"', '""') + '"'
}

export function exportOscRecordingToCsv(packets: readonly OscReplayPacket[]) {
  const rows = ['offsetUs,timestamp_ms,source,address,args']
  for (const { offsetUs, messages } of packets) {
    if (!messages.length) rows.push(offsetUs + ',,,,')
    for (const m of messages) {
      rows.push([offsetUs, m.timestamp_ms, csvCell(m.source), csvCell(m.address), csvCell(JSON.stringify(m.args))].join(','))
    }
  }
  return rows.join('\r\n')
}

function validArg(arg: OscArg) {
  switch (arg?.type) {
    case 'bool': return typeof arg.value === 'boolean'
    case 'string': return typeof arg.value === 'string' && !arg.value.includes('\0')
    case 'float': return Number.isFinite(arg.value) && Number.isFinite(Math.fround(arg.value))
    case 'int': return Number.isInteger(arg.value) && arg.value >= -2147483648 && arg.value <= 2147483647
    default: return false
  }
}

export function parseOscRecordingJson(text: string): OscReplayPacket[] {
  const packets: unknown = JSON.parse(text)
  const time = (v: number) => Number.isSafeInteger(v) && v >= 0
  if (!Array.isArray(packets) || !packets.every((p: OscReplayPacket) =>
    time(p?.offsetUs) && Array.isArray(p.messages) && p.messages.every(m =>
      time(m?.timestamp_ms) && typeof m.source === 'string' && typeof m.address === 'string' &&
      m.address.startsWith('/') && !m.address.includes('\0') && Array.isArray(m.args) && m.args.every(validArg)
    ))) throw Error('OSC 録画の形式が無効です')
  return packets
}
