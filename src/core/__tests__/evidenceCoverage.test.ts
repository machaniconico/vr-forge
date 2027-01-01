import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { evaluateEvidenceCoverage } from '../evidenceCoverage'
import type { MockInterviewSessionRecord } from '../mockInterview'
import type { Benchmark, PortfolioArtifact, Snapshot } from '../portfolioBuilder'
import { preflightArtifact, STAR_MIN_CHARS } from '../portfolioEvidence'
import { EvidenceCoveragePanel } from '@/features/dashboard/EvidenceCoveragePanel'
import { MockInterviewSimulator } from '@/features/learn/MockInterviewSimulator'
import { useAppStore } from '@/store/useAppStore'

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

function makeBenchmark(id: string, overrides: Partial<Benchmark> = {}): Benchmark {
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

function makeSession(
  id: string,
  artifactId: string,
  score: number,
): MockInterviewSessionRecord {
  return {
    id,
    recordedAt: '2026-01-01T00:00:00.000Z',
    artifactId,
    artifactTitle: '作品タイトル',
    role: 'graphics',
    roleLabel: 'グラフィックス',
    pitchMode: '1min',
    pitchSeconds: 60,
    score,
    grade: score >= 80 ? '準備完了' : score >= 50 ? '要補強' : '基礎固め',
    answeredCount: 3,
    totalQuestions: 3,
    checkedCount: 5,
  }
}

const evaluate = (
  artifacts: readonly PortfolioArtifact[],
  options: {
    snapshots?: readonly Snapshot[]
    benchmarks?: readonly Benchmark[]
    mockHistory?: readonly MockInterviewSessionRecord[]
  } = {},
) =>
  evaluateEvidenceCoverage({
    artifacts,
    snapshots: options.snapshots ?? [],
    benchmarks: options.benchmarks ?? [],
    mockHistory: options.mockHistory,
  })

describe('evaluateEvidenceCoverage', () => {
  it('returns an empty summary when there are no artifacts', () => {
    expect(evaluate([])).toEqual({
      totalArtifacts: 0,
      readyArtifacts: 0,
      averageCoverage: 0,
      items: [],
      topMissing: null,
    })
  })

  it('excludes sample artifacts from coverage counts and items', () => {
    const sample = makeArtifact({ id: 'sample-1', isSample: true })
    const summary = evaluate([sample], { snapshots: [makeSnapshot()] })
    expect(summary.totalArtifacts).toBe(0)
    expect(summary.items).toEqual([])
    expect(summary.readyArtifacts).toBe(0)
    expect(summary.topMissing).toBeNull()
  })

  it('marks a fully covered user artifact as ready with 100 percent coverage', () => {
    const artifact = makeArtifact()
    const summary = evaluate([artifact], {
      snapshots: [makeSnapshot()],
      mockHistory: [makeSession('s1', artifact.id, 82)],
    })
    expect(summary.totalArtifacts).toBe(1)
    expect(summary.readyArtifacts).toBe(1)
    expect(summary.averageCoverage).toBe(100)
    expect(summary.topMissing).toBeNull()
    const [item] = summary.items
    expect(item).toMatchObject({
      artifactId: artifact.id,
      title: artifact.title,
      category: artifact.category,
      completedCount: 6,
      totalCount: 6,
      coveragePercent: 100,
      ready: true,
      bestMockScore: 82,
      preflightWarningCount: 0,
    })
    expect(item.checks.every((check) => check.complete)).toBe(true)
    expect(item.checks.map((check) => check.key)).toEqual([
      'metrics',
      'snapshots',
      'selfMadeScope',
      'reproduction',
      'star',
      'interview',
    ])
  })

  it('fails metrics when there are no paired Before/After rows', () => {
    const artifact = makeArtifact({ beforeMetrics: { FPS: 72 }, afterMetrics: {} })
    const [item] = evaluate([artifact], { snapshots: [makeSnapshot()] }).items
    const metrics = item.checks.find((check) => check.key === 'metrics')!
    expect(metrics.complete).toBe(false)
    expect(metrics.detail).toContain('未登録')
    expect(metrics.deepLink).toEqual({
      targetTab: 'portfolio',
      presetParams: { artifactId: artifact.id, panel: 'artifacts' },
    })
  })

  it('counts metrics from linked benchmarks only', () => {
    const artifact = makeArtifact({ beforeMetrics: {}, afterMetrics: {}, benchmarkIds: ['b1', 'missing'] })
    const benchmarks = [
      makeBenchmark('b1'),
      makeBenchmark('unlinked'),
    ]
    const [withLinked] = evaluate([artifact], { snapshots: [makeSnapshot()], benchmarks }).items
    expect(withLinked.checks.find((check) => check.key === 'metrics')!.complete).toBe(true)

    const [withoutLinked] = evaluate(
      [makeArtifact({ beforeMetrics: {}, afterMetrics: {}, benchmarkIds: ['missing'] })],
      { snapshots: [makeSnapshot()], benchmarks },
    ).items
    expect(withoutLinked.checks.find((check) => check.key === 'metrics')!.complete).toBe(false)
  })

  it('fails snapshots when no ordered shot is attached', () => {
    const missing = makeArtifact({ snapshotIds: ['snap-missing'] })
    const [item] = evaluate([missing], { snapshots: [makeSnapshot('other')] }).items
    const snapshots = item.checks.find((check) => check.key === 'snapshots')!
    expect(snapshots.complete).toBe(false)
    expect(snapshots.deepLink).toEqual({ targetTab: 'lab', presetParams: { artifactId: missing.id } })

    const [complete] = evaluate([makeArtifact()], { snapshots: [makeSnapshot()] }).items
    expect(complete.checks.find((check) => check.key === 'snapshots')!.complete).toBe(true)
  })

  it('requires substantive characters for selfMadeScope', () => {
    const [blank] = evaluate([makeArtifact({ selfMadeScope: '　！？　' })], { snapshots: [makeSnapshot()] }).items
    expect(blank.checks.find((check) => check.key === 'selfMadeScope')!.complete).toBe(false)
    const [filled] = evaluate([makeArtifact({ selfMadeScope: '担当 A' })], { snapshots: [makeSnapshot()] }).items
    expect(filled.checks.find((check) => check.key === 'selfMadeScope')!.complete).toBe(true)
  })

  it('requires at least one non-blank reproduction step', () => {
    const [empty] = evaluate([makeArtifact({ reproduction: [] })], { snapshots: [makeSnapshot()] }).items
    expect(empty.checks.find((check) => check.key === 'reproduction')!.complete).toBe(false)
    const [blank] = evaluate([makeArtifact({ reproduction: ['   ', ''] })], { snapshots: [makeSnapshot()] }).items
    expect(blank.checks.find((check) => check.key === 'reproduction')!.complete).toBe(false)
    const [filled] = evaluate([makeArtifact({ reproduction: [' ビルドする '] })], { snapshots: [makeSnapshot()] }).items
    expect(filled.checks.find((check) => check.key === 'reproduction')!.complete).toBe(true)
  })

  it('requires all STAR fields to be substantive and rejects template placeholders', () => {
    const short = makeArtifact({ starProblem: '短い課題' })
    const [shortItem] = evaluate([short], { snapshots: [makeSnapshot()] }).items
    const shortStar = shortItem.checks.find((check) => check.key === 'star')!
    expect(shortStar.complete).toBe(false)
    expect(shortStar.detail).toContain('課題')
    expect(shortStar.detail).toContain(String(STAR_MIN_CHARS))

    const placeholderInSummary = makeArtifact({ summary: '［作品の概要］' })
    const [placeholderItem] = evaluate([placeholderInSummary], { snapshots: [makeSnapshot()] }).items
    const placeholderStar = placeholderItem.checks.find((check) => check.key === 'star')!
    expect(placeholderStar.complete).toBe(false)
    expect(placeholderStar.detail).toContain('テンプレート')

    const placeholderInField = makeArtifact({ starLearning: `${STAR_FULL}［学び］` })
    const [fieldItem] = evaluate([placeholderInField], { snapshots: [makeSnapshot()] }).items
    expect(fieldItem.checks.find((check) => check.key === 'star')!.complete).toBe(false)

    const valid = makeArtifact()
    const [validItem] = evaluate([valid], { snapshots: [makeSnapshot()] }).items
    expect(validItem.checks.find((check) => check.key === 'star')!.complete).toBe(true)
  })

  it('tracks mock interview completion and the best finite score for each artifact', () => {
    const artifact = makeArtifact()
    const [missing] = evaluate([artifact], { snapshots: [makeSnapshot()] }).items
    const missingCheck = missing.checks.find((check) => check.key === 'interview')!
    expect(missingCheck.complete).toBe(false)
    expect(missing.bestMockScore).toBeNull()
    expect(missingCheck.deepLink).toEqual({
      targetTab: 'academy',
      presetParams: { panel: 'mock-interview', artifactId: artifact.id },
    })

    const history = [
      makeSession('s1', artifact.id, 70),
      makeSession('s2', artifact.id, 91),
      makeSession('s3', 'other-artifact', 100),
      { ...makeSession('s4', artifact.id, 40), score: Number.NaN },
    ]
    const [complete] = evaluate([artifact], { snapshots: [makeSnapshot()], mockHistory: history }).items
    const completeCheck = complete.checks.find((check) => check.key === 'interview')!
    expect(completeCheck.complete).toBe(true)
    expect(complete.bestMockScore).toBe(91)

    const onlyOther = [makeSession('s5', 'other-artifact', 95)]
    const [unmatched] = evaluate([artifact], { snapshots: [makeSnapshot()], mockHistory: onlyOther }).items
    expect(unmatched.checks.find((check) => check.key === 'interview')!.complete).toBe(false)
    expect(unmatched.bestMockScore).toBeNull()

    const nonFinite = [{ ...makeSession('s6', artifact.id, 50), score: Number.POSITIVE_INFINITY }]
    const [nonFiniteItem] = evaluate([artifact], { snapshots: [makeSnapshot()], mockHistory: nonFinite }).items
    expect(nonFiniteItem.checks.find((check) => check.key === 'interview')!.complete).toBe(true)
    expect(nonFiniteItem.bestMockScore).toBeNull()
  })

  it('computes coverage percentage, preflight warning count and rounding', () => {
    const artifact = makeArtifact({
      beforeMetrics: {},
      afterMetrics: {},
      snapshotIds: [],
      selfMadeScope: '',
    })
    const [item] = evaluate([artifact]).items
    expect(item.completedCount).toBe(2)
    expect(item.coveragePercent).toBe(33)
    expect(item.ready).toBe(false)
    expect(item.preflightWarningCount).toBe(preflightArtifact(artifact, []).length)
    expect(item.preflightWarningCount).toBeGreaterThan(0)
  })

  it('sorts items by lowest coverage first and breaks ties by createdAt descending', () => {
    const full = makeArtifact({ id: 'full', createdAt: '2026-01-01T00:00:00.000Z' })
    const mid = makeArtifact({
      id: 'mid',
      createdAt: '2026-01-03T00:00:00.000Z',
      reproduction: [],
      starProblem: '',
      starApproach: '',
      starResult: '',
      starLearning: '',
    })
    const lowOld = makeArtifact({
      id: 'low-old',
      createdAt: '2026-01-01T00:00:00.000Z',
      beforeMetrics: {},
      afterMetrics: {},
      snapshotIds: [],
      selfMadeScope: '',
      reproduction: [],
      starProblem: '',
      starApproach: '',
      starResult: '',
      starLearning: '',
    })
    const lowNew = makeArtifact({
      id: 'low-new',
      createdAt: '2026-01-05T00:00:00.000Z',
      beforeMetrics: {},
      afterMetrics: {},
      snapshotIds: [],
      selfMadeScope: '',
      reproduction: [],
      starProblem: '',
      starApproach: '',
      starResult: '',
      starLearning: '',
    })
    const summary = evaluate([full, mid, lowOld, lowNew], {
      snapshots: [makeSnapshot()],
      mockHistory: [makeSession('s1', full.id, 80)],
    })
    expect(summary.items.map((item) => item.artifactId)).toEqual(['low-new', 'low-old', 'mid', 'full'])
    expect(summary.items.map((item) => item.coveragePercent)).toEqual([0, 0, 50, 100])
    expect(summary.averageCoverage).toBe(38)
    expect(summary.readyArtifacts).toBe(1)
  })

  it('computes topMissing from the highest incomplete criterion count and links to the first incomplete artifact', () => {
    const low = makeArtifact({
      id: 'low',
      createdAt: '2026-01-02T00:00:00.000Z',
      reproduction: [],
      starProblem: '',
      starApproach: '',
      starResult: '',
      starLearning: '',
    })
    const higher = makeArtifact({
      id: 'higher',
      createdAt: '2026-01-03T00:00:00.000Z',
      starProblem: '',
      starApproach: '',
      starResult: '',
      starLearning: '',
    })
    const summary = evaluate([higher, low], {
      snapshots: [makeSnapshot()],
      mockHistory: [
        makeSession('s1', low.id, 75),
        makeSession('s2', higher.id, 85),
      ],
    })
    expect(summary.items.map((item) => item.artifactId)).toEqual(['low', 'higher'])
    expect(summary.topMissing).toEqual({
      key: 'star',
      label: 'STAR 記述',
      count: 2,
      deepLink: {
        targetTab: 'portfolio',
        presetParams: { artifactId: 'low', panel: 'artifacts' },
      },
    })
  })

  it('links the snapshot and interview checks to the second user artifact', () => {
    const first = makeArtifact({ id: 'artifact-a' })
    const second = makeArtifact({ id: 'artifact-b' })
    const coverage = evaluate([first, second]).items.find((item) => item.artifactId === second.id)

    expect(coverage?.checks.find((check) => check.key === 'snapshots')?.deepLink).toEqual({
      targetTab: 'lab',
      presetParams: { artifactId: second.id },
    })
    expect(coverage?.checks.find((check) => check.key === 'interview')?.deepLink).toEqual({
      targetTab: 'academy',
      presetParams: { panel: 'mock-interview', artifactId: second.id },
    })
  })

  it('returns topMissing as null when every artifact is ready', () => {
    const artifact = makeArtifact({ id: 'ready' })
    const summary = evaluate([artifact], {
      snapshots: [makeSnapshot()],
      mockHistory: [makeSession('s1', artifact.id, 88)],
    })
    expect(summary.readyArtifacts).toBe(1)
    expect(summary.topMissing).toBeNull()
  })
})

it('opens the Academy practice panel and preserves the linked mock interview artifact', () => {
  const previous = useAppStore.getState()
  try {
    useAppStore.getState().openDeepLink({
      targetTab: 'academy',
      presetParams: { panel: 'mock-interview', artifactId: 'artifact-b' },
    })
    const { activeTab, academyPanel, deepLinkPayload } = useAppStore.getState()
    expect(activeTab).toBe('academy')
    expect(academyPanel).toBe('practice')
    expect(deepLinkPayload?.presetParams.artifactId).toBe('artifact-b')
  } finally {
    useAppStore.setState(previous, true)
  }
})

describe('MockInterviewSimulator deep link SSR', () => {
  it('selects the linked second user artifact', () => {
    const first = makeArtifact({ id: 'artifact-a', title: '作品 A' })
    const second = makeArtifact({ id: 'artifact-b', title: '作品 B' })
    const initial = useAppStore.getInitialState()
    const { artifacts, deepLinkPayload } = initial
    try {
      Object.assign(initial, {
        artifacts: [first, second],
        deepLinkPayload: {
          targetTab: 'academy',
          presetParams: { panel: 'mock-interview', artifactId: second.id },
        },
      })
      const html = renderToStaticMarkup(createElement(MockInterviewSimulator))
      expect(html).toContain(`<option value="${first.id}">${first.title}</option>`)
      expect(html).toContain(`<option value="${second.id}" selected="">${second.title}</option>`)
    } finally {
      Object.assign(initial, { artifacts, deepLinkPayload })
    }
  })
})

describe('EvidenceCoveragePanel SSR', () => {
  it('renders the empty state with zero user artifacts and sample exclusion', () => {
    const initial = useAppStore.getInitialState()
    const original = { ...initial }
    try {
      Object.assign(initial, {
        artifacts: [makeArtifact({ id: 'sample', isSample: true })],
        snapshots: [],
        benchmarks: [],
      })
      const html = renderToStaticMarkup(createElement(EvidenceCoveragePanel))
      expect(html).toContain('作品別の提出根拠カバレッジ')
      expect(html).toContain('準備完了')
      expect(html).toContain('自作作品がまだ登録されていません')
      expect(html).toContain('作品を作成する')
      expect(html).toContain('模擬面接を試す')
      expect(html).not.toContain('最も不足している項目')
      expect(html).not.toContain('sample')
    } finally {
      Object.assign(initial, original)
    }
  })

  it('renders artifact cards with coverage, checks and topMissing banner', () => {
    const initial = useAppStore.getInitialState()
    const original = { ...initial }
    try {
      Object.assign(initial, {
        artifacts: [
          makeArtifact({
            id: 'own-1',
            title: '自作シェーダー',
            category: 'グラフィックス',
          }),
        ],
        snapshots: [makeSnapshot()],
        benchmarks: [],
      })
      const html = renderToStaticMarkup(createElement(EvidenceCoveragePanel))
      expect(html).toContain('作品別の提出根拠カバレッジ')
      expect(html).toContain('自作シェーダー')
      expect(html).toContain('グラフィックス')
      expect(html).toContain('83%')
      expect(html).toContain('5 / 6')
      expect(html).toContain('最も不足している項目')
      expect(html).toContain('模擬面接')
      expect(html).toContain('Before/After 数値')
      expect(html).toContain('担当範囲')
      expect(html.match(/aria-label="完了"/g)).toHaveLength(5)
      expect(html.match(/aria-label="未完了"/g)).toHaveLength(1)
    } finally {
      Object.assign(initial, original)
    }
  })
})
