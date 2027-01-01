import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { markdownText } from '../content'
import {
  accumulateElapsedMs,
  appendMockInterviewHistory,
  buildMockInterviewReportMarkdown,
  clearMockInterviewHistory,
  elapsedSecondsFromMs,
  evaluatePitchDuration,
  loadMockInterviewHistory,
  loadMockInterviewHistoryState,
  MOCK_INTERVIEW_HISTORY_KEY,
  parseMockInterviewHistory,
  persistMockInterviewRecord,
  RUBRIC_CRITERIA,
  saveMockInterviewHistory,
  scoreMockInterview,
  type MockInterviewSessionRecord,
  type PitchMode,
  type PitchPacingStatus,
} from '../mockInterview'
import { buildInterviewWalkthrough, type InterviewWalkthrough } from '../portfolioInterviewQa'
import type { PortfolioArtifact } from '../portfolioBuilder'
import { MockInterviewSimulator } from '@/features/learn/MockInterviewSimulator'

const HISTORY_READ_ERROR = '保存済みの履歴データが破損しているため読み込めませんでした。履歴を消去して初期化してください。'

afterEach(() => {
  vi.unstubAllGlobals()
})

function makeArtifact(overrides: Partial<PortfolioArtifact> = {}): PortfolioArtifact {
  return {
    id: 'artifact-1',
    title: 'Quest 3 海面シェーダー最適化',
    category: 'graphics',
    targetHeadset: 'Quest 3',
    summary: '海面と透過フォグの両眼描画を改善した。',
    designIntent: '90 Hz の予算内で両眼の見た目を保つ。',
    selfMadeScope: '海面シェーダー、距離霧、計測ハーネスを自作した。',
    externalAssets: 'Unity URP と標準プリミティブ。',
    beforeMetrics: { 'GPU p95 (ms)': 14.2 },
    afterMetrics: { 'GPU p95 (ms)': 8.9 },
    starProblem: '透過フォグで GPU p95 が 14.2 ms を超えた。',
    starApproach: '眼 ID を頂点で渡し、霧を不透明材質内で評価した。',
    starResult: '模擬計測で GPU p95 が 14.2 から 8.9 ms に下がった。',
    starLearning: '透過面の削減とカラーコピー除去は別の計測で説明する。',
    code: '',
    language: 'shader',
    demoVideoUrl: '',
    snapshotIds: [],
    benchmarkIds: [],
    isSample: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  }
}

function makeWalkthrough(count?: number): InterviewWalkthrough {
  const base = buildInterviewWalkthrough(makeArtifact(), 'graphics')
  if (count === undefined) return base
  return {
    ...base,
    items: Array.from({ length: count }, (_, index) => ({ ...base.items[0], id: `q-${index}` })),
  }
}

function allRubric() {
  return Object.fromEntries(RUBRIC_CRITERIA.map((criterion) => [criterion.id, true]))
}

function makeRecord(overrides: Partial<MockInterviewSessionRecord> = {}): MockInterviewSessionRecord {
  return {
    id: 'record-1',
    recordedAt: '2026-01-01T00:00:00.000Z',
    artifactId: 'artifact-1',
    artifactTitle: 'Quest 3 海面シェーダー最適化',
    role: 'graphics',
    roleLabel: 'グラフィックス',
    pitchMode: '1min',
    pitchSeconds: 60,
    score: 88,
    grade: '準備完了',
    answeredCount: 5,
    totalQuestions: 5,
    checkedCount: 5,
    ...overrides,
  }
}

describe('evaluatePitchDuration', () => {
  it.each([
    ['1min', 0, 'idle'],
    ['1min', -1, 'idle'],
    ['1min', Number.NaN, 'idle'],
    ['1min', Number.POSITIVE_INFINITY, 'idle'],
    ['1min', Number.NEGATIVE_INFINITY, 'idle'],
    ['1min', 44, 'short'],
    ['1min', 45, 'on-target'],
    ['1min', 75, 'on-target'],
    ['1min', 76, 'over'],
    ['3min', 0, 'idle'],
    ['3min', 149, 'short'],
    ['3min', 150, 'on-target'],
    ['3min', 210, 'on-target'],
    ['3min', 211, 'over'],
  ] as const)('%s at %s seconds is %s', (mode: PitchMode, seconds: number, status: PitchPacingStatus) => {
    const result = evaluatePitchDuration(mode, seconds)
    expect(result.status).toBe(status)
    expect(result.feedback.length).toBeGreaterThan(0)
    expect(result.feedback).not.toMatch(/[\u2014\u2015]/)
  })

  it('returns the target range for each mode', () => {
    expect(evaluatePitchDuration('1min', 60)).toMatchObject({ targetMinSec: 45, targetMaxSec: 75 })
    expect(evaluatePitchDuration('3min', 180)).toMatchObject({ targetMinSec: 150, targetMaxSec: 210 })
  })
})

describe('scoreMockInterview', () => {
  it('scores an empty session as zero', () => {
    const result = scoreMockInterview({
      walkthrough: makeWalkthrough(),
      answers: {},
      rubric: {},
      pitchMode: '1min',
      pitchSeconds: 0,
    })
    expect(result).toMatchObject({
      score: 0,
      grade: '基礎固め',
      answeredCount: 0,
      totalQuestions: 5,
      checkedCount: 0,
      missingCriteria: RUBRIC_CRITERIA.map((criterion) => criterion.label),
    })
    expect(result.pitchEval.status).toBe('idle')
  })

  it('scores a fully answered session as 100', () => {
    const walkthrough = makeWalkthrough()
    const answers = Object.fromEntries(walkthrough.items.map((item) => [item.id, '回答メモ']))
    const result = scoreMockInterview({
      walkthrough,
      answers,
      rubric: allRubric(),
      pitchMode: '1min',
      pitchSeconds: 60,
    })
    expect(result).toMatchObject({
      score: 100,
      grade: '準備完了',
      answeredCount: 5,
      totalQuestions: 5,
      checkedCount: 5,
      missingCriteria: [],
    })
    expect(result.pitchEval.status).toBe('on-target')
  })

  it('scores partial progress with rubric, answer ratio and short pitch', () => {
    const walkthrough = makeWalkthrough()
    const [first, second, third] = walkthrough.items
    const result = scoreMockInterview({
      walkthrough,
      answers: { [first.id]: '回答', [second.id]: '   ', [third.id]: 'メモ' },
      rubric: {
        'problem-intent': true,
        'factual-metrics': true,
        'self-made-scope': true,
        reproduction: false,
      },
      pitchMode: '1min',
      pitchSeconds: 20,
    })
    expect(result).toMatchObject({
      score: 54,
      grade: '要補強',
      answeredCount: 2,
      totalQuestions: 5,
      checkedCount: 3,
    })
    expect(result.pitchEval.status).toBe('short')
    expect(result.missingCriteria).toEqual(['再現手順', '職種別の深掘り'])
  })

  it('applies the grade thresholds at 80 and 50', () => {
    const walkthrough = makeWalkthrough(20)
    const answers = (count: number) =>
      Object.fromEntries(walkthrough.items.slice(0, count).map((item) => [item.id, '回答']))

    expect(scoreMockInterview({
      walkthrough,
      answers: answers(16),
      rubric: allRubric(),
      pitchMode: '1min',
      pitchSeconds: 0,
    })).toMatchObject({ score: 80, grade: '準備完了' })

    expect(scoreMockInterview({
      walkthrough,
      answers: answers(11),
      rubric: {
        'problem-intent': true,
        'factual-metrics': true,
        'self-made-scope': true,
      },
      pitchMode: '1min',
      pitchSeconds: 0,
    })).toMatchObject({ score: 50, grade: '要補強' })

    expect(scoreMockInterview({
      walkthrough,
      answers: answers(10),
      rubric: {
        'problem-intent': true,
        'factual-metrics': true,
        'self-made-scope': true,
      },
      pitchMode: '1min',
      pitchSeconds: 0,
    })).toMatchObject({ score: 49, grade: '基礎固め' })

    const shortWalkthrough = makeWalkthrough(4)
    expect(scoreMockInterview({
      walkthrough: shortWalkthrough,
      answers: Object.fromEntries(shortWalkthrough.items.slice(0, 3).map((item) => [item.id, '回答'])),
      rubric: allRubric(),
      pitchMode: '1min',
      pitchSeconds: 0,
    })).toMatchObject({ score: 79, grade: '要補強' })
  })

  it('lists only unchecked rubric labels in missingCriteria', () => {
    const result = scoreMockInterview({
      walkthrough: makeWalkthrough(),
      answers: {},
      rubric: { 'problem-intent': true, reproduction: true },
      pitchMode: '3min',
      pitchSeconds: 180,
    })
    expect(result.checkedCount).toBe(2)
    expect(result.missingCriteria).toEqual(['数値と計測条件', '自作範囲と外部依存', '職種別の深掘り'])
    expect(result.score).toBe(39)
  })
})

describe('buildMockInterviewReportMarkdown', () => {
  it('escapes user and artifact text, removes em dashes and marks samples', () => {
    const artifact = makeArtifact({
      title: '<script>alert(1)</script> *海面* [x] \u2014 タイトル',
      isSample: true,
    })
    const walkthrough = buildInterviewWalkthrough(artifact, 'graphics')
    const answers = {
      [walkthrough.items[0].id]: 'GPU を 14.2 → 8.9 ms に改善 \u2015 再計測',
    }
    const report = buildMockInterviewReportMarkdown({
      artifact,
      walkthrough,
      answers,
      rubric: { 'problem-intent': true },
      pitchMode: '1min',
      pitchSeconds: 60,
      recordedAt: '2026-02-03T04:05:06.000Z',
    })

    expect(report).toContain('模擬面接レポート')
    expect(report).toContain('サンプル')
    expect(report).toContain('（サンプル）')
    expect(report).toContain(markdownText(artifact.title))
    expect(report).toContain('&lt;script&gt;')
    expect(report).not.toContain('<script>')
    expect(report).toContain(markdownText('GPU を 14.2 → 8.9 ms に改善 - 再計測'))
    expect(report).toContain('- [x] 課題と設計意図')
    expect(report).toContain('- [ ] 再現手順')
    expect(report).toContain(markdownText('2026-02-03T04:05:06.000Z'))
    expect(report).not.toMatch(/[\u2014\u2015]/)
  })

  it('does not show the sample notice for original artifacts', () => {
    const artifact = makeArtifact()
    const walkthrough = buildInterviewWalkthrough(artifact, 'client')
    const report = buildMockInterviewReportMarkdown({
      artifact,
      walkthrough,
      answers: {},
      rubric: {},
      pitchMode: '3min',
      pitchSeconds: 160,
      recordedAt: '2026-02-03T04:05:06.000Z',
    })
    expect(report).not.toContain('このレポートはサンプル作品に基づく')
    expect(report).toContain('未記入')
    expect(report).toContain('- ピッチ: 3分（160 秒）')
  })
})

describe('mock interview history', () => {
  it('parses empty, corrupt and non-array input safely', () => {
    expect(parseMockInterviewHistory(null)).toEqual([])
    expect(parseMockInterviewHistory('')).toEqual([])
    expect(parseMockInterviewHistory('{')).toEqual([])
    expect(parseMockInterviewHistory('{"id":"record-1"}')).toEqual([])
  })

  it('filters invalid entries and keeps valid records', () => {
    const valid = makeRecord()
    const raw = JSON.stringify([
      valid,
      null,
      5,
      {},
      { ...valid, id: 'bad-grade', grade: '不合格' },
      { ...valid, id: 'bad-role', role: 'other' },
      { ...valid, id: 'bad-mode', pitchMode: '5min' },
      { ...valid, id: 'bad-score', score: 101 },
      { ...valid, id: 'bad-seconds', pitchSeconds: Number.NaN },
      makeRecord({ id: 'record-2' }),
    ])
    expect(parseMockInterviewHistory(raw).map((record) => record.id)).toEqual(['record-1', 'record-2'])
  })

  it('caps parsed and appended history at 10 records without mutating the input', () => {
    const records = Array.from({ length: 12 }, (_, index) => makeRecord({ id: `record-${index}` }))
    expect(parseMockInterviewHistory(JSON.stringify(records))).toHaveLength(10)

    const original: MockInterviewSessionRecord[] = []
    let next = original
    for (let index = 0; index < 12; index += 1) {
      next = appendMockInterviewHistory(next, makeRecord({ id: `r-${index}` }))
    }
    expect(original).toEqual([])
    expect(next).toHaveLength(10)
    expect(next[0].id).toBe('r-11')
    expect(next[9].id).toBe('r-2')
    expect(appendMockInterviewHistory([...next], makeRecord({ id: 'r-12' }), 3).map((record) => record.id))
      .toEqual(['r-12', 'r-11', 'r-10'])
  })

  it('is safe to load and save without a browser storage', () => {
    expect(loadMockInterviewHistory()).toEqual([])
    expect(saveMockInterviewHistory([makeRecord()])).toBe(false)
    expect(persistMockInterviewRecord(makeRecord())).toMatchObject({ ok: false })
    expect(clearMockInterviewHistory()).toBe(false)
  })

  it('does not write a record when reading existing history throws', () => {
    const getItem = vi.fn(() => {
      throw new Error('storage read blocked')
    })
    const setItem = vi.fn()
    vi.stubGlobal('window', { localStorage: { getItem, setItem } })

    expect(persistMockInterviewRecord(makeRecord())).toMatchObject({ ok: false })
    expect(getItem).toHaveBeenCalledWith(MOCK_INTERVIEW_HISTORY_KEY)
    expect(setItem).not.toHaveBeenCalled()
  })

  it.each(['', '{', 'null', '{}'])('does not overwrite invalid stored history %j', (raw) => {
    const setItem = vi.fn()
    vi.stubGlobal('window', { localStorage: { getItem: () => raw, setItem } })

    expect(persistMockInterviewRecord(makeRecord())).toMatchObject({ ok: false })
    expect(setItem).not.toHaveBeenCalled()
  })

  it('prepends new records to stored history and applies the limit', () => {
    const first = makeRecord({ id: 'A' })
    const second = makeRecord({ id: 'B' })
    const third = makeRecord({ id: 'C' })
    const store = new Map<string, string>()
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => store.set(key, value),
      },
    })

    expect(persistMockInterviewRecord(first)).toEqual({ ok: true, records: [first] })
    expect(persistMockInterviewRecord(second)).toEqual({ ok: true, records: [second, first] })
    expect(loadMockInterviewHistory()).toEqual([second, first])
    expect(persistMockInterviewRecord(third, 2)).toEqual({ ok: true, records: [third, second] })
    expect(loadMockInterviewHistory()).toEqual([third, second])
  })

  it('returns false when localStorage rejects writes with QuotaExceededError', () => {
    const quotaError = Object.assign(new Error('quota exceeded'), { name: 'QuotaExceededError' })
    vi.stubGlobal('window', {
      localStorage: {
        getItem: () => null,
        setItem: () => {
          throw quotaError
        },
        removeItem: () => undefined,
      },
    })
    expect(saveMockInterviewHistory([makeRecord()])).toBe(false)
    expect(persistMockInterviewRecord(makeRecord())).toMatchObject({ ok: false })
  })

  it('returns false when localStorage rejects clearing', () => {
    vi.stubGlobal('window', {
      localStorage: {
        getItem: () => null,
        setItem: () => undefined,
        removeItem: () => {
          const error = new Error('storage blocked')
          error.name = 'SecurityError'
          throw error
        },
      },
    })
    expect(clearMockInterviewHistory()).toBe(false)
  })

  it('returns true when localStorage accepts writes and clearing', () => {
    const store = new Map<string, string>()
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => {
          store.set(key, value)
        },
        removeItem: (key: string) => {
          store.delete(key)
        },
      },
    })
    expect(saveMockInterviewHistory([makeRecord()])).toBe(true)
    expect(loadMockInterviewHistory()).toHaveLength(1)
    expect(clearMockInterviewHistory()).toBe(true)
    expect(loadMockInterviewHistory()).toEqual([])
  })
})

describe('loadMockInterviewHistoryState', () => {
  it('loads valid records from the history key', () => {
    const record = makeRecord()
    const getItem = vi.fn(() => JSON.stringify([record]))
    vi.stubGlobal('window', { localStorage: { getItem } })

    expect(loadMockInterviewHistoryState()).toEqual({ ok: true, records: [record] })
    expect(getItem).toHaveBeenCalledWith(MOCK_INTERVIEW_HISTORY_KEY)
  })

  it('returns empty history when the key is absent', () => {
    vi.stubGlobal('window', { localStorage: { getItem: () => null } })

    expect(loadMockInterviewHistoryState()).toEqual({ ok: true, records: [] })
  })

  it('returns empty history on the server', () => {
    vi.stubGlobal('window', undefined)

    expect(loadMockInterviewHistoryState()).toEqual({ ok: true, records: [] })
  })

  it.each(['{', '{}'])('reports unreadable history for stored value %j', (raw) => {
    vi.stubGlobal('window', { localStorage: { getItem: () => raw } })

    expect(loadMockInterviewHistoryState()).toEqual({ ok: false, records: [], error: HISTORY_READ_ERROR })
    expect(loadMockInterviewHistory()).toEqual([])
  })

  it('reports unreadable history when getItem throws', () => {
    vi.stubGlobal('window', {
      localStorage: {
        getItem: () => {
          throw new Error('storage read blocked')
        },
      },
    })

    expect(loadMockInterviewHistoryState()).toEqual({ ok: false, records: [], error: HISTORY_READ_ERROR })
  })
})

describe('pitch timer millisecond accumulation', () => {
  it('scores a running pitch at the recording time between interval ticks', () => {
    const accumulatedMs = 44_600
    const startedAt = 50_000
    const tickNowMs = 50_300
    const recordNowMs = 50_450
    const tickMs = accumulateElapsedMs(accumulatedMs, startedAt, tickNowMs)
    const recordMs = accumulateElapsedMs(accumulatedMs, startedAt, recordNowMs)
    const tickSeconds = elapsedSecondsFromMs(tickMs)
    const recordSeconds = elapsedSecondsFromMs(recordMs)
    const input = { walkthrough: makeWalkthrough(), answers: {}, rubric: {}, pitchMode: '1min' } as const

    expect(tickMs).toBe(44_900)
    expect(tickSeconds).toBe(44)
    expect(scoreMockInterview({ ...input, pitchSeconds: tickSeconds }).score).toBe(8)
    expect(recordMs).toBe(45_050)
    expect(recordSeconds).toBe(45)
    expect(scoreMockInterview({ ...input, pitchSeconds: recordSeconds }).score).toBe(15)
  })

  it('keeps sub-second time across pause and resume', () => {
    const firstStart = 1_000
    const firstPause = firstStart + 44_600
    const accumulated = accumulateElapsedMs(0, firstStart, firstPause)
    expect(accumulated).toBe(44_600)

    const secondStart = 50_000
    const secondPause = secondStart + 600
    const total = accumulateElapsedMs(accumulated, secondStart, secondPause)
    expect(total).toBe(45_200)
    expect(elapsedSecondsFromMs(total)).toBe(45)
    expect(evaluatePitchDuration('1min', elapsedSecondsFromMs(total)).status).toBe('on-target')
  })

  it('clamps non-finite or negative values and ignores a null start', () => {
    expect(accumulateElapsedMs(0, null, 5_000)).toBe(0)
    expect(accumulateElapsedMs(1_200, 5_000, 4_000)).toBe(1_200)
    expect(accumulateElapsedMs(Number.NaN, 5_000, 6_000)).toBe(1_000)
    expect(elapsedSecondsFromMs(Number.NaN)).toBe(0)
    expect(elapsedSecondsFromMs(-500)).toBe(0)
  })
})

describe('MockInterviewSimulator', () => {
  it('renders controls, timer, rubric and history on the server without em dashes', () => {
    const html = renderToStaticMarkup(createElement(MockInterviewSimulator))
    for (const text of [
      'ピッチタイマー',
      '1分',
      '3分',
      '開始',
      '一時停止',
      'リセット',
      '00:00',
      '（回答メモ）',
      '自己評価チェック',
      '現在のスコア',
      '結果を記録',
      'Markdown をコピー',
      '.md を書き出し',
      'AI で模擬面接講評',
      '最近の記録',
      '履歴を消去',
    ]) {
      expect(html).toContain(text)
    }
    for (const criterion of RUBRIC_CRITERIA) {
      expect(html).toContain(criterion.label)
      expect(html).toContain(criterion.description)
    }
    expect(html).toContain('グラフィックス')
    expect(html).toContain('クライアント')
    expect(html).toContain('テクニカルアート')
    expect(html).not.toMatch(/[\u2014\u2015]/)
  })

  it('warns about corrupt history and keeps the Clear button enabled', () => {
    const getItem = vi.fn(() => '{')
    vi.stubGlobal('window', { localStorage: { getItem } })

    const html = renderToStaticMarkup(createElement(MockInterviewSimulator))
    const historySection = html.match(/<section\b[^>]*aria-label="最近の記録"[^>]*>([\s\S]*?)<\/section>/)?.[1] ?? ''
    const clearButton = Array.from(historySection.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g))
      .find(([, , content]) => content.includes('履歴を消去'))

    expect(historySection).toContain(HISTORY_READ_ERROR)
    expect(clearButton).toBeDefined()
    expect(clearButton?.[1]).not.toMatch(/\sdisabled\b/)
    expect(getItem).toHaveBeenCalledExactlyOnceWith(MOCK_INTERVIEW_HISTORY_KEY)
  })
})
