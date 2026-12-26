import { expect, it } from 'vitest'
import {
  applyOscSnapshot, buildOscPadFromVrchatAvatar, captureOscSnapshot, parseOscSnapshotsJson,
  parseVrchatOscAvatarJson, SAMPLE_VRCHAT_OSC_AVATAR_JSON, serializeOscSnapshots,
} from '../vrchatOscAvatarJson'

const avatar = {
  id: 'avtr_test', name: '着せ替え',
  parameters: [
    { name: 'Jacket', input: { address: '/custom/上着', type: 'Bool' }, output: null },
    { name: 'Outfit', input: { address: '/select', type: 'Int' }, output: null },
    { name: 'Glow', input: { address: '/glow', type: 'Float' }, output: null },
  ],
}
const { pad } = buildOscPadFromVrchatAvatar(avatar)

it('loads BOM-prefixed Unity JSON and desktop configurations identically', () => {
  const result = parseVrchatOscAvatarJson('\uFEFF' + JSON.stringify(avatar))
  expect(result).toEqual({ avatar, pad, skippedCount: 0, warnings: [] })
  expect(pad.avatarName).toBe(avatar.name)
  expect(pad.controls).toMatchObject([
    { paramName: 'Jacket', address: '/custom/上着', kind: 'toggle', paramType: 'Bool' },
    { address: '/select', kind: 'outfit-swap', paramType: 'Int', optionCount: 256 },
    { address: '/glow', kind: 'radial', paramType: 'Float' },
  ])
  expect(parseVrchatOscAvatarJson(SAMPLE_VRCHAT_OSC_AVATAR_JSON).pad.controls).toHaveLength(8)
})

it('skips invalid entries and keeps the first usable name and address', () => {
  const output = { address: '/output', type: 'Float' }
  const result = parseVrchatOscAvatarJson(JSON.stringify({ ...avatar, parameters: [
    null, {}, { name: 'Glow', output }, { name: 'Bad', input: { type: 'Int', address: 2 } },
    { name: 'Relative', input: { type: 'Int', address: 'relative' } },
    { name: 'Unsupported', input: { type: 'String', address: '/string' } },
    ...avatar.parameters, { name: 'Glow', input: output }, { ...avatar.parameters[0], name: 'Alias' },
  ] }))
  expect(result.avatar.parameters[2]).toEqual({ name: 'Glow', input: null, output })
  expect(result.pad).toEqual(pad)
  expect(result.skippedCount).toBe(8)
  expect(result.warnings.length).toBeGreaterThan(0)
})

it.each([
  ['{', /JSON/], ['null', /オブジェクト/], ['[]', /オブジェクト/],
  ['{}', /parameters/], ['{"parameters":false}', /parameters/], ['{"parameters":[]}', /id/],
])('rejects invalid avatar data %s', (text, message) => {
  expect(() => parseVrchatOscAvatarJson(text)).toThrow(message)
})

it('limits UTF-8 bytes including multibyte characters', () => {
  expect(() => parseVrchatOscAvatarJson('あ'.repeat(700_000))).toThrow(/2 MiB/)
})

it('captures by address, round trips and applies only matching normalized payloads', () => {
  const snapshot = captureOscSnapshot('撮影用', pad)
  expect(snapshot.values).toEqual({ '/custom/上着': 0, '/select': 0, '/glow': 0 })
  expect(parseOscSnapshotsJson(serializeOscSnapshots([snapshot]))).toEqual([snapshot])
  snapshot.values = { '/custom/上着': -2, '/select': 300, '/glow': 1.2, '/unknown': 0 }
  const result = applyOscSnapshot(pad, snapshot)
  expect(result.appliedCount).toBe(3)
  expect(result.missingAddresses).toEqual(['/unknown'])
  expect(result.pad.controls.map(c => c.value)).toEqual([1, 255, 1])
  expect(result.payloads.map(p => p.args[0])).toEqual([
    { type: 'bool', value: true }, { type: 'int', value: 255 }, { type: 'float', value: 1 },
  ])
  expect(pad.controls.map(c => c.value)).toEqual([0, 0, 0])
  snapshot.values = { '/select': -1 }
  expect(applyOscSnapshot(result.pad, snapshot).pad.controls.map(c => c.value)).toEqual([1, 0, 1])
})

it.each(['__proto__', 'constructor', 'prototype'])('rejects %s in snapshot keys and addresses', key => {
  const snapshot = captureOscSnapshot('通常', pad)
  for (const item of [{ ...snapshot, [key]: 0 }, { ...snapshot, values: { [key]: 0 } }])
    expect(() => parseOscSnapshotsJson(JSON.stringify([item]))).toThrow()
})

it('rejects malformed, duplicate and non-finite snapshot data', () => {
  const item = captureOscSnapshot('通常', pad)
  for (const text of ['{}', '[null]', '[{}]', JSON.stringify([item, item]),
    JSON.stringify([{ ...item, values: [] }]), JSON.stringify([item]).replace('"/select":0', '"/select":1e400')])
    expect(() => parseOscSnapshotsJson(text)).toThrow()
})
