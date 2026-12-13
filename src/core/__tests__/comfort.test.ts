import { describe, expect, it } from 'vitest'
import { auditOptimization, buildAuditMarkdown, calculateComfortScore, parseEngineAuditJson, type ComfortInput } from '../comfort'

const baseline: ComfortInput = { locomotion: 'teleport', rotation: 'snap', speedMps: 0, accelerationMps2: 0,
  angularSpeedDeg: 0, vignettePercent: 0, frameTimeMs: 8, targetHz: 90, motionToPhotonMs: 18, horizonStable: true }

describe('comfort diagnosis', () => {
  it('prioritizes the largest issue and keeps the score within 0 to 100', () => {
    expect(calculateComfortScore(baseline)).toEqual({ score: 100, priorities: [] })
    const stress = { ...baseline, locomotion: 'smooth', rotation: 'smooth', speedMps: 5,
      accelerationMps2: 6, angularSpeedDeg: 90, frameTimeMs: 40, motionToPhotonMs: 28 } as const
    const result = calculateComfortScore(stress)
    expect(result.priorities[0].id).toBe('frame-time')
    expect(result.score).toBeGreaterThanOrEqual(0)
    expect(calculateComfortScore({ ...stress, vignettePercent: 80 }).score).toBeGreaterThan(result.score)
    expect(() => calculateComfortScore({ ...baseline, frameTimeMs: Infinity })).toThrow(RangeError)
  })
  it('uses target-specific budgets and reports only supplied measurements', () => {
    const metrics = { drawCalls: 220, gpuMs: 16, msaaSamples: 1, singlePass: false, skinnedMeshes: 4 }
    const quest = auditOptimization('quest', metrics)
    const pcvr = auditOptimization('pcvr', { drawCalls: 220 })
    const vrchat = auditOptimization('vrchat', metrics)
    expect(quest.findings.map(({ id }) => id)).toEqual(expect.arrayContaining(['drawCalls', 'gpuMs', 'stereo', 'msaa']))
    expect(pcvr.findings).toEqual([])
    expect(vrchat.findings.some(({ id }) => id === 'skinnedMeshes')).toBe(true)
    expect(vrchat.findings.some(({ id }) => id === 'msaa')).toBe(false)
    expect(buildAuditMarkdown(quest)).toContain('| GPU 時間 | 16 |')
  })
})

describe('engine audit import', () => {
  it.each(['unity', 'blender', 'unreal'])('accepts %s versioned reports and handles optional measurements', (engine) => {
    const raw = { schemaVersion: 1, engine, metrics: { msaaSamples: 4, polygons: 250, gpuMs: 8.12, singlePass: false,
      drawCalls: null, unknown: 'ignored' }, warnings: ['確認\u2014再計測', '<b>render</b>'] }
    const result = parseEngineAuditJson('\uFEFF' + JSON.stringify(raw))
    expect(result).toEqual({ schemaVersion: 1, engine, metrics: { msaaSamples: 4, polygons: 250, gpuMs: 8.12, singlePass: false },
      warnings: ['確認-再計測', '<b>render</b>'] })
    const report = buildAuditMarkdown(auditOptimization('quest', result.metrics), result)
    expect(report).toContain('&lt;b&gt;render&lt;/b&gt;')
    expect(report).not.toMatch(/[\u2014\u2015]/u)
  })
  it.each(['{}', '[', '{"schemaVersion":2,"engine":"unity","metrics":{},"warnings":[]}',
    '{"schemaVersion":1,"engine":"unity","metrics":{"drawCalls":3.5},"warnings":[]}',
    '{"schemaVersion":1,"engine":"unreal","metrics":{"gpuMs":1e999},"warnings":[]}',
    '{"schemaVersion":1,"engine":"blender","metrics":{"singlePass":"yes"},"warnings":[]}'])('rejects %s', (input) => {
    expect(() => parseEngineAuditJson(input)).toThrow()
  })
})
