import { expect, it } from 'vitest'
import { AVATAR_GIMMICK_PRESETS, evaluateAvatarGimmick, generateAvatarGimmickBundle } from '../vrchatAvatarGimmick'

const [wardrobe, glow, quest] = AVATAR_GIMMICK_PRESETS
const toggle = quest.items[0]
it('counts synced Bool, Int and Float only', () => {
  const items = [...wardrobe.items, ...glow.items]
  expect(evaluateAvatarGimmick({ ...quest, items }).syncedBits).toBe(17)
  expect(evaluateAvatarGimmick({ ...quest, items: items.map(i => ({ ...i, synced: false })) }).syncedBits).toBe(0)
})
it('allows exactly 256 bits and flags the next synced bit', () => {
  const items = Array.from({ length: 32 }, (_, i) => ({ ...glow.items[0], paramName: 'Light' + i }))
  const spec = { ...quest, items }
  expect(evaluateAvatarGimmick(spec)).toMatchObject({ syncedBits: 256, remainingBits: 0, status: 'warn', errors: [] })
  expect(() => generateAvatarGimmickBundle(spec)).not.toThrow()
  const over = { ...spec, items: [...items, toggle] }
  expect(evaluateAvatarGimmick(over)).toMatchObject({ syncedBits: 257, status: 'over' })
  expect(() => generateAvatarGimmickBundle(over)).toThrow(/256/)
})
it('reports duplicate and invalid names even for local parameters', () => {
  const items = ['Hat', 'Hat', '', 'two words', 'line\nbreak'].map(paramName => ({ ...toggle, synced: false, paramName }))
  const spec = { ...quest, items }
  const { errors } = evaluateAvatarGimmick(spec)
  expect(errors).toHaveLength(4)
  expect(errors[0]).toContain('重複')
  expect(() => generateAvatarGimmickBundle(spec)).toThrow()
})
it('exports all presets with SDK3 assets, FX layers and Japanese setup instructions', () => {
  expect(AVATAR_GIMMICK_PRESETS).toHaveLength(3)
  for (const spec of AVATAR_GIMMICK_PRESETS) {
    const report = evaluateAvatarGimmick(spec)
    expect(report.status).toBe('ok')
    expect(report.notes.join(' ')).toMatch(/Quest.*PC/)
    const [json, cs, guide] = generateAvatarGimmickBundle(spec)
    const data = JSON.parse(json.content)
    expect(data.menu).toEqual(spec.items)
    expect(data.physBones).toEqual(spec.physBones)
    expect(data.parameters[0]).toMatchObject({ name: spec.items[0].paramName, networkSynced: true })
    for (const token of ['VRCExpressionParameters', 'VRCExpressionsMenu', 'AnimatorController.CreateAnimatorControllerAtPath', 'fx.AddLayer'])
      expect(cs.content).toContain(token)
    for (const b of spec.physBones) expect(cs.content).toContain('AddBone(root, "' + b.rootTransformName + '"')
    expect(cs.content).toContain('bone.immobile = immobility;')
    expect(cs.content).not.toContain('bone.immobility')
    expect(guide.filename).toBe('README_VRChat_Avatar.md')
    expect(guide.content).toContain(spec.useModularAvatar ? 'MA Merge Animator' : 'Avatar Descriptor')
    expect(guide.content).toContain('Performance Rank')
  }
})
it('keeps long, numeric and Japanese names safe for Rust filenames and C#', () => {
  for (const avatarName of ['髪と耳', '999' + 'abcdefgh'.repeat(30), 'class', 'CON', '../../空 白']) {
    const files = generateAvatarGimmickBundle({ ...quest, avatarName })
    for (const file of files) expect(file.filename).toMatch(/^[A-Za-z0-9_.]{1,64}$/)
    const stem = files[0].filename.replace('_parameters.json', '')
    expect(stem).toMatch(/^[A-Za-z_][A-Za-z0-9_]{0,46}$/)
    expect(files[1].content).toContain('public static class ' + stem + '_SetupEditor')
  }
})
it('escapes C# string literals and preserves original JSON values', () => {
  const label = '帽子"\\\r\n\t\u2028\u0085'
  const items = [{ ...toggle, menuLabel: label, targetPath: label, synced: false }]
  const [json, cs] = generateAvatarGimmickBundle({ ...quest, items })
  expect(JSON.parse(json.content).menu).toEqual(items)
  expect(cs.content).toContain(String.raw`"帽子\"\\\r\n\t\u2028\u0085"`)
  expect(cs.content).toContain('networkSynced = false')
  expect(cs.content).not.toContain(label)
})
