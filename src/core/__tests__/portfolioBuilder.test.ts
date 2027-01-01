import { createHash } from 'node:crypto'
import { expect, it } from 'vitest'
import { buildStandalonePortfolioHtml, buildGithubPortfolioBundle, buildInterviewSummaryMarkdown,
  type PortfolioInput } from '../portfolioBuilder'
import { escapeHtml } from '../content'
import { buildInterviewWalkthrough } from '../portfolioInterviewQa'
import { SAMPLE_ARTIFACT } from '../../data/samplePortfolio'

const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a5i0AAAAASUVORK5CYII='
const input: PortfolioInput = {
  profile: { name: '<script>alert(1)</script>\u2014作者', targetRole: 'XR エンジニア', focus: 'VR', bio: '開発\u2015検証',
    githubUrl: 'https://github.com/forge', zennUrl: 'https://zenn.dev/forge', xUrl: 'javascript:alert(1)',
    setupSteps: 'Unity 6 で開く\n対象機種で計測', knownLimitations: '実機は Quest のみ' },
  artifacts: [{ ...SAMPLE_ARTIFACT, id: '../con', title: '<img onerror=alert(1)>', demoVideoUrl: 'javascript:alert(2)',
    summary: '& < > " \'', code: '</code><script>malicious()</script>\u2015\n```\ntext', isSample: false,
    snapshotIds: ['shot', 'bad'], benchmarkIds: ['runner'], beforeMetrics: { 'GPU p95 | ms': 14, '未計測': NaN },
    afterMetrics: { 'GPU p95 | ms': 10 } }],
  snapshots: [
    { id: 'shot', sceneId: 'gpu', params: { overdraw: 4 }, headsetId: 'quest-3', capturedAt: '2026-01-01',
      width: 1, height: 1, includeOverlay: true, alt: '計器 " onload="x\u2014', pngBase64: `data:image/png;base64,${png}` },
    { id: 'bad', sceneId: 'gpu', params: {}, headsetId: 'quest-3', capturedAt: '',
      width: 1, height: 1, includeOverlay: false, alt: 'bad', pngBase64: 'data:image/svg+xml;base64,PHN2Zz4=' },
  ],
  benchmarks: [{ id: 'runner', title: 'Quest GPU', category: 'gpu', headsetId: 'quest-3',
    createdAt: '2026-01-01', beforeMetrics: { p95: 14 }, afterMetrics: { p95: 10 }, notes: '同一経路\u201410分' }],
  skills: [{ trackId: 'optics', score: 90 }, { trackId: 'ux', score: Infinity }],
}

it('escapes HTML, filters URLs and embeds print layout, radar and PNG offline', () => {
  const html = buildStandalonePortfolioHtml(input)
  expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;-作者')
  expect(html).toContain('&amp; &lt; &gt; &quot; &#39;')
  expect(html).toContain('&lt;/code&gt;&lt;script&gt;')
  expect(html).toContain('alt="計器 &quot; onload=&quot;x-"')
  expect(html).not.toMatch(/<script|javascript:|image\/svg\+xml|https?:\/\/[^"]+\.css|NaN|Infinity/)
  for (const content of ['<svg', '光学 90', 'VR UX 0', '@media print', 'Before', 'After', '自作範囲',
    '外部アセット', '<td>14</td><td>10</td>', `data:image/png;base64,${png}`, 'Quest GPU']) expect(html).toContain(content)
})

it('adds delta and percent columns to HTML and Markdown metrics tables', () => {
  const metricsInput: PortfolioInput = {
    ...input,
    artifacts: [{
      ...input.artifacts[0],
      benchmarkIds: [],
      beforeMetrics: { 'GPU ms': 14, FPS: 60, 'Before only': 5, Overflow: -1e308 },
      afterMetrics: { 'GPU ms': 10, FPS: 60, Overflow: 1e308 },
    }],
    snapshots: [],
    benchmarks: [],
  }
  const html = buildStandalonePortfolioHtml(metricsInput)
  expect(html).toContain('<th scope="col">指標</th><th scope="col">Before</th><th scope="col">After</th><th scope="col">変化</th>')
  expect(html).toContain('<td>14</td><td>10</td><td>-4 (-28.6%)</td>')
  expect(html).toContain('<td>60</td><td>60</td><td>変化なし (0.0%)</td>')
  expect(html).toContain('<td>5</td><td>-</td><td>-</td>')
  expect(html).toContain('<td>計測外</td>')
  expect(html).not.toMatch(/NaN|Infinity/)

  const markdown = buildInterviewSummaryMarkdown(metricsInput)
  expect(markdown).toContain('| 指標 | Before | After | 変化 |')
  expect(markdown).toContain('| GPU ms | 14 | 10 | -4 (-28.6%) |')
  expect(markdown).toContain('| FPS | 60 | 60 | 変化なし (0.0%) |')
  expect(markdown).toContain('| Before only | 5 | - | - |')
  expect(markdown).toContain('| Overflow | -1e+308 | 1e+308 | 計測外 |')
  expect(markdown).not.toMatch(/NaN|Infinity/)
})

it('renders side-by-side compare details and preserves the CSP script hash', () => {
  const shot = (id: string, alt: string) => ({
    id, sceneId: 'gpu', params: {}, headsetId: 'quest-3', capturedAt: '2026-01-01',
    width: 1, height: 1, includeOverlay: false, alt, pngBase64: `data:image/png;base64,${png}`,
  })
  const compareInput: PortfolioInput = {
    ...input,
    artifacts: [{ ...input.artifacts[0], snapshotIds: ['before-shot', 'after-shot'], benchmarkIds: [] }],
    snapshots: [shot('before-shot', 'Before alt'), shot('after-shot', 'After alt')],
    benchmarks: [],
  }
  const html = buildStandalonePortfolioHtml(compareInput)
  expect(html).toContain('<details class="compare-side-by-side"><summary>並べて比較（Before / After）</summary><div class="compare-grid">')
  expect(html).toContain('.compare-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr))')
  expect(html.split(`data:image/png;base64,${png}`).length - 1).toBeGreaterThanOrEqual(4)
  expect(html).not.toContain('.image-compare{display:none}')
  const script = html.match(/<script>([\s\S]+?)<\/script>/)?.[1]
  expect(script).toBeDefined()
  expect(html).toContain("script-src 'sha256-" + createHash('sha256').update(script!).digest('base64') + "'")
})

it('renders escaped interview Q&A details and reflects the selected theme', () => {
  const graphics = buildStandalonePortfolioHtml({ ...input, theme: 'graphics' })
  const client = buildStandalonePortfolioHtml({ ...input, theme: 'client' })
  const techart = buildStandalonePortfolioHtml({ ...input, theme: 'techart' })
  expect(graphics).toContain('<details class="interview-qa"><summary>面接 Q&A・技術解説</summary>')
  expect(graphics).toContain('1 分ピッチ')
  expect(graphics).toContain('職種別の補足ポイント')
  expect(graphics).toContain('想定 Q&A')
  expect(graphics.match(/class="interview-qa-item"/g)).toHaveLength(5)
  expect(graphics).not.toContain('<img onerror=alert(1)>')
  expect(graphics).not.toContain('<script>alert(1)</script>')
  expect(graphics).not.toContain('</code><script>malicious()</script>')

  const walkthrough = buildInterviewWalkthrough(input.artifacts[0], 'graphics', input.benchmarks ?? [])
  expect(graphics).toContain(escapeHtml(walkthrough.pitch1Min))
  expect(graphics).toContain(escapeHtml(walkthrough.roleCoaching))
  for (const item of walkthrough.items) {
    for (const text of [item.question, item.intent, item.answerDraft, item.followUp]) {
      expect(graphics).toContain(escapeHtml(text))
    }
  }
  expect(graphics).toContain('ドローコール')
  expect(client).toContain('フレームペーシング')
  expect(techart).toContain('制作パイプライン')
})

it('bundles INTERVIEW_QA.md with walkthrough Q&A and omits it without artifacts', () => {
  const files = buildGithubPortfolioBundle(input)
  const byPath = Object.fromEntries(files.map((file) => [file.relativePath, file]))
  const content = byPath['INTERVIEW_QA.md'].content
  expect(content).toContain('面接 Q&A・技術解説')
  expect(content).toContain('## 1 分ピッチ')
  expect(content).toContain('## 職種別の補足ポイント')
  expect(content).toContain('## 想定 Q&A')
  for (let index = 1; index <= 5; index += 1) expect(content).toContain(`### Q${index}.`)
  expect(content).not.toMatch(/[\u2014\u2015]/u)
  const readme = byPath['README.md'].content
  expect(readme).toMatch(/\[HTML ポートフォリオ\]\(index\.html\)\n\n\[面接 Q&A・技術解説\]\(INTERVIEW_QA\.md\)/)

  const emptyFiles = buildGithubPortfolioBundle({ ...input, artifacts: [] })
  expect(emptyFiles.map((file) => file.relativePath)).not.toContain('INTERVIEW_QA.md')
  expect(emptyFiles.find((file) => file.relativePath === 'README.md')?.content).not.toContain('INTERVIEW_QA.md')
})

it('exports interoperable paths, Markdown sections and binary PNG', () => {
  const files = buildGithubPortfolioBundle(input)
  const byPath = Object.fromEntries(files.map((file) => [file.relativePath, file]))
  expect(Object.keys(byPath)).toEqual(['README.md', 'index.html', 'INTERVIEW_QA.md', 'artifacts/vr-con.shader',
    'reports/artifact-vr-con.md', 'reports/runner.md', 'assets/shot.png'])
  expect(byPath['assets/shot.png']).toMatchObject({ content: png, isBase64: true })
  expect(byPath['index.html'].content).toBe(buildStandalonePortfolioHtml(input))
  for (const section of ['対応機種', '起動手順', '既知の制約', 'スキルマトリクス', 'Before', 'After']) expect(byPath['README.md'].content).toContain(section)
  expect(byPath['reports/artifact-vr-con.md'].content).toContain('../assets/shot.png')
  expect(byPath['reports/artifact-vr-con.md'].content).toContain('../reports/runner.md')
  const duplicate = buildGithubPortfolioBundle({ ...input, artifacts: [input.artifacts[0], { ...input.artifacts[0], id: 'CON' }] })
  expect(duplicate.map((file) => file.relativePath)).toContain('artifacts/vr-con-2.shader')
})

it('normalizes both codepoints in all portfolio formats and safely fences code in STAR Markdown', () => {
  const markdown = buildInterviewSummaryMarkdown(input)
  for (const label of ['課題', 'アプローチ', '数値結果', '学び']) expect(markdown).toContain(`### ${label}`)
  expect(markdown).toContain('````shader')
  expect(markdown).not.toContain('javascript:')
  expect(markdown).toContain('&lt;img onerror=alert(1)&gt;'.replace(/([=()])/g, '\\$1'))
  const outputs = [buildStandalonePortfolioHtml(input), markdown,
    ...buildGithubPortfolioBundle(input).flatMap((file) => [file.relativePath, file.content])]
  for (const output of outputs) expect(output).not.toMatch(/[\u2014\u2015]/u)
})

it('shows selection guidance only in an empty preview', () => {
  const empty = { ...input, artifacts: [] }
  const hint = '「マイ作品」で提出する作品にチェック'
  expect(buildStandalonePortfolioHtml(empty, { preview: true })).toContain(hint)
  expect(buildStandalonePortfolioHtml(empty)).not.toContain(hint)
  expect(buildStandalonePortfolioHtml(input, { preview: true })).not.toContain(hint)
})

it('renders unchanged zero-to-zero metrics without a percent suffix', () => {
  const zeroInput: PortfolioInput = {
    ...input,
    artifacts: [{ ...input.artifacts[0], benchmarkIds: [], beforeMetrics: { 'GPU ms': 0 }, afterMetrics: { 'GPU ms': 0 } }],
    snapshots: [],
    benchmarks: [],
  }
  const html = buildStandalonePortfolioHtml(zeroInput)
  expect(html).toContain('<td>0</td><td>0</td><td>変化なし</td>')
  expect(html).not.toContain('変化なし (0.0%)')
  const markdown = buildInterviewSummaryMarkdown(zeroInput)
  expect(markdown).toContain('| GPU ms | 0 | 0 | 変化なし |')
  expect(markdown).not.toContain('変化なし (0.0%)')
})

it('pairs dash-variant metric keys into one normalized row', () => {
  const dashInput: PortfolioInput = {
    ...input,
    artifacts: [{ ...input.artifacts[0], benchmarkIds: [], beforeMetrics: { 'GPU\u2014ms': 14 }, afterMetrics: { 'GPU-ms': 10 } }],
    snapshots: [],
    benchmarks: [],
  }
  const html = buildStandalonePortfolioHtml(dashInput)
  expect(html.match(/<th scope="row">GPU-ms<\/th>/g)).toHaveLength(1)
  expect(html).toContain('<th scope="row">GPU-ms</th><td>14</td><td>10</td><td>-4 (-28.6%)</td>')
  expect(html).not.toContain('GPU\u2014ms')
  const markdown = buildInterviewSummaryMarkdown(dashInput)
  expect(markdown.match(/\| GPU\\-ms \|/g)).toHaveLength(1)
  expect(markdown).toContain('| GPU\\-ms | 14 | 10 | -4 (-28.6%) |')
  expect(markdown).not.toContain('GPU\u2014ms')
})

it('pairs duplicate dash-variant metrics regardless of key order', () => {
  const dashInput: PortfolioInput = {
    ...input,
    artifacts: [{
      ...input.artifacts[0],
      benchmarkIds: [],
      beforeMetrics: { 'GPU-ms': 1, 'GPU\u2014ms': 1, 'GPU\u2015ms': 2 },
      afterMetrics: { 'GPU\u2014ms': 3, 'GPU-ms': 3, 'GPU\u2015ms': 4 },
    }],
    snapshots: [],
    benchmarks: [],
  }
  const html = buildStandalonePortfolioHtml(dashInput)
  expect(html.match(/<th scope="row">GPU-ms<\/th>/g)).toHaveLength(2)
  expect(html).toContain('<td>1</td><td>3</td><td>+2 (+200.0%)</td>')
  expect(html).toContain('<td>2</td><td>4</td><td>+2 (+100.0%)</td>')

  const markdown = buildInterviewSummaryMarkdown(dashInput)
  expect(markdown.match(/\| GPU\\-ms \|/g)).toHaveLength(2)
  expect(markdown).toContain('| GPU\\-ms | 1 | 3 | +2 (+200.0%) |')
  expect(markdown).toContain('| GPU\\-ms | 2 | 4 | +2 (+100.0%) |')
})
