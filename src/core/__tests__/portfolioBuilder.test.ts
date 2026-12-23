import { expect, it } from 'vitest'
import { buildStandalonePortfolioHtml, buildGithubPortfolioBundle, buildInterviewSummaryMarkdown,
  type PortfolioInput } from '../portfolioBuilder'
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

it('exports interoperable paths, Markdown sections and binary PNG', () => {
  const files = buildGithubPortfolioBundle(input)
  const byPath = Object.fromEntries(files.map((file) => [file.relativePath, file]))
  expect(Object.keys(byPath)).toEqual(['README.md', 'index.html', 'artifacts/vr-con.shader',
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
