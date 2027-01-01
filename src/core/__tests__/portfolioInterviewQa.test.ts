import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { benchmarkSourceLabels } from '../benchmarks'
import { markdownText } from '../content'
import {
  buildInterviewQaMarkdown,
  buildInterviewWalkthrough,
} from '../portfolioInterviewQa'
import type { Benchmark, PortfolioArtifact } from '../portfolioBuilder'
import { SAMPLE_ARTIFACTS, SAMPLE_BENCHMARKS } from '@/data/samplePortfolio'
import { InterviewQaPanel } from '@/features/portfolio/InterviewQaPanel'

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
    beforeMetrics: { 'GPU p95 (ms)': 14.2, FPS: 72 },
    afterMetrics: { 'GPU p95 (ms)': 8.9, FPS: 90 },
    starProblem: '透過フォグで GPU p95 が 14.2 ms を超え、右眼に描画ずれが出た。',
    starApproach: '眼 ID を頂点で渡し、霧を不透明材質内で評価した。',
    starResult: '模擬計測で GPU p95 が 14.2 から 8.9 ms に下がった。',
    starLearning: '透過面の削減とカラーコピー除去は別の計測で説明する。',
    code: '',
    language: 'shader',
    demoVideoUrl: '',
    snapshotIds: [],
    benchmarkIds: ['bench-1', 'bench-1'],
    isSample: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    tags: ['URP', 'Single-Pass Instanced'],
    reproduction: ['Unity 6 / URP / OpenXR、Quest 3 / 90 Hz。', '同じ経路を A/B 各 3 回計測。'],
    ...overrides,
  }
}

function makeBenchmark(overrides: Partial<Benchmark> = {}): Benchmark {
  return {
    id: 'bench-1',
    title: '海面パス計測',
    category: 'graphics',
    headsetId: 'quest-3',
    createdAt: '2026-01-01T00:00:00.000Z',
    beforeMetrics: { 'Draw calls': 168, FPS: 10 },
    afterMetrics: { 'Draw calls': 115, FPS: 20 },
    notes: '模擬計測。',
    source: 'simulation',
    ...overrides,
  }
}

describe('buildInterviewWalkthrough', () => {
  it('marks both pitches, the prompts and the Markdown heading only for sample artifacts', () => {
    const sample = makeArtifact({ isSample: true })
    const walkthrough = buildInterviewWalkthrough(sample, 'graphics')
    expect(walkthrough.pitch1Min).toMatch(/^【サンプル】/)
    expect(walkthrough.pitch3Min.split('\n')[0]).toBe('【サンプル】この台本は完成見本（サンプル）に基づいています。')
    expect(walkthrough.missingPrompts.join('\n')).toContain('サンプル')
    expect(buildInterviewQaMarkdown(sample, walkthrough).split('\n')[0])
      .toBe(`# ${markdownText(sample.title)}（サンプル） 面接 Q&A・技術解説`)

    const original = makeArtifact({ isSample: false })
    const draft = buildInterviewWalkthrough(original, 'graphics')
    expect(draft.pitch1Min).not.toContain('サンプル')
    expect(draft.pitch3Min).not.toContain('サンプル')
    expect(draft.missingPrompts.join('\n')).not.toContain('サンプル')
    expect(buildInterviewQaMarkdown(original, draft)).not.toContain('サンプル')
  })

  it('builds a graphics walkthrough grounded in the artifact and linked benchmarks', () => {
    const artifact = makeArtifact()
    const walkthrough = buildInterviewWalkthrough(artifact, 'graphics', [makeBenchmark()])

    expect(walkthrough.role).toBe('graphics')
    expect(walkthrough.roleLabel).toBe('グラフィックス')
    expect(walkthrough.items).toHaveLength(5)
    expect(new Set(walkthrough.items.map((item) => item.category))).toEqual(new Set([
      '課題と設計', '数値と検証', '担当範囲と制約', '職種別深掘り',
    ]))
    expect(walkthrough.items.every((item) => item.id && item.question && item.intent && item.answerDraft && item.followUp)).toBe(true)
    expect(walkthrough.missingPrompts).toEqual([])

    const all = [
      walkthrough.pitch1Min,
      walkthrough.pitch3Min,
      ...walkthrough.items.flatMap((item) => [item.question, item.intent, item.answerDraft, item.followUp]),
    ].join('\n')
    expect(all).toContain(artifact.title)
    expect(all).toContain(artifact.summary)
    expect(all).toContain(artifact.designIntent)
    expect(all).toContain('URP')
    expect(all).toContain('Unity 6 / URP / OpenXR')
    expect(all).toMatch(/GPU/i)
    expect(all).toMatch(/シェーダー|shader/i)
    expect(all).toMatch(/ドローコール|draw call/i)
    expect(all).toMatch(/LOD/i)

    const evidence = walkthrough.items[1].answerDraft
    expect(evidence).toContain('GPU p95 (ms)')
    expect(evidence).toContain('14.2')
    expect(evidence).toContain('8.9')
    expect(evidence).toContain('FPS')
    expect(evidence).toContain('Draw calls')
    expect(evidence).toContain('168')
    expect(evidence).toContain('115')
    expect(evidence).toContain(`FPS: 10 → 20（+10、+100.0%、${benchmarkSourceLabels.simulation} / quest-3）`)
    expect(evidence).toContain('海面パス計測')
  })

  it.each([
    ['graphics', 'ドローコール'],
    ['client', 'フレームペーシング'],
    ['techart', '制作パイプライン'],
  ] as const)('keeps %s coaching separate from spoken drafts', (role, focus) => {
    const { pitch1Min, pitch3Min, items, roleCoaching } = buildInterviewWalkthrough(makeArtifact(), role)
    expect(roleCoaching).toContain(focus)
    expect(roleCoaching).toContain('説得力が高まります')
    for (const draft of [pitch1Min, pitch3Min, ...items.map((item) => item.answerDraft)]) {
      expect(draft).not.toContain('説得力が高まります')
    }
  })

  it('preserves a final ASCII period without adding Japanese punctuation', () => {
    const { pitch1Min, pitch3Min, items } = buildInterviewWalkthrough(makeArtifact({ summary: 'done.' }), 'client')
    for (const draft of [pitch1Min, pitch3Min, items[0].answerDraft]) {
      expect(draft).toContain('done.')
      expect(draft).not.toContain('.。')
    }
  })

  it('shows each sample metric once with benchmark provenance in every draft', () => {
    const { pitch1Min, pitch3Min, items } = buildInterviewWalkthrough(SAMPLE_ARTIFACTS[0], 'graphics', SAMPLE_BENCHMARKS)
    const source = `${benchmarkSourceLabels.simulation} / quest-3`
    for (const draft of [pitch1Min, pitch3Min, items[1].answerDraft]) {
      expect(draft.match(/GPU p95 \(ms\):/g)).toHaveLength(1)
      expect(draft.match(/Draw calls:/g)).toHaveLength(1)
      expect(draft).toContain(`GPU p95 (ms): 14.2 → 8.9（-5.3、-37.3%、${source}）`)
      expect(draft).toContain(`Draw calls: 168 → 115（-53、-31.5%、${source}）`)
    }
  })

  it('merges repeated one-sided metrics while keeping distinct benchmark sources', () => {
    const metrics = { beforeMetrics: { latency: 5 }, afterMetrics: { FPS: 90 } }
    const artifact = makeArtifact({ ...metrics, benchmarkIds: ['bench-1', 'bench-2', 'bench-3'] })
    const { pitch1Min } = buildInterviewWalkthrough(artifact, 'graphics', [
      makeBenchmark(metrics),
      makeBenchmark({ ...metrics, id: 'bench-2' }),
      makeBenchmark({ ...metrics, id: 'bench-3', source: 'native' }),
    ])
    expect(pitch1Min.match(/latency:/g)).toHaveLength(2)
    expect(pitch1Min.match(/FPS:/g)).toHaveLength(2)
    for (const source of [benchmarkSourceLabels.simulation, benchmarkSourceLabels.native]) {
      expect(pitch1Min).toContain(`latency: 5（Before のみ、${source} / quest-3）`)
      expect(pitch1Min).toContain(`FPS: 90（After のみ、${source} / quest-3）`)
    }
  })

  it('keeps a Before-only metric ahead of a pair when a benchmark supplies its source', () => {
    const artifact = makeArtifact({ beforeMetrics: { A: 1, B: 2 }, afterMetrics: { B: 3 } })
    const benchmark = makeBenchmark({ beforeMetrics: { A: 1 }, afterMetrics: {} })
    const { pitch1Min, pitch3Min, items } = buildInterviewWalkthrough(artifact, 'graphics', [benchmark])

    for (const draft of [pitch1Min, pitch3Min, items[1].answerDraft]) {
      expect(draft).toContain(`A: 1（Before のみ、${benchmarkSourceLabels.simulation} / quest-3） / B: 2 → 3`)
    }
  })

  it('deduplicates linked benchmark metrics across dash variants of a headset ID', () => {
    const artifact = makeArtifact({ beforeMetrics: {}, afterMetrics: {}, benchmarkIds: ['bench-1', 'bench-2'] })
    const benchmark = makeBenchmark({ headsetId: 'quest\u20143', beforeMetrics: {}, afterMetrics: { GPU: 8 } })
    const { pitch1Min, pitch3Min, items } = buildInterviewWalkthrough(artifact, 'graphics', [
      benchmark,
      { ...benchmark, id: 'bench-2', headsetId: 'quest-3' },
    ])

    for (const draft of [pitch1Min, pitch3Min, items[1].answerDraft]) {
      expect(draft.match(/GPU:/g)).toHaveLength(1)
      expect(draft).toContain(`GPU: 8（After のみ、${benchmarkSourceLabels.simulation} / quest-3）`)
    }
  })

  it('distinguishes After-only values that round to the same two decimals', () => {
    const artifact = makeArtifact({ beforeMetrics: {}, afterMetrics: { GPU: 8.901 } })
    const benchmark = makeBenchmark({ beforeMetrics: {}, afterMetrics: { GPU: 8.902 } })
    const { pitch1Min, pitch3Min, items } = buildInterviewWalkthrough(artifact, 'graphics', [benchmark])

    for (const draft of [pitch1Min, pitch3Min, items[1].answerDraft]) {
      expect(draft).toContain('GPU: 8.901（After のみ）')
      expect(draft).toContain(`GPU: 8.902（After のみ、${benchmarkSourceLabels.simulation} / quest-3）`)
    }
  })

  it('uses shared precision for dash variants of an After-only metric label', () => {
    const artifact = makeArtifact({ beforeMetrics: {}, afterMetrics: { 'GPU\u2014ms': 8.901, 'GPU-ms': 8.902 } })
    const { pitch1Min, pitch3Min, items } = buildInterviewWalkthrough(artifact, 'graphics')

    for (const draft of [pitch1Min, pitch3Min, items[1].answerDraft]) {
      expect(draft).toContain('GPU-ms: 8.901（After のみ） / GPU-ms: 8.902（After のみ）')
    }
  })

  it('pairs Before and After metric labels that differ only by a dash variant', () => {
    const artifact = makeArtifact({ beforeMetrics: { 'GPU\u2014ms': 10 }, afterMetrics: { 'GPU-ms': 8 } })
    const { pitch1Min, pitch3Min, items, missingPrompts } = buildInterviewWalkthrough(artifact, 'graphics')

    for (const draft of [pitch1Min, pitch3Min, items[1].answerDraft]) {
      expect(draft).toContain('GPU-ms: 10 → 8（-2、-20.0%）')
    }
    expect(missingPrompts.join('\n')).not.toContain('Before / After')
  })

  it('pairs equal Before values across dash variants with a single After value', () => {
    const artifact = makeArtifact({
      beforeMetrics: { 'GPU-ms': 10, 'GPU\u2014ms': 10 },
      afterMetrics: { 'GPU\u2015ms': 8 },
    })
    const { pitch1Min, pitch3Min, items, missingPrompts } = buildInterviewWalkthrough(artifact, 'graphics')

    for (const draft of [pitch1Min, pitch3Min, items[1].answerDraft]) {
      expect(draft).toContain('GPU-ms: 10 → 8（-2、-20.0%）')
      expect(draft.match(/GPU-ms:/g)).toHaveLength(1)
    }
    expect(missingPrompts.join('\n')).not.toContain('Before / After')
  })

  it('ignores non-finite dash variants when pairing finite metric values', () => {
    const artifact = makeArtifact({
      beforeMetrics: { 'GPU\u2014ms': NaN, 'GPU-ms': 10 },
      afterMetrics: { 'GPU\u2015ms': 8, 'GPU-ms': Infinity },
    })
    const { pitch1Min, missingPrompts } = buildInterviewWalkthrough(artifact, 'graphics')

    expect(pitch1Min).toContain('GPU-ms: 10 → 8（-2、-20.0%）')
    expect(pitch1Min.match(/GPU-ms:/g)).toHaveLength(1)
    expect(missingPrompts.join('\n')).not.toContain('Before / After')
  })

  it.each([
    { 'GPU-ms': 1, 'GPU\u2014ms': 1, 'GPU\u2015ms': 2 },
    { 'GPU\u2014ms': 1, 'GPU-ms': 1, 'GPU\u2015ms': 2 },
  ])('deduplicates equal Before values while preserving the shared raw key (%j)', (beforeMetrics) => {
    const artifact = makeArtifact({ beforeMetrics, afterMetrics: { 'GPU-ms': 3 } })
    const { pitch1Min, pitch3Min, items } = buildInterviewWalkthrough(artifact, 'graphics')

    for (const draft of [pitch1Min, pitch3Min, items[1].answerDraft]) {
      expect(draft).toContain('GPU-ms: 1 → 3（+2、+200.0%）')
      expect(draft).toContain('GPU-ms: 2（Before のみ）')
      expect(draft).not.toContain('GPU-ms: 1（Before のみ）')
    }
  })

  it('deduplicates identical After-only values across dash variants of a label', () => {
    const artifact = makeArtifact({ beforeMetrics: {}, afterMetrics: { 'GPU\u2014ms': 8, 'GPU-ms': 8 } })
    const { pitch1Min, pitch3Min, items } = buildInterviewWalkthrough(artifact, 'graphics')

    for (const draft of [pitch1Min, pitch3Min, items[1].answerDraft]) {
      expect(draft.match(/GPU-ms: 8（After のみ）/g)).toHaveLength(1)
    }
  })

  it('keeps metrics from linked benchmarks in encounter order across sources', () => {
    const artifact = makeArtifact({ beforeMetrics: {}, afterMetrics: {}, benchmarkIds: ['bench-1', 'bench-2'] })
    const { pitch1Min, pitch3Min, items } = buildInterviewWalkthrough(artifact, 'graphics', [
      makeBenchmark({ beforeMetrics: {}, afterMetrics: { A: 1, B: 2 } }),
      makeBenchmark({ id: 'bench-2', source: 'native', beforeMetrics: {}, afterMetrics: { A: 1 } }),
    ])
    const expected = [
      `A: 1（After のみ、${benchmarkSourceLabels.simulation} / quest-3）`,
      `B: 2（After のみ、${benchmarkSourceLabels.simulation} / quest-3）`,
      `A: 1（After のみ、${benchmarkSourceLabels.native} / quest-3）`,
    ].join(' / ')

    for (const draft of [pitch1Min, pitch3Min, items[1].answerDraft]) {
      expect(draft).toContain(expected)
    }
  })

  it('uses enough precision for a pair to agree with its displayed delta', () => {
    const artifact = makeArtifact({ beforeMetrics: { GPU: 0.014 }, afterMetrics: { GPU: 0.016 } })
    const { pitch1Min, pitch3Min, items } = buildInterviewWalkthrough(artifact, 'graphics')

    for (const draft of [pitch1Min, pitch3Min, items[1].answerDraft]) {
      expect(draft).toContain('GPU: 0.014 → 0.016（+0.002、+14.3%）')
    }
  })

  it.each([
    [1.004e-10, 1.006e-10, 'GPU: 1.004e-10 → 1.006e-10（+2e-13、+0.2%）'],
    [0.014, 0.024, 'GPU: 0.014 → 0.024（+0.01、+71.4%）'],
    [1000000000004, 1000000000006, 'GPU: 1000000000004 → 1000000000006（+2、+<0.1%）'],
  ])('preserves the precision of %s → %s in the metric comparison', (before, after, expected) => {
    const artifact = makeArtifact({ beforeMetrics: { GPU: before }, afterMetrics: { GPU: after } })
    const { pitch1Min, pitch3Min, items } = buildInterviewWalkthrough(artifact, 'graphics')

    for (const draft of [pitch1Min, pitch3Min, items[1].answerDraft]) {
      expect(draft).toContain(expected)
    }
  })

  it('preserves distinct readings that collide at twelve significant digits', () => {
    const artifact = makeArtifact({ beforeMetrics: { GPU: 1 + 1e-13 }, afterMetrics: { GPU: 1 + 2e-13 } })
    const { pitch1Min } = buildInterviewWalkthrough(artifact, 'graphics')

    expect(pitch1Min).toContain('GPU: 1.0000000000001 → 1.0000000000002（')
  })

  it('falls back to raw values for pairs still indistinguishable at six decimals', () => {
    const artifact = makeArtifact({ beforeMetrics: { GPU: 10 }, afterMetrics: { GPU: 8.9000001 } })
    const benchmark = makeBenchmark({ beforeMetrics: { GPU: 10 }, afterMetrics: { GPU: 8.9000002 } })
    const { pitch1Min } = buildInterviewWalkthrough(artifact, 'graphics', [benchmark])

    expect(pitch1Min).toContain('GPU: 10 → 8.9000001（')
    expect(pitch1Min).toContain('GPU: 10 → 8.9000002（')
  })

  it('keeps the source and headset on linked benchmark metrics in every draft', () => {
    const artifact = makeArtifact({ targetHeadset: 'Quest 3' })
    const benchmark = makeBenchmark({
      headsetId: 'Quest 2',
      source: 'simulation',
      beforeMetrics: { FPS: 45 },
      afterMetrics: { FPS: 90 },
    })
    const unlinked = makeBenchmark({ ...benchmark, id: 'unlinked', headsetId: 'Quest Pro' })
    const { pitch1Min, pitch3Min, items } = buildInterviewWalkthrough(artifact, 'graphics', [benchmark, unlinked])

    for (const draft of [pitch1Min, pitch3Min, items[1].answerDraft]) {
      expect(draft).toContain('FPS: 72 → 90（+18、+25.0%）')
      expect(draft).toContain(`FPS: 45 → 90（+45、+100.0%、${benchmarkSourceLabels.simulation} / Quest 2）`)
      expect(draft).not.toContain('Quest Pro')
    }
  })

  it('includes a LabView After measurement with provenance while prompting for a comparison', () => {
    const artifact = makeArtifact({ beforeMetrics: {}, afterMetrics: {} })
    const benchmark = makeBenchmark({
      source: 'simulation',
      headsetId: 'quest-3',
      beforeMetrics: {},
      afterMetrics: { 'GPU 時間 ms': 8.9 },
    })
    const { pitch1Min, pitch3Min, items, missingPrompts } = buildInterviewWalkthrough(artifact, 'graphics', [benchmark])

    for (const draft of [pitch1Min, pitch3Min, items[1].answerDraft]) {
      expect(draft).toContain(`GPU 時間 ms: 8.9（After のみ、${benchmarkSourceLabels.simulation} / quest-3）`)
      expect(draft).not.toContain('未登録')
    }
    expect(missingPrompts.join('')).toContain('Before / After')
  })

  it('keeps finite Before measurements on the artifact and skips non-finite values', () => {
    const artifact = makeArtifact({
      beforeMetrics: { FPS: 72, invalidA: NaN, invalidB: Infinity, invalidC: -Infinity },
      afterMetrics: {},
    })
    const { pitch1Min, pitch3Min, items, missingPrompts } = buildInterviewWalkthrough(artifact, 'client')

    for (const draft of [pitch1Min, pitch3Min, items[1].answerDraft]) {
      expect(draft).toContain('FPS: 72（Before のみ）')
      expect(draft).not.toMatch(/invalid|NaN|Infinity|未登録/)
    }
    expect(missingPrompts.join('')).toContain('Before / After')
  })

  it('tailors role-specific deep-dive questions for client and techart', () => {
    const artifact = makeArtifact()
    const graphics = buildInterviewWalkthrough(artifact, 'graphics')
    const client = buildInterviewWalkthrough(artifact, 'client')
    const techart = buildInterviewWalkthrough(artifact, 'techart')

    const graphicsText = graphics.items.slice(3).flatMap((item) => [item.question, item.answerDraft, item.followUp]).join('\n')
    const clientText = client.items.slice(3).flatMap((item) => [item.question, item.answerDraft, item.followUp]).join('\n')
    const techartText = techart.items.slice(3).flatMap((item) => [item.question, item.answerDraft, item.followUp]).join('\n')

    expect(client.roleLabel).toBe('クライアント')
    expect(clientText).toMatch(/フレームペーシング|frame pacing/i)
    expect(clientText).toMatch(/OpenXR/i)
    expect(clientText).toMatch(/入力|input/i)
    expect(clientText).toMatch(/ライフサイクル|lifecycle/i)

    expect(techart.roleLabel).toBe('テクニカルアート')
    expect(techartText).toMatch(/パイプライン|pipeline/i)
    expect(techartText).toMatch(/自動化|automation/i)
    expect(techartText).toContain('VRAM')
    expect(techartText).toContain('VRChat')

    expect(graphics.items[3].question).not.toBe(client.items[3].question)
    expect(graphics.items[3].question).not.toBe(techart.items[3].question)
    expect(client.items[3].question).not.toBe(techart.items[3].question)
  })

  it('treats techart automation as a talking point when the work was manual', () => {
    const artifact = makeArtifact({ starApproach: '手作業のみ。自動化は未実施' })
    const walkthrough = buildInterviewWalkthrough(artifact, 'techart')
    const drafts = walkthrough.items
      .filter((item) => item.category === '職種別深掘り')
      .map((item) => item.answerDraft)

    expect(drafts.join('\n')).toContain(artifact.starApproach)
    expect(walkthrough.pitch3Min).toContain(artifact.starApproach)
    for (const text of [...drafts, walkthrough.pitch3Min]) {
      expect(text).not.toMatch(/自動化.*(?:再現可能にし|手順に残し|実装した|実施した)/)
    }
    expect(walkthrough.roleCoaching).toContain('設計判断の根拠')
    expect(walkthrough.roleCoaching).toContain('未実施の理由')
  })

  it('populates missingPrompts for sparse artifacts without inventing numbers', () => {
    const sparse = makeArtifact({
      summary: '',
      designIntent: '',
      selfMadeScope: '',
      externalAssets: '',
      beforeMetrics: {},
      afterMetrics: {},
      starProblem: '',
      starApproach: '',
      starResult: '',
      starLearning: '',
      tags: [],
      reproduction: [],
      benchmarkIds: [],
    })
    const walkthrough = buildInterviewWalkthrough(sparse, 'client')
    expect(walkthrough.missingPrompts.length).toBeGreaterThanOrEqual(5)
    const prompts = walkthrough.missingPrompts.join('\n')
    expect(prompts).toContain('課題')
    expect(prompts).toContain('数値結果')
    expect(prompts).toContain('自作範囲')
    expect(prompts).toContain('設計意図')
    expect(prompts).toContain('Before / After')
    expect(walkthrough.items[1].answerDraft).toContain('未登録')
    expect(JSON.stringify(walkthrough)).not.toMatch(/NaN|Infinity/)
  })

  it('handles non-finite and overflowed metrics safely', () => {
    const artifact = makeArtifact({
      beforeMetrics: { FPS: -1e308, latency: Number.NaN, bad: 3 },
      afterMetrics: { FPS: 1e308, latency: 5, bad: Number.POSITIVE_INFINITY },
      benchmarkIds: [],
    })
    const walkthrough = buildInterviewWalkthrough(artifact, 'graphics')
    const serialized = JSON.stringify(walkthrough)
    expect(serialized).not.toMatch(/NaN|Infinity/)
    expect(walkthrough.items[1].answerDraft).toContain('FPS')
    expect(walkthrough.items[1].answerDraft).toContain('計測外')
    expect(walkthrough.items[1].answerDraft).not.toContain('latency')
    expect(walkthrough.items[1].answerDraft).not.toContain('bad:')
    expect(walkthrough.missingPrompts).toEqual([])
  })
})

describe('buildInterviewQaMarkdown', () => {
  it('renders clean Japanese sections and strips em-dash characters', () => {
    const artifact = makeArtifact({
      title: '海面\u2014最適化',
      summary: '透過\u2014フォグを改善した。',
    })
    const walkthrough = buildInterviewWalkthrough(artifact, 'graphics', [makeBenchmark()])
    const markdown = buildInterviewQaMarkdown(artifact, walkthrough)

    expect(markdown).toContain('海面\\-最適化')
    expect(markdown).toContain('グラフィックス')
    expect(markdown).toContain('## 1 分ピッチ')
    expect(markdown).toContain('## 3 分ウォークスルー')
    expect(markdown).toContain('## 想定 Q&A')
    for (const item of walkthrough.items) {
      expect(markdown).toContain(markdownText(item.question))
      expect(markdown).toContain(markdownText(item.intent))
      expect(markdown).toContain(markdownText(item.answerDraft))
      expect(markdown).toContain(markdownText(item.followUp))
    }
    expect(markdown).not.toContain('\u2014')
    expect(markdown).not.toContain('\u2015')
  })

  it('escapes HTML-like text while preserving Markdown structure', () => {
    const artifact = makeArtifact({
      title: 'List<T>',
      category: 'category<U>',
      targetHeadset: 'headset<V>',
      starProblem: 'pitch<W>',
    })
    const walkthrough = buildInterviewWalkthrough(artifact, 'graphics')
    const markdown = buildInterviewQaMarkdown(artifact, {
      ...walkthrough,
      roleCoaching: 'coaching<T>',
      items: [{
        ...walkthrough.items[0],
        question: 'question<X>',
        intent: 'intent<Y>',
        answerDraft: 'draft<Z>',
        followUp: 'follow-up<T>',
      }],
      missingPrompts: ['missing<U>'],
    })

    expect(markdown).toContain('# List&lt;T&gt; 面接 Q&A・技術解説')
    expect(markdown).toContain('- カテゴリ: category&lt;U&gt;')
    expect(markdown).toContain('- 対象機種: headset&lt;V&gt;')
    expect(markdown).toContain('## 1 分ピッチ\n\nList&lt;T&gt;')
    expect(markdown).toContain('## 3 分ウォークスルー\n\n【課題】pitch&lt;W&gt;。\n\n【設計意図】')
    expect(markdown).toContain('## 職種別の補足ポイント\n\ncoaching&lt;T&gt;')
    expect(markdown).toContain('### Q1. question&lt;X&gt;')
    expect(markdown).toContain('- 面接官の意図: intent&lt;Y&gt;')
    expect(markdown).toContain('**回答ドラフト**\n\ndraft&lt;Z&gt;')
    expect(markdown).toContain('**深掘り質問**: follow\\-up&lt;T&gt;')
    expect(markdown).toContain('- missing&lt;U&gt;')
    expect(markdown).not.toMatch(/<[T-Z]>/)
  })

  it('includes missingPrompts when present', () => {
    const artifact = makeArtifact({
      designIntent: '',
      selfMadeScope: '',
      starProblem: '',
      starResult: '',
      beforeMetrics: {},
      afterMetrics: {},
      benchmarkIds: [],
    })
    const walkthrough = buildInterviewWalkthrough(artifact, 'techart')
    const markdown = buildInterviewQaMarkdown(artifact, walkthrough)
    expect(markdown).toContain('## 補完が必要な項目')
    for (const prompt of walkthrough.missingPrompts) expect(markdown).toContain(prompt)
  })
})

describe('InterviewQaPanel', () => {
  it('renders role and view controls, actions, and the initial role walkthrough', () => {
    const artifact = makeArtifact()
    const html = renderToStaticMarkup(createElement(InterviewQaPanel, {
      artifact,
      theme: 'graphics',
      benchmarks: [makeBenchmark()],
    }))
    expect(html).toContain('role="group" aria-label="職種別の深掘り視点"')
    expect(html).toContain('role="group" aria-label="面接資料の表示切替"')
    expect(html).toContain('aria-pressed="true"')
    for (const label of ['グラフィックス', 'クライアント', 'テクニカルアート', '想定 Q&amp;A', '口頭ピッチ (1分 / 3分)']) {
      expect(html).toContain(label)
    }
    for (const label of ['Markdown をコピー', '.md を書き出し', 'AI で回答を磨く']) {
      expect(html).toContain(label)
    }
    expect(html).toContain('職種別の補足ポイント')
    expect(html).toContain(buildInterviewWalkthrough(artifact, 'graphics').roleCoaching)
    expect(html).toContain('GPU 時間とシェーダー')
    expect(html).not.toContain('\u2014')
  })

  it('shows the missingPrompts warning box for sparse artifacts', () => {
    const artifact = makeArtifact({
      designIntent: '',
      selfMadeScope: '',
      starProblem: '',
      starResult: '',
      beforeMetrics: {},
      afterMetrics: {},
      benchmarkIds: [],
    })
    const html = renderToStaticMarkup(createElement(InterviewQaPanel, {
      artifact,
      theme: 'client',
      benchmarks: [],
    }))
    expect(html).toContain('text-warning')
    expect(html).toContain('入力が足りない項目があります')
    expect(html).toContain('Before / After の計測値を登録してください。')
  })
})
