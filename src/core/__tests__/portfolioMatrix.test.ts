import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { PortfolioMatrixPanel } from '@/features/portfolio/PortfolioMatrixPanel'
import type { MockInterviewSessionRecord } from '../mockInterview'
import type { Benchmark, PortfolioArtifact, Snapshot } from '../portfolioBuilder'
import { buildPortfolioComparisonMatrix, buildPortfolioMatrixMarkdown } from '../portfolioMatrix'

const STAR_FULL = '課題と設計意図を具体的に説明する十分な長さの文章です'

function makeArtifact(overrides: Partial<PortfolioArtifact> = {}): PortfolioArtifact {
  return {
    id: 'art-1',
    title: '作品タイトル',
    category: 'XR',
    targetHeadset: 'Quest 3',
    summary: '実測で検証した作品の概要です。',
    designIntent: '設計意図',
    selfMadeScope: 'シェーダー実装',
    externalAssets: '',
    beforeMetrics: { FPS: 72 },
    afterMetrics: { FPS: 90 },
    starProblem: STAR_FULL,
    starApproach: STAR_FULL,
    starResult: STAR_FULL,
    starLearning: STAR_FULL,
    code: '',
    language: '',
    demoVideoUrl: '',
    snapshotIds: ['snap-1'],
    benchmarkIds: [],
    isSample: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    reproduction: ['手順 1'],
    ...overrides,
  }
}

function makeSnapshot(id = 'snap-1'): Snapshot {
  return {
    id,
    pngBase64: '',
    sceneId: 'scene',
    params: {},
    headsetId: 'quest-3',
    capturedAt: '2026-01-01T00:00:00.000Z',
    width: 800,
    height: 450,
    includeOverlay: false,
    alt: '撮影',
  }
}

function makeBenchmark(id = 'bench-1', overrides: Partial<Benchmark> = {}): Benchmark {
  return {
    id,
    title: '計測',
    category: 'gpu',
    headsetId: 'quest-3',
    createdAt: '2026-01-01T00:00:00.000Z',
    beforeMetrics: { 'GPU ms': 14 },
    afterMetrics: { 'GPU ms': 9 },
    notes: '実測値',
    source: 'simulation',
    ...overrides,
  }
}

function makeSession(id: string, artifactId: string): MockInterviewSessionRecord {
  return {
    id,
    recordedAt: '2026-01-01T00:00:00.000Z',
    artifactId,
    artifactTitle: '作品タイトル',
    role: 'graphics',
    roleLabel: 'グラフィックス',
    pitchMode: '1min',
    pitchSeconds: 60,
    score: 85,
    grade: '準備完了',
    answeredCount: 3,
    totalQuestions: 3,
    checkedCount: 5,
  }
}

const build = (
  artifacts: readonly PortfolioArtifact[],
  options: {
    snapshots?: readonly Snapshot[]
    benchmarks?: readonly Benchmark[]
    mockHistory?: readonly MockInterviewSessionRecord[]
    selectedIds?: readonly string[]
    includeSamples?: boolean
  } = {},
) =>
  buildPortfolioComparisonMatrix({
    artifacts,
    snapshots: options.snapshots ?? [],
    benchmarks: options.benchmarks ?? [],
    mockHistory: options.mockHistory,
    selectedIds: options.selectedIds,
    includeSamples: options.includeSamples,
  })

describe('buildPortfolioComparisonMatrix', () => {
  it('returns an empty summary when there are no artifacts', () => {
    expect(build([])).toEqual({
      totalShown: 0,
      readyCount: 0,
      averageCoverage: 0,
      rows: [],
    })
  })

  it('classifies artifacts as ready, needs-evidence and draft with metrics, STAR, coverage and warnings', () => {
    const ready = makeArtifact({ id: 'ready', title: '完成作品' })
    const needs = makeArtifact({
      id: 'needs',
      title: '補強中作品',
      beforeMetrics: { FPS: 60 },
      afterMetrics: { FPS: 80 },
      snapshotIds: [],
      reproduction: [],
    })
    const draft = makeArtifact({
      id: 'draft',
      title: '下書き作品',
      summary: '概要',
      beforeMetrics: {},
      afterMetrics: {},
      snapshotIds: [],
      selfMadeScope: '',
      reproduction: [],
      starProblem: '［課題を記入］',
      starApproach: '',
      starResult: '',
      starLearning: '',
    })

    const summary = build([ready, needs, draft], {
      snapshots: [makeSnapshot()],
      mockHistory: [makeSession('session-1', ready.id)],
    })

    expect(summary.totalShown).toBe(3)
    expect(summary.readyCount).toBe(1)
    expect(summary.averageCoverage).toBe(50)
    expect(summary.rows.map((row) => row.artifactId)).toEqual(['ready', 'needs', 'draft'])

    const [readyRow, needsRow, draftRow] = summary.rows
    expect(readyRow).toMatchObject({
      artifactId: 'ready',
      title: '完成作品',
      category: 'XR',
      targetHeadset: 'Quest 3',
      isSample: false,
      coveredAxes: 6,
      totalAxes: 6,
      coveragePercent: 100,
      starFilledCount: 4,
      starTotalCount: 4,
      warningCount: 0,
      readinessTag: 'ready',
    })
    expect(readyRow.headlineMetric).toEqual({
      label: 'FPS',
      before: 72,
      after: 90,
      deltaText: '+18 (+25.0%)',
    })

    expect(needsRow).toMatchObject({
      coveredAxes: 3,
      totalAxes: 6,
      coveragePercent: 50,
      starFilledCount: 4,
      warningCount: 0,
      readinessTag: 'needs-evidence',
    })
    expect(needsRow.headlineMetric).toEqual({
      label: 'FPS',
      before: 60,
      after: 80,
      deltaText: '+20 (+33.3%)',
    })

    expect(draftRow).toMatchObject({
      coveredAxes: 0,
      coveragePercent: 0,
      starFilledCount: 0,
      headlineMetric: null,
      readinessTag: 'draft',
    })
    expect(draftRow.warningCount).toBeGreaterThan(0)
  })

  it('downgrades a fully covered artifact with warnings to needs-evidence', () => {
    const artifact = makeArtifact({
      id: 'warned',
      starLearning: '［学びを記入］',
    })
    const summary = build([artifact], {
      snapshots: [makeSnapshot()],
      mockHistory: [makeSession('session-1', artifact.id)],
    })
    const [row] = summary.rows
    expect(row.coveredAxes).toBe(5)
    expect(row.warningCount).toBeGreaterThan(0)
    expect(row.readinessTag).toBe('needs-evidence')
    expect(row.starFilledCount).toBe(3)
  })

  it('excludes sample artifacts only when includeSamples is false while scoring samples accurately when shown', () => {
    const own = makeArtifact({ id: 'own', title: '自作作品' })
    const sample = makeArtifact({ id: 'sample', title: 'サンプル作品', isSample: true })

    const withSamples = build([own, sample], {
      snapshots: [makeSnapshot()],
      mockHistory: [makeSession('s1', own.id), makeSession('s2', sample.id)],
    })
    expect(withSamples.rows.map((row) => row.artifactId)).toEqual(['own', 'sample'])
    expect(withSamples.rows[1]).toMatchObject({
      isSample: true,
      coveredAxes: 6,
      totalAxes: 6,
      coveragePercent: 100,
      readinessTag: 'ready',
    })

    const ownOnly = build([own, sample], {
      snapshots: [makeSnapshot()],
      mockHistory: [makeSession('s1', own.id), makeSession('s2', sample.id)],
      includeSamples: false,
    })
    expect(ownOnly.rows.map((row) => row.artifactId)).toEqual(['own'])
    expect(ownOnly.totalShown).toBe(1)
  })

  it('honors selectedIds order, deduplicates and ignores unknown IDs', () => {
    const a = makeArtifact({ id: 'a', title: 'A' })
    const b = makeArtifact({ id: 'b', title: 'B' })
    const c = makeArtifact({ id: 'c', title: 'C' })

    const ordered = build([a, b, c], { selectedIds: ['c', 'a', 'c', 'missing'] })
    expect(ordered.rows.map((row) => row.artifactId)).toEqual(['c', 'a'])
    expect(ordered.totalShown).toBe(2)

    const emptySelection = build([a, b, c], { selectedIds: [] })
    expect(emptySelection.totalShown).toBe(0)
    expect(emptySelection.rows).toEqual([])

    const withoutSamples = build(
      [a, makeArtifact({ id: 'sample', isSample: true })],
      { selectedIds: ['sample', 'a'], includeSamples: false },
    )
    expect(withoutSamples.rows.map((row) => row.artifactId)).toEqual(['a'])
  })

  it('keeps distinct coverage percentages for artifacts sharing the same id', () => {
    const first = makeArtifact({ id: 'dup', title: 'First' })
    const second = makeArtifact({
      id: 'dup',
      title: 'Second',
      snapshotIds: [],
      reproduction: [],
    })
    const summary = build([first, second], { snapshots: [makeSnapshot()] })
    expect(summary.rows).toHaveLength(2)
    expect(summary.rows.map((row) => row.coveragePercent)).toEqual([83, 50])
  })

  it('keeps all artifacts matching a selected ID in input order with distinct coverage', () => {
    const a = makeArtifact({ id: 'x', title: 'A' })
    const b = makeArtifact({ id: 'x', title: 'B', snapshotIds: [], reproduction: [] })
    const c = makeArtifact({ id: 'y', title: 'C' })

    const summary = build([a, b, c], { selectedIds: ['x'], snapshots: [makeSnapshot()] })

    expect(summary.totalShown).toBe(2)
    expect(summary.rows).toMatchObject([
      { artifactId: 'x', title: 'A', coveredAxes: 5, coveragePercent: 83 },
      { artifactId: 'x', title: 'B', coveredAxes: 3, coveragePercent: 50 },
    ])
  })

  it('keeps warnings aligned with linked benchmarks', () => {
    const artifact = makeArtifact({
      id: 'bench-linked',
      beforeMetrics: {},
      afterMetrics: {},
      benchmarkIds: ['bench-1'],
    })
    const benchmark = makeBenchmark('bench-1', { notes: '実測での比較です' })
    const summary = build([artifact], {
      snapshots: [makeSnapshot()],
      benchmarks: [benchmark],
      mockHistory: [makeSession('session-bench', artifact.id)],
    })
    const [row] = summary.rows
    expect(row.warningCount).toBe(0)
    expect(row.coveredAxes).toBe(6)
  })
})

describe('buildPortfolioMatrixMarkdown', () => {
  it('renders the Japanese comparison table and escapes pipes and newlines in cells', () => {
    const artifact = makeArtifact({
      id: 'escape',
      title: '作品|A\n改行',
      category: 'XR|カテゴリ',
      targetHeadset: 'Quest\n3',
    })
    const summary = build([artifact], { snapshots: [makeSnapshot()] })
    const markdown = buildPortfolioMatrixMarkdown(summary)
    const lines = markdown.trimEnd().split('\n')

    expect(lines).toHaveLength(3)
    expect(lines[0]).toBe(
      '| 作品 | 区分 | 対象機種 | 根拠カバレッジ | STAR | 代表指標 (Before → After) | 警告 | 状態 |',
    )
    expect(markdown).toContain('作品\\|A 改行')
    expect(markdown).toContain('XR\\|カテゴリ')
    expect(markdown).toContain('Quest 3')
    expect(markdown).toContain('5/6 (83%)')
    expect(markdown).toContain('FPS: 72 → 90 (+18 (+25.0%))')
    expect(markdown).toContain('根拠補強')
  })

  it('escapes backslashes before pipes in markdown cells', () => {
    const artifact = makeArtifact({ id: 'slash', title: 'A\\|B' })
    const summary = build([artifact], { snapshots: [makeSnapshot()] })
    const markdown = buildPortfolioMatrixMarkdown(summary)
    expect(markdown).toContain('A\\\\\\|B')
  })
})

describe('PortfolioMatrixPanel SSR', () => {
  it('renders filters, summary, table rows and export actions', () => {
    const artifacts = [
      makeArtifact({ id: 'ready', title: '完成作品' }),
      makeArtifact({
        id: 'needs',
        title: '補強中作品',
        snapshotIds: [],
        reproduction: [],
      }),
      makeArtifact({
        id: 'draft',
        title: '下書き作品',
        summary: '概要',
        beforeMetrics: {},
        afterMetrics: {},
        snapshotIds: [],
        selfMadeScope: '',
        reproduction: [],
        starProblem: '',
        starApproach: '',
        starResult: '',
        starLearning: '',
      }),
    ]
    const html = renderToStaticMarkup(
      createElement(PortfolioMatrixPanel, {
        artifacts,
        snapshots: [makeSnapshot()],
        benchmarks: [],
        activeArtifactId: 'needs',
        onSelectArtifact: () => {},
      }),
    )
    expect(html).toContain('自作のみ')
    expect(html).toContain('比較対象 3 件')
    expect(html).toContain('平均カバレッジ')
    expect(html).toContain('完成作品')
    expect(html).toContain('補強中作品')
    expect(html).toContain('下書き作品')
    expect(html).toContain('根拠補強')
    expect(html).toContain('下書き')
    expect(html).toContain('Markdown コピー')
    expect(html).toContain('.md 保存')
    expect(html).toContain('overflow-x-auto')
  })
})
