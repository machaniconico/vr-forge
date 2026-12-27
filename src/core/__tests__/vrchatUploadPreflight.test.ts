import { expect, it } from 'vitest'
import {
  VRCHAT_PREFLIGHT_PRESETS, buildVrchatPreflightJson, buildVrchatPreflightMarkdown,
  evaluateVrchatUploadPreflight, type VrchatPreflightProfile, type VrchatUploadPreflightInput,
} from '../vrchatUploadPreflight'

function presetInput(profile: VrchatPreflightProfile) {
  const preset = VRCHAT_PREFLIGHT_PRESETS.find((item) => item.profile === profile)!
  return {
    targetName: preset.targetName,
    profile: preset.profile,
    metrics: { ...preset.metrics },
    flags: { ...preset.flags },
  } satisfies VrchatUploadPreflightInput
}

function check(report: ReturnType<typeof evaluateVrchatUploadPreflight>, id: string) {
  return report.checks.find((item) => item.id === id)
}

it.each(VRCHAT_PREFLIGHT_PRESETS.map((preset) => preset.profile))(
  'marks the %s preset as ready with a complete report', (profile) => {
    const input = presetInput(profile)
    const report = evaluateVrchatUploadPreflight(input)
    expect(report.status).toBe('ready')
    expect(report.readyScore).toBe(100)
    expect(report.errors).toEqual([])
    expect(report.summary).toMatchObject({ warn: 0, fail: 0 })
    expect(report.summary.pass).toBe(report.checks.length)
    expect(report.checks.length).toBeGreaterThan(0)
    for (const item of report.checks) {
      expect(['pass', 'warn', 'fail']).toContain(item.status)
      expect(item.id).toBeTruthy()
      expect(item.category).toBeTruthy()
      expect(item.title).toBeTruthy()
      expect(item.detail).toBeTruthy()
      expect(item.actionHint).toBeTruthy()
      expect(item.detail).not.toMatch(/NaN|Infinity/)
    }
    expect(buildVrchatPreflightMarkdown(report)).not.toMatch(/NaN|Infinity/)
  },
)

it('enforces the strict Fallback avatar triangle, size, material and texture limits', () => {
  const pass = (patch: Partial<VrchatUploadPreflightInput['metrics']>) => {
    const input = presetInput('fallback-avatar')
    Object.assign(input.metrics, patch)
    return evaluateVrchatUploadPreflight(input)
  }
  expect(pass({ triangles: 10000 }).status).toBe('ready')
  expect(pass({ triangles: 10001 }).status).toBe('blocked')
  expect(check(pass({ triangles: 10001 }), 'triangles')?.status).toBe('fail')

  expect(pass({ downloadSizeMb: 10 }).status).toBe('ready')
  expect(pass({ downloadSizeMb: 10.1 }).status).toBe('blocked')
  expect(check(pass({ downloadSizeMb: 10.1 }), 'download-size')?.status).toBe('fail')

  expect(pass({ uncompressedSizeMb: 40 }).status).toBe('ready')
  expect(pass({ uncompressedSizeMb: 40.1 }).status).toBe('blocked')

  expect(pass({ materials: 1 }).status).toBe('ready')
  expect(pass({ materials: 2 }).status).toBe('blocked')
  expect(check(pass({ materials: 2 }), 'materials')?.status).toBe('fail')

  expect(pass({ textureMemoryMb: 18 }).status).toBe('ready')
  expect(pass({ textureMemoryMb: 18.1 }).status).toBe('blocked')
  expect(check(pass({ textureMemoryMb: 18.1 }), 'texture-memory')?.status).toBe('fail')
})

it('starts the Fallback avatar preset with one material slot', () => {
  expect(presetInput('fallback-avatar').metrics.materials).toBe(1)
})

const questAvatarComponentLimits = [
  ['physBoneComponents', 'physbone-components', 8],
  ['physBoneColliders', 'physbone-colliders', 16],
  ['rankedContacts', 'ranked-contacts', 16],
] as const

it.each(questAvatarComponentLimits)('applies the Fallback Quest Good limit to %s', (metric, id) => {
  const input = presetInput('fallback-avatar')
  for (const value of [1, 4]) {
    input.metrics[metric] = value
    const report = evaluateVrchatUploadPreflight(input)
    expect(check(report, id)?.status).toBe('pass')
    expect(report.status).toBe('ready')
  }

  input.metrics[metric] = 5
  const report = evaluateVrchatUploadPreflight(input)
  expect(check(report, id)?.status).toBe('fail')
  expect(report.status).toBe('blocked')
})

it.each(questAvatarComponentLimits)('applies the cross-avatar Quest limits to %s', (metric, id, limit) => {
  const input = presetInput('cross-avatar')
  for (const [value, severity, status] of [
    [0, 'pass', 'ready'],
    [4, 'pass', 'ready'],
    [5, 'warn', 'ready-with-warnings'],
    [limit, 'warn', 'ready-with-warnings'],
    [limit + 1, 'fail', 'blocked'],
  ] as const) {
    input.metrics[metric] = value
    const report = evaluateVrchatUploadPreflight(input)
    expect(check(report, id)?.status, `check at ${value}`).toBe(severity)
    expect(report.status, `report at ${value}`).toBe(status)
  }
})

const questProfiles = ['cross-avatar', 'fallback-avatar', 'cross-world'] as const

it.each(questProfiles)('blocks %s when Quest shader compatibility is unchecked with zero warnings', (profile) => {
  const input = presetInput(profile)
  input.metrics.shaderWarnings = 0
  input.flags.questShaderCompatible = false
  const report = evaluateVrchatUploadPreflight(input)
  expect(check(report, 'shader-warnings')?.status).toBe('pass')
  expect(check(report, 'quest-shader-compatible')?.status).toBe('fail')
  expect(report.status).toBe('blocked')
})

it.each(questProfiles)('blocks %s when the Android build target is unchecked', (profile) => {
  const input = presetInput(profile)
  input.flags.androidBuildTargetReady = false
  const report = evaluateVrchatUploadPreflight(input)
  expect(check(report, 'android-build-target')?.status).toBe('fail')
  expect(report.status).toBe('blocked')
})

it('keeps the PC avatar ready when only Quest flags are unchecked', () => {
  const input = presetInput('pc-avatar')
  input.flags.questShaderCompatible = false
  input.flags.androidBuildTargetReady = false
  expect(evaluateVrchatUploadPreflight(input).status).toBe('ready')
})

it('applies the synced bit warning at 201 and failure at 257', () => {
  const input = presetInput('pc-avatar')
  input.metrics.syncedBits = 200
  expect(evaluateVrchatUploadPreflight(input).status).toBe('ready')
  input.metrics.syncedBits = 201
  const warn = evaluateVrchatUploadPreflight(input)
  expect(warn.status).toBe('ready-with-warnings')
  expect(check(warn, 'synced-bits')?.status).toBe('warn')
  input.metrics.syncedBits = 256
  expect(evaluateVrchatUploadPreflight(input).status).toBe('ready-with-warnings')
  input.metrics.syncedBits = 257
  const fail = evaluateVrchatUploadPreflight(input)
  expect(fail.status).toBe('blocked')
  expect(check(fail, 'synced-bits')?.status).toBe('fail')
})

it('handles the cross-world Quest 100 MB download boundary and occlusion warnings', () => {
  const input = presetInput('cross-world')
  input.metrics.downloadSizeMb = 100
  expect(evaluateVrchatUploadPreflight(input).status).toBe('ready')
  input.metrics.downloadSizeMb = 100.1
  const over = evaluateVrchatUploadPreflight(input)
  expect(over.status).toBe('blocked')
  expect(check(over, 'download-size')?.status).toBe('fail')

  input.metrics.downloadSizeMb = 80
  input.flags.occlusionBaked = false
  const occlusion = evaluateVrchatUploadPreflight(input)
  expect(occlusion.status).toBe('ready-with-warnings')
  expect(check(occlusion, 'occlusion-baked')?.status).toBe('warn')

  input.flags.occlusionBaked = true
  input.metrics.shaderWarnings = 1
  expect(evaluateVrchatUploadPreflight(input).status).toBe('blocked')
})

it('treats pc-avatar download sizes above 100 MB as warnings and above 200 MB as failures', () => {
  const input = presetInput('pc-avatar')
  input.metrics.downloadSizeMb = 100
  expect(evaluateVrchatUploadPreflight(input).status).toBe('ready')
  input.metrics.downloadSizeMb = 100.1
  expect(evaluateVrchatUploadPreflight(input).status).toBe('ready-with-warnings')
  input.metrics.downloadSizeMb = 200
  expect(evaluateVrchatUploadPreflight(input).status).toBe('ready-with-warnings')
  input.metrics.downloadSizeMb = 200.1
  expect(evaluateVrchatUploadPreflight(input).status).toBe('blocked')
})

it('marks cross and fallback shader warnings as failures but pc shader warnings as warnings', () => {
  for (const profile of ['cross-avatar', 'fallback-avatar'] as const) {
    const input = presetInput(profile)
    input.metrics.shaderWarnings = 1
    const report = evaluateVrchatUploadPreflight(input)
    expect(report.status).toBe('blocked')
    expect(check(report, 'shader-warnings')?.status).toBe('fail')
  }
  const pc = presetInput('pc-avatar')
  pc.metrics.shaderWarnings = 1
  const report = evaluateVrchatUploadPreflight(pc)
  expect(report.status).toBe('ready-with-warnings')
  expect(check(report, 'shader-warnings')?.status).toBe('warn')
})

it('reports validation errors for NaN, Infinity, negative values and blank target names', () => {
  const input = presetInput('fallback-avatar')
  input.targetName = '   '
  input.metrics.downloadSizeMb = Number.NaN
  input.metrics.triangles = Number.POSITIVE_INFINITY
  input.metrics.materials = -1
  const report = evaluateVrchatUploadPreflight(input)
  expect(report.status).toBe('blocked')
  expect(report.errors.length).toBeGreaterThanOrEqual(4)
  expect(report.readyScore).toBeGreaterThanOrEqual(0)
  expect(report.readyScore).toBeLessThanOrEqual(100)
  for (const item of report.checks) expect(item.detail).not.toMatch(/NaN|Infinity/)
  expect(JSON.stringify(report)).not.toMatch(/NaN|Infinity/)
  const markdown = buildVrchatPreflightMarkdown(report)
  expect(markdown).toContain('入力エラー')
  expect(markdown).not.toMatch(/NaN|Infinity/)
  expect(() => JSON.parse(buildVrchatPreflightJson(report))).not.toThrow()
})

it('builds Markdown and JSON preflight evidence', () => {
  const input = presetInput('fallback-avatar')
  input.targetName = 'Fallback Avatar'
  input.metrics.triangles = 12000
  input.flags.thumbnailSet = false
  const report = evaluateVrchatUploadPreflight(input)
  expect(report.status).toBe('blocked')

  const markdown = buildVrchatPreflightMarkdown(report)
  expect(markdown).toContain('# VRChat 公開プリフライト レポート')
  expect(markdown).toContain('Fallback Avatar')
  expect(markdown).toContain('公開ブロック')
  expect(markdown).toContain('## チェック項目')
  expect(markdown).toContain('## 修正ガイド')
  expect(markdown).toContain('12000 tris')
  expect(markdown).toContain('Blueprint ID')

  const json = JSON.parse(buildVrchatPreflightJson(report))
  expect(json).toMatchObject({
    targetName: 'Fallback Avatar',
    profile: 'fallback-avatar',
    status: 'blocked',
    summary: report.summary,
    errors: [],
  })
  expect(json.readyScore).toBe(report.readyScore)
  expect(json.checks).toHaveLength(report.checks.length)
  expect(json.checks.find((item: { id: string }) => item.id === 'triangles')).toMatchObject({
    status: 'fail',
    toolLink: { targetTab: 'lab', presetParams: { sceneId: 'model-audit' } },
  })
  expect(buildVrchatPreflightJson(report).endsWith('\n')).toBe(true)
})
