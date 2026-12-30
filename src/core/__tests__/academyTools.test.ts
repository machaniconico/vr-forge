import { expect, it } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { GlossaryBrowser } from '../../components/ui/GlossaryDrawer'
import { ACADEMY_GLOSSARY, TOOL_GLOSSARY, findGlossaryEntry, searchGlossary } from '../../data/glossary'
import { PORTFOLIO_TEMPLATES } from '../../data/samplePortfolio'
import { artifactFromTemplate } from '../../features/portfolio/PortfolioView'
import { buildCommands } from '../commands'
import { normalizePortfolio } from '../workspaceData'
import { preflightArtifact } from '../portfolioEvidence'

const commands = buildCommands({ native: false, oscListening: false })
const panels = [
  ['calculators', 'mr-playspace', ['passthrough', 'guardian-boundary']],
  ['studio', 'hand-tracking', ['openxr-hand-tracking', 'gesture-hysteresis']],
  ['lab', 'texture-budget', ['astc-compression', 'ktx2-basisu']],
  ['devices', 'crash', ['android-tombstone']],
  ['calculators', 'foveated-rendering', ['etfr-dfr', 'saccade-latency']],
  ['lab', 'vr-color-lab', ['oled-black-smear', 'agx-aces-tonemap']],
  ['studio', 'xr-ci', ['xr-regression-ci']],
  ['studio', 'vrchat-assets', ['vrchat-avatar-rank', 'vrchat-contact', 'vrchat-fx-animator', 'vrchat-constraint', 'vrchat-modular-avatar', 'vrchat-texture-atlas']],
  ['calculators', 'physbone-budget', ['vrchat-physbone']],
  ['calculators', 'udon-sync-budget', ['vrchat-udon-sync']],
  ['calculators', 'audiolink-postprocess-budget', ['vrchat-audiolink']],
  ['calculators', 'world-render-budget', ['vrchat-world-render']],
  ['calculators', 'vrchat-audio-budget', ['vrchat-spatial-audio']],
  ['calculators', 'vrchat-memory-budget', ['vrchat-memory-budget']],
] as const

it('resolves all twenty-four Phase 14–57 terms to registered tool commands and distinct related entries', () => {
  expect(TOOL_GLOSSARY).toHaveLength(24)
  const ids = new Set(ACADEMY_GLOSSARY.map(entry => entry.id))
  expect(ids.size).toBe(136)
  expect(new Set(ACADEMY_GLOSSARY.map(entry => entry.term)).size).toBe(136)
  for (const [targetTab, panel, terms] of panels) {
    const link = { targetTab, presetParams: { panel } }
    expect(commands.map(command => command.run)).toContainEqual({ type: 'link', link })
    for (const id of terms) {
      const entry = findGlossaryEntry(id)!
      expect(entry.deepLink).toEqual(link)
      expect(['intro', 'basic', 'field']).toContain(entry.level)
      expect(new Set(entry.relatedIds).size).toBeGreaterThanOrEqual(2)
      expect(entry.relatedIds.every(other => ids.has(other) && other !== id)).toBe(true)
      for (const text of [entry.definition, entry.plainSummary, entry.whyItMatters]) expect(text.trim().length).toBeGreaterThan(15)
      expect(searchGlossary(id, entry.category, entry.level, ACADEMY_GLOSSARY)).toContain(entry)
      expect(renderToStaticMarkup(createElement(GlossaryBrowser, { term: id })).replace(/<[^>]+>/g, '')).toContain(entry.plainSummary)
    }
  }
})

it('warns about unfilled template placeholders in the summary and each STAR field', () => {
  const work = { ...artifactFromTemplate(PORTFOLIO_TEMPLATES[0]), selfMadeScope: '自作', designIntent: '実測', beforeMetrics: { margin: 10 }, afterMetrics: { margin: 20 } }
  const warning = 'テンプレートの未記入箇所（［…］）を自分の内容に書き換えてください。'
  expect(preflightArtifact(work)).toContain(warning)
  const fields = ['summary', 'starProblem', 'starApproach', 'starResult', 'starLearning'] as const
  const completed = { ...work }
  for (const field of fields) completed[field] = '実測した作品の内容を具体的に記述して、変更前後の結果と学びを説明しました。'
  expect(preflightArtifact(completed)).toEqual([])
  for (const field of fields) expect(preflightArtifact({ ...completed, [field]: completed[field] + '［未記入］' })).toContain(warning)
})

it('creates independent editable STAR drafts with unmeasured metrics and persists their tool references', () => {
  expect(PORTFOLIO_TEMPLATES.map(template => template.id)).toEqual([
    'mr-playspace', 'hand-tracking', 'texture-budget', 'xr-ci',
    'vrchat-avatar-opt', 'vrchat-world-render', 'vrchat-udon-audio', 'vrchat-memory-preflight',
  ])
  const expectedTools: Record<string, string[]> = {
    'mr-playspace': ['mr-playspace'],
    'hand-tracking': ['hand-tracking'],
    'texture-budget': ['texture-budget'],
    'xr-ci': ['xr-ci', 'crash'],
    'vrchat-avatar-opt': ['physbone-budget', 'vrchat-upload-preflight'],
    'vrchat-world-render': ['world-render-budget', 'world-lighting-budget'],
    'vrchat-udon-audio': ['udon-sync-budget', 'vrchat-audio-budget'],
    'vrchat-memory-preflight': ['vrchat-memory-budget', 'vrchat-upload-preflight'],
  }
  for (const template of PORTFOLIO_TEMPLATES) {
    const work = artifactFromTemplate(template)
    expect(work.id).not.toBe(artifactFromTemplate(template).id)
    expect(work).toMatchObject({
      title: template.title, portfolioTemplateId: template.id, isSample: false, beforeMetrics: {}, afterMetrics: {},
      metricLabels: template.metrics, tags: template.tags, reproduction: template.reproduction, snapshotIds: [], benchmarkIds: [],
    })
    expect(new Set(template.metrics).size).toBeGreaterThanOrEqual(2)
    expect(template.tags.length).toBeGreaterThanOrEqual(4)
    expect(template.reproduction.length).toBeGreaterThanOrEqual(3)
    for (const text of [work.starProblem, work.starApproach, work.starResult, work.starLearning]) expect(text.trim().length).toBeGreaterThan(15)
    for (const text of [work.summary, work.starProblem, work.starApproach, work.starResult, work.starLearning]) expect(text).toMatch(/［[^］]+］/)
    expect(template.tools.map(link => link.presetParams.panel)).toEqual(expectedTools[template.id])
    for (const link of template.tools) expect(commands.map(command => command.run)).toContainEqual({ type: 'link', link })
    expect(normalizePortfolio({ artifacts: [work] }).artifacts).toEqual([work])
  }
})
