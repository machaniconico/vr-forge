import { expect, it } from 'vitest'
import { argsOf } from '../virtualInput'
import { AVATAR_GIMMICK_PRESETS } from '../vrchatAvatarGimmick'
import { buildOscControlPayload, buildOscGimmickPad, buildResetAllPayloads } from '../vrchatOscPad'

const [wardrobe, glow] = AVATAR_GIMMICK_PRESETS
const [outfit, toggle] = buildOscGimmickPad(wardrobe).controls
const [radial] = buildOscGimmickPad(glow).controls

it.each(AVATAR_GIMMICK_PRESETS)('maps $avatarName in menu order', spec => {
  const pad = buildOscGimmickPad(spec)
  expect(pad.avatarName).toBe(spec.avatarName)
  expect(pad.controls).toHaveLength(spec.items.length)
  spec.items.forEach(({ id, paramName, kind, menuLabel, paramType, defaultValue, synced }, index) => {
    expect(pad.controls[index]).toMatchObject({ id, paramName, menuLabel, kind, paramType, defaultValue,
      value: defaultValue, address: '/avatar/parameters/' + paramName, synced })
  })
})

it.each([
  [toggle, true, 'bool', true], [toggle, 0, 'bool', false], [toggle, 1, 'bool', true],
  [outfit, 1.5, 'int', 2], [outfit, 1.4, 'int', 1], [outfit, -4, 'int', 0],
  [outfit, 99, 'int', 2], [outfit, NaN, 'int', 0], [outfit, Infinity, 'int', 0],
  [radial, 0.75, 'float', 0.75], [radial, -2, 'float', 0], [radial, 2, 'float', 1],
  [radial, NaN, 'float', 0], [radial, Infinity, 'float', 0],
] as const)('round-trips %o with input %s', (control, raw, type, value) => {
  const { nextValue, payload } = buildOscControlPayload(control, raw)
  expect(nextValue).toBe(Number(value))
  expect(payload.address).toBe(control.address)
  expect(payload.args).toEqual([{ type, value }])
  expect(argsOf(payload.previewJson)).toEqual(payload.args)
  if (type !== 'float' || !Number.isInteger(value)) expect(payload.previewJson).toBe(JSON.stringify([value]))
})

it('normalizes defaults and resets all controls without mutating the active pad', () => {
  const original = buildOscGimmickPad({ ...wardrobe, items: [
    { ...wardrobe.items[0], optionCount: undefined, defaultValue: 300 },
    { ...wardrobe.items[1], defaultValue: 3 }, { ...glow.items[0], defaultValue: NaN },
  ] })
  expect(original.controls.map(c => c.defaultValue)).toEqual([255, 1, 0])
  const changed = { ...original, controls: original.controls.map(c => ({ ...c, value: c.value ? 0 : 1 })) }
  const { pad, payloads } = buildResetAllPayloads(changed)
  expect(changed.controls.map(c => c.value)).toEqual([0, 0, 1])
  expect(pad).toEqual(original)
  expect(payloads).toEqual(original.controls.map(c => buildOscControlPayload(c, c.defaultValue).payload))
})

it('keeps trimmed UTF-8 names and excludes empty, reserved and malformed names', () => {
  const names = [' 帽子_1 ', '', '  ', ...Array.from(' #*?[]{},/\0\ud800', c => 'a' + c + 'b')]
  const items = names.map(paramName => ({ ...wardrobe.items[0], paramName }))
  expect(buildOscGimmickPad({ ...wardrobe, items }).controls.map(c => c.address)).toEqual(['/avatar/parameters/帽子_1'])
  expect(buildOscGimmickPad({ ...wardrobe, items: [] }).controls).toEqual([])
})
