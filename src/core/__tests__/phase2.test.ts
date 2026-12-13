import { createHash } from 'node:crypto'
import { expect, it, vi } from 'vitest'
import { simulateGpu, summarizeWebGL } from '../profiler'
import { eulerToQuaternion, poseMatrix, rotateVector, type Vector3 } from '../spatialMath'
import { auditMetricLabels, auditOptimization, buildAuditMarkdown, parseEngineAuditJson } from '../comfort'
import { binocularField } from '../optics'
import { metricDeltas } from '../benchmarks'
import { normalizePortfolio } from '../workspaceData'
import { preflightArtifact, frameTimePairs, orderedShots } from '../portfolioEvidence'
import { buildStandalonePortfolioHtml, buildGithubPortfolioBundle, type Benchmark, type Snapshot } from '../portfolioBuilder'
import { SAMPLE_ARTIFACT } from '@/data/samplePortfolio'
import { useAppStore } from '@/store/useAppStore'
import { initialWorkspaceTab, listenWorkspaceHistory, pushWorkspaceTab, tabFromHash } from '@/store/workspaceRoute'

it('keeps the GPU cost model separate from measured calls and ordered frame interval percentiles', () => {
  const input = { objects: 100, density: 2, overdraw: 1, scale: 1, hz: 90, asw: false }
  const estimate = simulateGpu(input, 'Tile-Based')
  expect(estimate).toMatchObject({ source: 'simulation', estimatedDraws: 101 })
  expect(estimate).not.toHaveProperty('samples')
  expect(simulateGpu({ ...input, overdraw: 12 }, 'Tile-Based').gpuMs).toBeGreaterThan(estimate.gpuMs)
  const render = { calls: 8, triangles: 7200 }
  const measured = summarizeWebGL(render, [15, 21, 10, 11, 50, 0, Infinity], 5)
  expect(measured).toEqual({
    source: 'webgl', ...render, samples: [15, 21, 10, 11, 50], p50: 15, p95: 50, p99: 50, gpuMs: 5,
  })
  expect(summarizeWebGL(render, []).p99).toBeUndefined()
  expect(measured).not.toHaveProperty('estimatedDraws')
})

it('represents a quaternion rotation and translation as a row-major homogeneous matrix', () => {
  const position = { x: 1, y: 2, z: 3 }
  const rotation = eulerToQuaternion({ yaw: 90, pitch: 25, roll: -10 })
  const matrix = poseMatrix({ position, rotation })
  expect(matrix[3]).toEqual([0, 0, 0, 1])
  expect(matrix.slice(0, 3).map((row) => row[3])).toEqual([1, 2, 3])
  const local = { x: 2, y: -3, z: 4 }
  const rotated = rotateVector(local, rotation)
  const expected = (Object.keys(position) as (keyof Vector3)[]).map((axis) => rotated[axis] + position[axis])
  matrix.slice(0, 3).forEach(([x, y, z, shift], i) => expect(x * local.x + y * local.y + z * local.z + shift).toBeCloseTo(expected[i]))
})

it('uses Japanese calculator labels for audit findings, syntax errors and exported values', () => {
  expect(auditMetricLabels.drawCalls).toBe('描画呼び出し数')
  const result = auditOptimization('quest', { drawCalls: 400, gpuMs: 20, skinnedMeshes: 30, singlePass: false })
  expect(result.findings.find((finding) => finding.id === 'drawCalls')?.title).toContain('描画呼び出し数')
  const report = buildAuditMarkdown(result)
  expect(report).toContain('| スキンメッシュ数 | 30 |')
  expect(report).toContain('| シングルパス | 無効 |')
  expect(report).not.toMatch(/drawCalls|gpuMs|skinnedMeshes|singlePass/)
  expect(() => parseEngineAuditJson('{"schemaVersion":1,"engine":"unity","metrics":{"drawCalls":-1},"warnings":[]}'))
    .toThrow('描画呼び出し数')
})

it('computes binocular overlap and keeps missing benchmark values distinct from zero', () => {
  expect(binocularField(100, 20)).toEqual({ left: [-60, 40], right: [-40, 60], overlap: [-40, 40], overlapDegrees: 80 })
  expect(binocularField(30, 30).overlap).toBeNull()
  expect(metricDeltas({ triangles: 5, gpuMs: 10 }, { gpuMs: 0 })).toEqual([
    { label: 'triangles', before: 5, after: undefined, delta: undefined },
    { label: 'gpuMs', before: 10, after: 0, delta: -10 },
  ])
})

const legacy: Benchmark = {
  id: 'bench', title: '監査', category: 'frame', createdAt: '', headsetId: 'quest-3',
  notes: '', beforeMetrics: { gpuMs: 12 }, afterMetrics: { gpuMs: 8 },
}
it('round-trips optional provenance and structured inputs while keeping legacy benchmark records readable', () => {
  const fresh: Benchmark = { ...legacy, id: 'fresh', source: 'webgl', inputs: { auto: false, hz: 90, view: 'bench' } }
  expect(normalizePortfolio({ benchmarks: [legacy, fresh] }).benchmarks).toEqual([legacy, fresh])
  const invalid = { ...fresh, source: 'fake', inputs: { hz: Infinity, view: 'bench', bad: {} } }
  const [parsed] = normalizePortfolio({ benchmarks: [invalid] }).benchmarks
  expect(parsed.source).toBeUndefined()
  expect(parsed.inputs).toEqual({ view: 'bench' })
})

it('checks STAR, partially missing metrics, scope and the provenance of attached records', () => {
  const blank = { ...SAMPLE_ARTIFACT, starProblem: '', selfMadeScope: '', benchmarkIds: [legacy.id],
    beforeMetrics: { triangles: 1 }, afterMetrics: {}, starResult: '実測なし' }
  expect(preflightArtifact(blank, [legacy]).join(' ')).toMatch(/STAR.*片側.*自作.*推定.*監査/)
  const complete = '実機で同一経路を走行し三回の計測結果で再現性を確認しました'
  const ready = { ...blank, starProblem: complete, starApproach: complete, starLearning: complete,
    starResult: '実測。' + complete, selfMadeScope: complete, afterMetrics: { triangles: 0 } }
  expect(preflightArtifact(ready, [{ ...legacy, source: 'native' }])).toEqual([])
})

it('excludes compositor timings from the frame time comparison', () => {
  const before = { 'Compositor ms': 2, compositorMs: 2, 'コンポジター時間 ms': 2, frameTimeMs: 12, gpuMs: 9 }
  const after = { 'Compositor ms': 1, compositorMs: 1, 'コンポジター時間 ms': 1, frameTimeMs: 10, gpuMs: 8 }
  expect(frameTimePairs(before, after)).toEqual([
    { label: 'frameTimeMs', before: 12, after: 10 },
    { label: 'gpuMs', before: 9, after: 8 },
  ])
})

it('embeds themed image comparison and timed metrics with a restricted slider script', () => {
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a5i0AAAAASUVORK5CYII='
  const base: Snapshot = {
    id: 'before', pngBase64: png, sceneId: 'gpu', headsetId: 'quest-3', capturedAt: '', params: {},
    width: 1, height: 1, includeOverlay: false, alt: '最適化前',
  }
  const snapshots = [{ ...base, id: 'after', alt: '最適化後' }, base]
  const artifact = { ...SAMPLE_ARTIFACT, snapshotIds: ['before', 'after'], benchmarkIds: [legacy.id] }
  const profile = normalizePortfolio({}).profile
  expect(orderedShots(artifact, snapshots).map((shot) => shot.id)).toEqual(['before', 'after'])
  expect(frameTimePairs(legacy.beforeMetrics, legacy.afterMetrics)).toEqual([{ label: 'gpuMs', before: 12, after: 8 }])
  for (const theme of ['graphics', 'client', 'techart'] as const) {
    const input = { profile, artifacts: [artifact], snapshots, benchmarks: [{ ...legacy, source: 'native' as const }], theme }
    const html = buildStandalonePortfolioHtml(input)
    expect(html).toContain('<body class="' + theme + '">')
    expect(html).toContain('Before: 最適化前')
    expect(html).toContain('After: 最適化後')
    expect(html).toContain('aria-label="After 50%" checked')
    expect(html).toContain('Before 12 ms、After 8 ms')
    expect(html).toContain('実機実測')
    expect(html).toContain('type="range" min="0" max="100"')
    const script = html.match(/<script>([\s\S]+?)<\/script>/)?.[1]
    expect(script).toBeDefined()
    expect(html).toContain("script-src 'sha256-" + createHash('sha256').update(script!).digest('base64') + "'")
    expect(buildGithubPortfolioBundle(input).find((file) => file.relativePath === 'index.html')?.content).toBe(html)
  }
})

it('restores valid hash routes and follows browser history without pushing back into history', () => {
  expect(tabFromHash('#lab')).toBe('lab')
  expect(tabFromHash('#__proto__')).toBe('dashboard')
  expect(tabFromHash('')).toBe('dashboard')
  expect(initialWorkspaceTab()).toBe('dashboard')
  pushWorkspaceTab('lab')
  expect(listenWorkspaceHistory(() => undefined)).toBeUndefined()
  const events = new EventTarget()
  const location = { hash: '#lab' }
  const pushState = vi.fn((_state, _title, hash: string) => { location.hash = hash })
  vi.stubGlobal('window', {
    location, history: { pushState },
    addEventListener: events.addEventListener.bind(events),
    removeEventListener: events.removeEventListener.bind(events),
  })
  try {
    const select = vi.fn()
    const stop = listenWorkspaceHistory(select)
    expect(select).toHaveBeenLastCalledWith('lab')
    pushWorkspaceTab('calculators')
    pushWorkspaceTab('calculators')
    expect(pushState).toHaveBeenCalledTimes(1)
    location.hash = '#lab'
    events.dispatchEvent(new Event('popstate'))
    expect(select).toHaveBeenLastCalledWith('lab')
    location.hash = '#calculators'
    events.dispatchEvent(new Event('popstate'))
    expect(select).toHaveBeenLastCalledWith('calculators')
    location.hash = 'invalid'
    events.dispatchEvent(new Event('hashchange'))
    expect(select).toHaveBeenLastCalledWith('dashboard')
    stop?.()
    events.dispatchEvent(new Event('hashchange'))
    expect(select).toHaveBeenCalledTimes(4)
    expect(pushState).toHaveBeenCalledTimes(1)
  } finally {
    vi.unstubAllGlobals()
  }
})

it('writes hash routes from both store workspace tabs and deep links', () => {
  const location = { hash: '' }
  const pushState = vi.fn((_state, _title, hash: string) => { location.hash = hash })
  vi.stubGlobal('window', { location, history: { pushState } })
  const before = useAppStore.getState()
  try {
    before.setActiveTab('lab')
    expect(useAppStore.getState().activeTab).toBe('lab')
    expect(location.hash).toBe('#lab')
    const deepLink = { targetTab: 'studio', presetParams: { panel: 'code' } } as const
    before.openDeepLink(deepLink)
    expect(useAppStore.getState().deepLinkPayload).toEqual(deepLink)
    expect(location.hash).toBe('#studio')
    before.setActiveTab('studio')
    expect(useAppStore.getState().deepLinkPayload).toBeNull()
    expect(pushState).toHaveBeenCalledTimes(2)
  } finally {
    useAppStore.setState(before, true)
    vi.unstubAllGlobals()
  }
})
