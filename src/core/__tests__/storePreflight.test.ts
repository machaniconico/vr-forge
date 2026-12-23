import { expect, it } from 'vitest'
import type { ApkInspectionReport } from '@/lib/tauriBridge'
import { evaluateStorePreflight, buildPreflightMarkdown, type BenchmarkRecord, type StoreTarget } from '../storePreflight'

const apk: ApkInspectionReport = {
  fileName: 'demo.apk', fileSizeBytes: 1024 ** 3, uncompressedSizeBytes: 1234567890,
  entryCount: 5, abis: ['arm64-v8a'], hasArm64: true, hasArm32: false,
  detectedEngines: ['Unity', 'OpenXR Loader'], hasOpenXrLoader: true, hasManifest: true,
  categories: { nativeLibsBytes: 100, assetsAndResBytes: 200, dexBytes: 300, otherBytes: 400 },
  largestEntries: [], badging: null,
}
const record: BenchmarkRecord = {
  id: 'log', createdAt: '2026-12-01', category: 'profiler-log', title: '実測', headsetId: 'quest-3',
  source: 'profiler-log', afterMetrics: { 'フレーム間隔 P95 ms': 10 }, beforeMetrics: {}, notes: '',
}
const model: BenchmarkRecord = {
  ...record, id: 'model', category: 'model-audit', source: 'model-audit', afterMetrics: {},
  inputs: { pcRank: 'Excellent', questRank: 'Good' },
}
function review(target: StoreTarget, benchmarks: BenchmarkRecord[], build = apk) {
  const manual = evaluateStorePreflight(target, { benchmarks: [] }).checks.filter(c => c.manual)
  const checklistOverrides = Object.fromEntries(manual.map(c => [c.id, true]))
  return evaluateStorePreflight(target, { benchmarks, apk: build, checklistOverrides })
}

it.each([['meta-horizon', 72], ['steamvr', 90], ['vrchat', 72]] as const)(
  '%s checks FPS and frame time independently and uses the worse result', (target, hz) => {
    const evaluate = (fps: number, ms: number) => review(target, [model, { ...record,
      afterMetrics: { '平均 FPS': fps, 'フレーム間隔 P95 ms': ms } }])
    const budget = 1000 / hz
    const pass = evaluate(hz, budget)
    expect(pass.status).toBe('pass')
    expect(pass.canSubmit).toBe(true)
    expect(pass.summary.pass).toBe(pass.checks.length)
    expect(evaluate(hz * 0.95, budget)).toMatchObject({ status: 'warn', canSubmit: false })
    expect(evaluate(hz * 0.95 - 0.01, budget).status).toBe('fail')
    expect(evaluate(hz, budget * 1.05).status).toBe('warn')
    expect(evaluate(hz, budget * 1.05 + 0.01).status).toBe('fail')
  })

it('requires APK evidence only for Meta and prevents overriding automatic checks', () => {
  const absent = evaluateStorePreflight('meta-horizon', { benchmarks: [record], apk: null, checklistOverrides: { arm64: true } })
  expect(absent.checks.find(c => c.id === 'arm64')?.status).toBe('pending')
  expect(absent.status).toBe('pending')
  expect(review('meta-horizon', [record], { ...apk, hasArm32: true, hasOpenXrLoader: false }).summary.warn).toBe(2)
  const bad = { ...apk, hasArm64: false, hasManifest: false, fileSizeBytes: apk.fileSizeBytes + 1 }
  expect(review('meta-horizon', [record], bad).summary.fail).toBe(3)
  expect(review('steamvr', [record], bad).canSubmit).toBe(true)
  expect(review('vrchat', [model, record], bad).canSubmit).toBe(true)
})

it('uses the newest actual log, respects a higher saved refresh rate and ignores simulations', () => {
  const newer = { ...record, createdAt: '2026-12-02', inputs: { hz: 120 } }
  expect(review('steamvr', [record, newer]).status).toBe('fail')
  expect(review('steamvr', [{ ...newer, source: 'simulation' }, record]).status).toBe('pass')
  expect(review('steamvr', [{ ...record, source: 'simulation' }]).status).toBe('pending')
})

it('does not accept WebGL benchmarks as measured performance', () => {
  expect(review('steamvr', [{ ...record, source: 'webgl' }]).status).toBe('pending')
  expect(review('steamvr', [{ ...record, source: 'native' }]).status).toBe('pass')
})

it.each(['GPU 時間 P95 ms', 'CPU 時間 P95 ms'])('fails when the latest %s exceeds the budget', metric => {
  const newer = { ...record, createdAt: '2026-12-02', afterMetrics: { [metric]: 20 } }
  expect(review('steamvr', [record, newer]).status).toBe('fail')
  expect(review('steamvr', [record, { ...newer, afterMetrics: { ...record.afterMetrics, ...newer.afterMetrics } }]).status).toBe('fail')
})

it('checks both model ranks, excluding the built-in sample', () => {
  const rank = (questRank: string, sample = false) => review('vrchat', [record, { ...model,
    inputs: { pcRank: 'Good', questRank, sample } }])
  expect(rank('Good').status).toBe('pass')
  expect(rank('Medium').status).toBe('warn')
  expect(rank('Poor').status).toBe('warn')
  expect(rank('Very Poor').status).toBe('fail')
  expect(rank('Good', true).summary.pending).toBe(2)
  expect(rank('unknown').status).toBe('pending')
})

it('exports manual and automatic results and escapes file names in Markdown', () => {
  const report = evaluateStorePreflight('meta-horizon', {
    apk: { ...apk, fileName: 'demo\n<script>.apk' }, benchmarks: [record], checklistOverrides: { privacy: true },
  })
  const text = buildPreflightMarkdown(report)
  expect(text).toContain('# Meta Horizon Store VRC')
  expect(text).toContain('## 自動判定')
  expect(text).toContain('## 手動確認')
  expect(text).toContain('- [x] 合格 データ収集')
  expect(text).toContain('- [ ] 未確認 トラッキング')
  expect(text).toContain('demo &lt;script&gt;')
  expect(text).toContain('未確認 ' + report.summary.pending)
})
