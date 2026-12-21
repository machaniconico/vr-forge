import { expect, it } from 'vitest'
import {
  buildVmcBundle, buildVrchatInputMessages, eulerDegToQuat, evaluateScenario, neutralInput,
  exportOscRecordingToCsv, exportOscRecordingToJson, parseOscRecordingJson,
} from '../virtualInput'
import type { OscReplayPacket } from '../../lib/tauriBridge'

it('produces unit rotations in xyzw order', () => {
  expect(eulerDegToQuat([0, 0, 0])).toEqual([0, 0, 0, 1])
  expect(eulerDegToQuat([0, 90, 0])[1]).toBeCloseTo(Math.SQRT1_2)
  expect(Math.hypot(...eulerDegToQuat([-135, 220, 37]))).toBeCloseTo(1, 12)
})

it('orders root, device poses, blend values and apply in a VMC frame', () => {
  const state = neutralInput()
  state.head.rotDeg = [30, 0, 0]
  state.leftHand.rotDeg = [0, 45, 0]
  state.rightHand.rotDeg = [0, 0, 60]
  state.waist.rotDeg = [25, -40, 10]
  state.blendShapes.Joy = 0.65
  const messages = buildVmcBundle(state)
  expect(messages.map(m => m.address)).toEqual([
    '/VMC/Ext/Root/Pos', '/VMC/Ext/Hmd/Pos', '/VMC/Ext/Con/Pos', '/VMC/Ext/Con/Pos', '/VMC/Ext/Tra/Pos',
    ...Object.keys(state.blendShapes).map(() => '/VMC/Ext/Blend/Val'), '/VMC/Ext/Blend/Apply',
  ])
  expect(messages.slice(0, 5).map(m => m.args.map(a => a.type))).toEqual(
    Array.from({ length: 5 }, () => ['string', ...Array(7).fill('float')]),
  )
  expect(messages.slice(0, 5).map(m => m.args.map(a => a.value))).toEqual([
    ['root', 0, 0, 0, 0, 0, 0, 1],
    ['HMD', ...state.head.pos, ...eulerDegToQuat(state.head.rotDeg)],
    ['LeftController', ...state.leftHand.pos, ...eulerDegToQuat(state.leftHand.rotDeg)],
    ['RightController', ...state.rightHand.pos, ...eulerDegToQuat(state.rightHand.rotDeg)],
    ['Waist', ...state.waist.pos, ...eulerDegToQuat(state.waist.rotDeg)],
  ])
  expect(messages.slice(5, -1).map(m => m.args.map(a => a.value))).toEqual(Object.entries(state.blendShapes))
  expect(messages.at(-1)).toEqual({ address: '/VMC/Ext/Blend/Apply', args: [] })
})

it('maps both controllers and expressions to VRChat OSC', () => {
  const state = neutralInput()
  state.leftHand.thumbY = -0.7
  state.leftHand.thumbX = 0.4
  state.leftHand.trigger = 0.9
  state.leftHand.grip = 0.8
  state.rightHand.thumbX = -0.3
  state.rightHand.thumbY = 0.2
  state.rightHand.trigger = 1
  state.rightHand.grip = 0.6
  state.rightHand.primaryButton = true
  state.blendShapes.Joy = 0.8
  const messages = buildVrchatInputMessages(state)
  const axes = messages.filter(m => m.address.startsWith('/input/'))
  expect(axes.map(m => [m.address, m.args])).toEqual([
    ['/input/Vertical', [{ type: 'float', value: -0.7 }]],
    ['/input/Horizontal', [{ type: 'float', value: 0.4 }]],
    ['/input/LookHorizontal', [{ type: 'float', value: -0.3 }]],
    ['/input/UseAxisRight', [{ type: 'float', value: 1 }]],
    ['/input/GrabAxisRight', [{ type: 'float', value: 0.6 }]],
  ])
  const parameters = Object.fromEntries(messages.filter(m => !m.address.startsWith('/input/'))
    .map(m => [m.address, m.args[0].value]))
  expect(parameters).toEqual({
    '/avatar/parameters/VRForgeTrigger': 1, '/avatar/parameters/VRForgeGrip': 0.6,
    '/avatar/parameters/VRForgeLeftPrimary': false, '/avatar/parameters/VRForgeRightPrimary': true,
    '/avatar/parameters/VRForgeJoy': 0.8, '/avatar/parameters/VRForgeBlink': 0,
    '/avatar/parameters/VRForgeA': 0, '/avatar/parameters/VRForgeAngry': 0,
  })
})

it('interpolates the five periodic presets independently', () => {
  expect(evaluateScenario('nod', 0.25).head.rotDeg[0]).toBeCloseTo(15)
  expect(evaluateScenario('wave', 0.25).rightHand.pos[0]).toBeCloseTo(0.55)
  expect(evaluateScenario('orbit360', 2).waist.rotDeg[1]).toBe(180)
  expect(evaluateScenario('orbit360', 4)).toEqual(evaluateScenario('orbit360', 0))
  expect(evaluateScenario('trigger-burst', 1 / 6).rightHand.trigger).toBeCloseTo(1)
  expect(evaluateScenario('trigger-burst', 0.25).rightHand.grip).toBeCloseTo(1)
  expect(evaluateScenario('expression-cycle', 3.5).blendShapes).toMatchObject({ Angry: 0.5, Joy: 0.5 })
})

const packets: OscReplayPacket[] = [{ offsetUs: 1234, messages: [{
  source: '=1,"test"\nnext', address: '/test', timestamp_ms: 1,
  args: [{ type: 'string', value: 'a,"b"' }, { type: 'bool', value: false }],
}] }, { offsetUs: 2345, messages: [] }]

it('escapes CSV cells, preserves empty packets and guards formulas', () => {
  const csv = exportOscRecordingToCsv(packets)
  expect(csv).toContain(`"'=1,""test""\nnext"`)
  expect(csv).toContain('""type"":""string""')
  expect(csv.endsWith('\r\n2345,,,,')).toBe(true)
})

it.each(['＝', '＋', '－', '＠'])('guards CSV cells starting with %s after whitespace', prefix => {
  const source = ` ${prefix}1`
  const csv = exportOscRecordingToCsv([{ offsetUs: 0, messages: [{ ...packets[0].messages[0], source }] }])
  expect(csv).toContain(`,"'${source}","`)
})

it('round trips typed packets and rejects malformed recordings', () => {
  const text = exportOscRecordingToJson(packets)
  expect(parseOscRecordingJson(text)).toEqual(packets)
  for (const bad of ['null', '[{}]', text.replace('bool', 'int'), text.replace('/test', 'bad')]) {
    expect(() => parseOscRecordingJson(bad)).toThrow()
  }
})
