import { expect, it } from 'vitest'
import { buildGithubPortfolioBundle, buildInterviewSummaryMarkdown, buildStandalonePortfolioHtml,
  type PortfolioInput } from '../portfolioBuilder'
import { calculateReadiness } from '../readiness'
import { formatTimestamp, errorMessage } from '../display'
import { snapshotTitle } from '../snapshots'

it('renders incomplete artifacts in all export formats and readiness', () => {
  const data = {
    profile: {}, artifacts: [{ id: 'a' }, { code: 4, title: null, benchmarkIds: {}, snapshotIds: 7 }],
    snapshots: [{ id: 's' }], benchmarks: [{ id: 'b', category: 'gpu' }],
  } as unknown as PortfolioInput
  expect(buildStandalonePortfolioHtml(data)).toContain('<h3>無題</h3>')
  expect(buildInterviewSummaryMarkdown(data)).toContain('## 無題')
  expect(buildGithubPortfolioBundle(data).map((f) => f.relativePath)).toContain('reports/artifact-a.md')
  const result = calculateReadiness({ ...data, completedLessonIds: [], quizAnswers: {}, drillAnswers: {} })
  expect(result.checklist.every((item) => !item.complete)).toBe(true)
})

it('uses local capture time and a safe fallback on malformed dates', () => {
  expect(formatTimestamp(new Date(2026, 11, 13, 8, 13).toISOString())).toBe('2026-12-13 08:13')
  for (const value of [undefined, '', 'invalid', '9999999999999999']) expect(formatTimestamp(value)).toBe('日時不明')
  expect(snapshotTitle({ sceneId: 'stereo', capturedAt: 'invalid' } as Parameters<typeof snapshotTitle>[0]))
    .toBe('Stereo Frustum 日時不明')
  expect(errorMessage(new SyntaxError('Unexpected token'))).toBe('JSON の形式が正しくありません。')
})
