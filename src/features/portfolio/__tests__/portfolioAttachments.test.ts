import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { buildGithubPortfolioBundle, buildInterviewSummaryMarkdown, buildStandalonePortfolioHtml } from '@/core/portfolioBuilder'
import { orderedShots } from '@/core/portfolioEvidence'
import { normalizePortfolio } from '@/core/workspaceData'
import { copySampleArtifact, getSampleTemplate, SAMPLE_ARTIFACT, SAMPLE_BENCHMARKS } from '@/data/samplePortfolio'
import { useAppStore } from '@/store/useAppStore'
import PortfolioView from '../PortfolioView'
import { collectPortfolioExportAttachments, resolvePortfolioAttachments } from '../portfolioAttachments'
import { SAMPLE_SNAPSHOTS } from '../sampleSnapshots'

it('adds the case study when both existing work IDs are occupied and keeps its source after reload', () => {
  const legacy = { ...SAMPLE_ARTIFACT, tags: undefined, reproduction: undefined, sampleTemplateId: undefined, snapshotIds: [], benchmarkIds: [] }
  const own = { ...legacy, id: `${legacy.id}-phase3`, isSample: false }
  const sample = copySampleArtifact(SAMPLE_ARTIFACT, [legacy, own])
  expect(getSampleTemplate(legacy)).toBeUndefined()
  expect(getSampleTemplate(own)).toBeUndefined()
  expect(sample.id).toBe(`${legacy.id}-phase3-2`)

  const [reloaded] = normalizePortfolio({ artifacts: [{ ...sample, tags: undefined, reproduction: undefined }] }).artifacts
  expect(getSampleTemplate(reloaded)).toBe(SAMPLE_ARTIFACT)
  expect(getSampleTemplate({ ...reloaded, id: own.id, sampleTemplateId: undefined })).toBe(SAMPLE_ARTIFACT)
  expect(getSampleTemplate({ ...reloaded, id: legacy.id, sampleTemplateId: undefined })).toBe(SAMPLE_ARTIFACT)
})

it('renders the sample comparison in PortfolioView after reproduction is removed from a copied work', () => {
  const own = { ...SAMPLE_ARTIFACT, isSample: false }
  const sample = { ...copySampleArtifact(SAMPLE_ARTIFACT, [own]), reproduction: undefined }
  const [before, after] = SAMPLE_SNAPSHOTS
  const initial = useAppStore.getInitialState()
  const original = { ...initial }
  try {
    Object.assign(initial, {
      artifacts: [own, sample],
      deepLinkPayload: { targetTab: 'portfolio', presetParams: { artifactId: sample.id } },
      snapshots: [{ ...before, alt: '競合する作者の画像' }],
      benchmarks: [{ ...SAMPLE_BENCHMARKS[0], title: '競合する作者の計測' }],
    })
    const editor = renderToStaticMarkup(createElement(PortfolioView))
    expect(editor).toContain(`aria-label="Before: ${before.alt}、After: ${after.alt}"`)
    expect(editor).not.toContain('サンプルの再現条件')
    expect(editor).not.toContain('競合する作者の画像')
    expect(editor).not.toContain('競合する作者の計測')
  } finally {
    Object.assign(initial, original)
  }
})

it.each([
  { change: 'edited', reproduction: ['更新した再現条件'] },
  { change: 'emptied', reproduction: [] },
  { change: 'removed', reproduction: undefined },
])('resolves the same attached evidence in the editor and export with $change reproduction', ({ reproduction }) => {
  const sample = { ...SAMPLE_ARTIFACT, title: 'サンプル作品', reproduction, snapshotIds: [...SAMPLE_ARTIFACT.snapshotIds].reverse() }
  const sampleBefore = SAMPLE_SNAPSHOTS.find(({ id }) => id === SAMPLE_ARTIFACT.snapshotIds[0])!
  const ownShot = { ...sampleBefore, alt: '作者の画像' }
  const ownBenchmark = { ...SAMPLE_BENCHMARKS[0], title: '作者の計測', inputs: {}, notes: '作者のベンチマーク記録' }
  const own = { ...sample, id: 'own', title: '作者の作品', isSample: false, snapshotIds: [ownShot.id, sample.snapshotIds[0]] }
  const saved = { snapshots: [ownShot], benchmarks: [ownBenchmark] }
  const editor = resolvePortfolioAttachments(sample, saved)
  const shots = orderedShots(sample, editor.snapshots)
  expect(shots.map(({ id }) => id)).toEqual(sample.snapshotIds)
  expect(shots[1]).toBe(sampleBefore)
  expect(editor.benchmarks).toEqual([SAMPLE_BENCHMARKS[0]])
  expect(resolvePortfolioAttachments(own, saved).snapshots).toEqual([ownShot])

  const evidence = collectPortfolioExportAttachments([own, sample], saved)
  expect(evidence.snapshots).toHaveLength(3)
  expect(evidence.benchmarks).toHaveLength(2)
  expect(orderedShots(evidence.artifacts[0], evidence.snapshots)).toEqual([ownShot])
  expect(orderedShots(evidence.artifacts[1], evidence.snapshots).map(({ alt, pngBase64 }) => [alt, pngBase64]))
    .toEqual(shots.map(({ alt, pngBase64 }) => [alt, pngBase64]))
  const input = { ...evidence, profile: normalizePortfolio({}).profile }
  const html = buildStandalonePortfolioHtml(input)
  const [ownHtml, sampleHtml] = html.match(/<article>[\s\S]*?<\/article>/g)!
  expect(ownHtml).toContain(ownShot.alt)
  expect(ownHtml).toContain(ownBenchmark.notes)
  expect(ownHtml).not.toContain(sampleBefore.alt)
  expect(sampleHtml).not.toContain(ownShot.alt)
  expect(sampleHtml).not.toContain(ownBenchmark.notes)
  expect(sampleHtml.indexOf(shots[0].alt)).toBeLessThan(sampleHtml.indexOf(shots[1].alt))

  const bundle = buildGithubPortfolioBundle(input)
  const report = bundle.find(({ relativePath }) => relativePath === `reports/artifact-${sample.id}.md`)!.content
  const samplePaths = evidence.artifacts[1].snapshotIds.map((id) => `assets/${id}.png`)
  expect(Array.from(report.matchAll(/\[添付画像\]\(\.\.\/([^)]*)\)/g), ([, path]) => path)).toEqual(samplePaths)
  expect(report).toContain('模擬ベンチマーク JSON')
  expect(report).not.toContain(ownBenchmark.title)
  expect(buildInterviewSummaryMarkdown(input).split('## サンプル作品')[1]).not.toContain(ownBenchmark.title)
})
