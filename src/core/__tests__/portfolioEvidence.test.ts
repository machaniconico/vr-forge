import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { summarizeMetricDeltas } from '../portfolioEvidence'
import type { Benchmark, Snapshot } from '../portfolioBuilder'
import { CompareImages, MetricDeltaSummary } from '@/features/portfolio/CaseEvidence'

const snapshot = (alt: string, pngBase64 = 'data:image/png;base64,AAAA'): Snapshot => ({
  id: alt,
  pngBase64,
  sceneId: 'scene',
  params: {},
  headsetId: 'quest-3',
  capturedAt: '2026-01-01T00:00:00.000Z',
  width: 800,
  height: 450,
  includeOverlay: false,
  alt,
})

describe('summarizeMetricDeltas', () => {
  it('reports signed changes and direction for each paired metric', () => {
    const rows = summarizeMetricDeltas({ FPS: 72, latency: 8, count: 3 }, { FPS: 90, latency: 6, count: 3 })
    expect(rows).toEqual([
      { label: 'FPS', before: 72, after: 90, delta: 18, percentChange: 25, direction: 'up' },
      { label: 'latency', before: 8, after: 6, delta: -2, percentChange: -25, direction: 'down' },
      { label: 'count', before: 3, after: 3, delta: 0, percentChange: 0, direction: 'unchanged' },
    ])
  })

  it.each([
    [0, 10, 10, null, 'up'],
    [0, 0, 0, null, 'unchanged'],
    [0.1 + 0.2, 0.3, 0, 0, 'unchanged'],
    [1e-10, 2e-10, 1e-10, 100, 'up'],
    [1e-308, 90, 90, null, 'up'],
    [-1e308, 1e308, null, null, 'up'],
    [1e308, -1e308, null, null, 'down'],
  ] as const)('handles %s → %s', (before, after, delta, percentChange, direction) => {
    expect(summarizeMetricDeltas({ value: before }, { value: after })).toEqual([
      { label: 'value', before, after, delta, percentChange, direction },
    ])
  })

  it('skips non-finite and missing sides', () => {
    const rows = summarizeMetricDeltas(
      { FPS: NaN, latency: 5, VRAM: 800, beforeOnly: 1 },
      { FPS: 90, latency: 4, VRAM: Infinity, afterOnly: 2 },
    )
    expect(rows.map(({ label }) => label)).toEqual(['latency'])
  })
})

describe('formatMetricNumber in table cells', () => {
  it('preserves small before, after and delta values', () => {
    const html = renderToStaticMarkup(createElement(MetricDeltaSummary, {
      before: { 'GPU ms': 0.004, FPS: 1e-10 },
      after: { 'GPU ms': 0.001, FPS: 2e-10 },
    }))
    for (const value of ['0.004', '0.001', '1e-10', '2e-10']) expect(html).toContain(`>${value}</td>`)
    expect(html).toContain('>-0.003 (')
    expect(html).toContain('>+1e-10 (')
  })
})

describe('CompareImages', () => {
  it('shows After on the left and Before on the right with presets outside the slider label', () => {
    const html = renderToStaticMarkup(createElement(CompareImages, {
      before: snapshot('Before shot'),
      after: snapshot('After shot'),
      swap: () => {},
    }))
    expect(html).toContain('aria-label="比較モード"')
    expect(html).toContain('スライダー比較')
    expect(html).toContain('並べて比較')
    expect(html).toContain('<span>After: After shot</span><span>Before: Before shot</span>')
    expect(html).toContain('aria-label="Before: Before shot、After: After shot"')
    expect(html).toMatch(/<label for="([^"]+)" class="spread">After の表示範囲 .*<\/label><div class="row"><input id="\1" class="flex-1 min-w-0" type="range".*role="group" aria-label="表示範囲のプリセット"/)
    for (const preset of ['0%', '50%', '100%']) expect(html).toContain(preset)
  })
})

describe('MetricDeltaSummary', () => {
  it.each([
    { label: 'x', before: 1.001, after: 1.004 },
    { label: 'y', before: 16.667, after: 16.671 },
  ])('distinguishes $before from $after when both round to the same hundredth', ({ label, before, after }) => {
    const html = renderToStaticMarkup(createElement(MetricDeltaSummary, {
      before: { [label]: before },
      after: { [label]: after },
    }))
    expect(html).toContain(`>${before}</td>`)
    expect(html).toContain(`>${after}</td>`)
  })

  it('links the caption to a four-column table of factual changes', () => {
    const before: Benchmark['beforeMetrics'] = { FPS: 72, latency: 8, count: 0.1 + 0.2 }
    const after: Benchmark['afterMetrics'] = { FPS: 90, latency: 10, count: 0.3 }
    const html = renderToStaticMarkup(createElement(MetricDeltaSummary, { before, after }))
    expect(html).toMatch(/<figcaption id="([^"]+)">指標の Before \/ After 差分<\/figcaption>.*<table aria-labelledby="\1"/)
    const headers = Array.from(html.matchAll(/<th scope="col"[^>]*>([^<]+)<\/th>/g), match => match[1])
    expect(headers).toEqual(['指標', 'Before', 'After', '変化'])
    expect(html.match(/<td\b/g)).toHaveLength(9)
    expect(html).toContain('>+18 (+25.0%)</td>')
    expect(html).toContain('>0 (0.0%)</td>')
    expect(html).not.toMatch(/改善|悪化|判定|変化なし/)
  })

  it('shows the direction of tiny changes without rounding to signed zero', () => {
    const html = renderToStaticMarkup(createElement(MetricDeltaSummary, {
      before: { FPS: 10000, PPD: 10000, Hz: 10000 },
      after: { FPS: 10001, PPD: 9999, Hz: 10005 },
    }))
    expect(html).toContain('>+1 (+&lt;0.1%)</td>')
    expect(html).toContain('>-1 (-&lt;0.1%)</td>')
    expect(html).not.toContain('-0.0%')
    expect(html).toContain('>+5 (+0.1%)</td>')
  })

  it('marks overflowed deltas and omits unavailable percentages', () => {
    const html = renderToStaticMarkup(createElement(MetricDeltaSummary, {
      before: { FPS: -1e308, count: 1e-308, latency: 0 },
      after: { FPS: 1e308, count: 90, latency: 5 },
    }))
    expect(html).toContain('>計測外</td>')
    expect(html).toContain('>+90</td>')
    expect(html).toContain('>+5</td>')
    expect(html).not.toMatch(/Infinity|NaN|%/)
  })

  it('renders nothing without paired metrics', () => {
    expect(renderToStaticMarkup(createElement(MetricDeltaSummary, { before: {}, after: {} }))).toBe('')
  })
})
