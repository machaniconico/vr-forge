import { expect, it } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import LearnView from '../../features/learn/LearnView'
import { SAMPLE_SNAPSHOTS } from '../../features/portfolio/sampleSnapshots'
import { useAppStore } from '../../store/useAppStore'
import { calculateReadiness } from '../readiness'
import { buildGithubPortfolioBundle } from '../portfolioBuilder'
import { CALCULATOR_PANELS } from '../../data/catalog'
import { PROJECTS, projectLink } from '../../data/projects'
import { SAMPLE_ARTIFACTS, SAMPLE_BENCHMARKS } from '../../data/samplePortfolio'
import { getHeadset, HEADSETS } from '../headsets'
import { sceneNames } from '../snapshots'
import * as curriculum from '../../data/curriculum'
import * as drills from '../../data/drills'
import * as glossary from '../../data/glossary'
import { GENERATOR_IDS } from '../generators'

it('contains six tracks, 24 valid lessons and quizzes, 12 interview scenarios, and 54+ glossary entries', () => {
  const { TRACKS, LESSONS } = curriculum
  const { QUIZZES, INTERVIEW_DRILLS } = drills
  expect(TRACKS).toHaveLength(6)
  expect(LESSONS).toHaveLength(24)
  expect(QUIZZES).toHaveLength(24)
  expect(INTERVIEW_DRILLS).toHaveLength(12)
  for (const track of TRACKS) {
    expect(LESSONS.filter((item) => item.trackId === track.id)).toHaveLength(4)
    expect(QUIZZES.filter((item) => item.trackId === track.id)).toHaveLength(4)
    expect(INTERVIEW_DRILLS.filter((item) => item.trackId === track.id)).toHaveLength(2)
  }
  for (const question of [...QUIZZES, ...INTERVIEW_DRILLS]) {
    const lesson = LESSONS.find(({ id }) => id === question.lessonId)
    expect(lesson?.trackId).toBe(question.trackId)
    expect(question.options[question.correctIndex]).toBeTruthy()
    expect(question.deepLink).toEqual(lesson?.deepLink)
  }
  for (const { deepLink } of LESSONS) {
    expect(deepLink.targetTab).toBeTruthy()
    const generatorId = deepLink.presetParams.generatorId
    if (generatorId) expect(GENERATOR_IDS).toContain(generatorId)
  }
  expect(INTERVIEW_DRILLS.every((item) => item.interviewerIntent && item.modelAnswer)).toBe(true)
  expect(glossary.GLOSSARY.length).toBeGreaterThanOrEqual(54)
  expect(glossary.searchGlossary('ＰＰＤ', 'optics')[0].term).toBe('PPD')
  expect(glossary.searchGlossary('ＰＰＤ', 'graphics')).toEqual([])
  expect(glossary.searchGlossary('overdraw')[0].term).toBe('オーバードロー')
})

it('contains no U+2014 or U+2015 in data, including generated sample code', () => {
  const datasets = import.meta.glob('../../data/*.ts', { eager: true })
  for (const dataset of Object.values(datasets)) {
    expect(JSON.stringify(dataset)).not.toMatch(/[\u2014\u2015]/u)
  }
})

it('gives every lesson its own teaching example, comparison and valid experiment link', () => {
  const examples = new Set<string>()
  for (const lesson of curriculum.LESSONS) {
    const { intro, pitfall, codeComparison, formulaOrDiagram, checkPoints, references, labDeepLink } = lesson
    expect(intro.length).toBeGreaterThan(45)
    expect(lesson.fieldwork.procedure).toHaveLength(3)
    expect(lesson.fieldwork.interpretation.length).toBeGreaterThan(40)
    expect(lesson.fieldwork.interview.length).toBeGreaterThan(30)
    expect(Object.values(pitfall).every((section) => section.trim())).toBe(true)
    expect(pitfall.scenario).toMatch(/\d/)
    expect(codeComparison.language).toBeTruthy()
    expect(codeComparison.bad.code).not.toBe(codeComparison.good.code)
    for (const variant of [codeComparison.bad, codeComparison.good]) {
      expect(variant.code.trim()).not.toBe('')
      expect(variant.explanation.trim()).not.toBe('')
    }
    examples.add(codeComparison.good.code)
    expect(formulaOrDiagram.length).toBeGreaterThanOrEqual(2)
    expect(formulaOrDiagram.every(({ label, value }) => label && value)).toBe(true)
    expect(new Set(checkPoints).size).toBe(3)
    expect(lesson.checkAnswers).toHaveLength(3)
    expect(lesson.checkAnswers.every((answer) => answer.length > 35)).toBe(true)
    expect(references.length).toBeGreaterThan(0)
    expect(references.every(({ title, url }) => title && new URL(url).protocol === 'https:')).toBe(true)
    expectLearningTool(labDeepLink)
  }
  expect(examples.size).toBe(24)
})

it('expands XR terminology with distinct field notes and resolvable related links', () => {
  const ids = new Set(glossary.GLOSSARY.map(({ id }) => id))
  expect(ids.size).toBe(glossary.GLOSSARY.length)
  expect(ids.size).toBeGreaterThanOrEqual(75)
  expect([...ids]).toEqual(expect.arrayContaining([
    'Gaussian Splatting', 'Composition Layers', 'Application SpaceWarp', 'Dynamic Foveated Rendering',
    'OpenXR 1.1', 'Passthrough Depth API', 'Micro-OLED', 'Pancake Optics',
    'Motion Vector Reprojection', 'XR_EXT_hand_tracking',
  ]))
  for (const entry of glossary.GLOSSARY) {
    expect(entry.whyItMatters.length).toBeGreaterThan(15)
    expect(entry.relatedIds.length).toBeGreaterThanOrEqual(2)
    expect(entry.relatedIds.every((id) => ids.has(id) && id !== entry.id)).toBe(true)
    expectLearningTool(entry.deepLink)
  }
})

it('has six valid profiles, repairs and whiteboard interviews with distinct IDs and structured prompts', () => {
  const { PROFILE_CASES, CODE_CHALLENGES, WHITEBOARD_PROMPTS } = drills
  const lessons = new Set<string>(curriculum.LESSONS.map(({ id }) => id))
  const questions = [...PROFILE_CASES, ...CODE_CHALLENGES, ...WHITEBOARD_PROMPTS]
  const legacyQuestions = [...drills.QUIZZES, ...drills.INTERVIEW_DRILLS]
  expect(new Set([...questions, ...legacyQuestions].map(({ id }) => id)).size).toBe(54)
  for (const mode of [PROFILE_CASES, CODE_CHALLENGES, WHITEBOARD_PROMPTS]) expect(mode).toHaveLength(6)
  for (const item of questions) expect(lessons.has(item.lessonId)).toBe(true)
  for (const item of [...PROFILE_CASES, ...CODE_CHALLENGES]) {
    expect(item.options).toHaveLength(4)
    expect(item.options[item.correctIndex]).toBeTruthy()
    expect(item.explanation).toBeTruthy()
  }
  for (const item of PROFILE_CASES) {
    expect(item.timelineMs.length).toBeGreaterThan(5)
    expect(item.timelineMs.every((sample) => sample > 0)).toBe(true)
    expect(item.cpuMs * item.gpuMs * item.compositorMs * item.vramBudgetGb).toBeGreaterThan(0)
    expect(item.appSwPercent).toBeGreaterThanOrEqual(0)
    expect(item.appSwPercent).toBeLessThanOrEqual(100)
  }
  for (const item of CODE_CHALLENGES) expect(item.fixedCode).not.toBe(item.code)
  for (const item of WHITEBOARD_PROMPTS) {
    const prompt = JSON.parse(drills.whiteboardPrompt(item, ' 候補者の回答\n2 行目 '))
    expect(prompt).toMatchObject({
      topic: item.title, scenario: item.scenario, constraints: item.constraints,
      rubric: item.rubric, candidateAnswer: '候補者の回答\n2 行目',
    })
    expect(item.rubric).toHaveLength(3)
  }
})

function expectLearningTool(link: curriculum.DeepLink) {
  if (link.targetTab === 'lab') {
    expect(sceneNames.has(String(link.presetParams.sceneId))).toBe(true)
  } else {
    expect(link.targetTab).toBe('calculators')
    expect(CALCULATOR_PANELS.map(({ id }) => id)).toContain(link.presetParams.panel)
  }
}

it('provides detailed headset profiles without treating estimated budgets or vendor capabilities as guarantees', () => {
  const ids = HEADSETS.map(({ id }) => id)
  expect(new Set(ids).size).toBe(ids.length)
  expect(ids).toEqual(expect.arrayContaining([
    'quest-3', 'quest-3s', 'vision-pro', 'vision-pro-m2', 'ps-vr2-pc', 'ps-vr2-ps5', 'bigscreen-beyond',
    'bigscreen-beyond-2', 'pico-4-ultra', 'valve-index', 'steam-frame', 'steamvr-standalone-estimated',
    'vive-focus-vision', 'xreal-air-2-ultra', 'custom',
  ]))
  for (const headset of ids.map((id) => getHeadset(id))) {
    expect(headset.optics && headset.panel && headset.passthrough && headset.socOrHost && headset.runtime).toBeTruthy()
    expect(headset.dynamicFoveatedRendering && !headset.eyeTracking).toBe(false)
    expect(headset.openXrExtensions.every((extension) => /^XR_[A-Z]+_\w+$/.test(extension))).toBe(true)
    expect(headset.memoryBudgetGb === null || headset.memoryBudgetGb > 0).toBe(true)
    expect(headset.recommendedDrawCalls === null || headset.recommendedDrawCalls > 0).toBe(true)
    if (headset.id !== 'custom' && !headset.isEstimated) expect(headset.sourceUrl).toMatch(/^https:/)
  }
  expect(getHeadset('steamvr-standalone-estimated').isEstimated).toBe(true)
  expect(getHeadset('vision-pro').refreshRates).toContain(120)
  expect(getHeadset('vision-pro-m2').refreshRates).not.toContain(120)
  expect(getHeadset('ps-vr2-pc').eyeTracking).toBe(false)
  expect(getHeadset('ps-vr2-ps5').dynamicFoveatedRendering).toBe(true)
})

it('provides four sample case studies with matched benchmark records and reproduction conditions', () => {
  expect(SAMPLE_ARTIFACTS).toHaveLength(4)
  expect(new Set(SAMPLE_ARTIFACTS.map(({ id }) => id)).size).toBe(4)
  expect(SAMPLE_ARTIFACTS[0]).toMatchObject({ beforeMetrics: { 'GPU p95 (ms)': 14.2 }, afterMetrics: { 'GPU p95 (ms)': 8.9 } })
  for (const work of SAMPLE_ARTIFACTS) {
    expect(work.isSample).toBe(true)
    expect(work.metrics.length).toBeGreaterThanOrEqual(2)
    expect(work.tags.length).toBeGreaterThanOrEqual(4)
    expect(work.reproduction.length).toBeGreaterThanOrEqual(3)
    expect([work.starProblem, work.starApproach, work.starResult, work.starLearning, work.selfMadeScope]
      .every((text) => text.length > 20)).toBe(true)
    expect(SAMPLE_BENCHMARKS.find((record) => work.benchmarkIds.includes(record.id))).toMatchObject({
      beforeMetrics: work.beforeMetrics, afterMetrics: work.afterMetrics, source: 'simulation',
    })
    expectLearningTool(work.labLink)
  }
})

it('connects all ten projects to five workspace steps and measurable acceptance criteria', () => {
  expect(PROJECTS).toHaveLength(10)
  expect(new Set(PROJECTS.map(({ id }) => id)).size).toBe(10)
  for (const project of PROJECTS) {
    const links = project.steps.map(({ link }) => link)
    expect(links.map(({ targetTab }) => targetTab)).toEqual(['academy', 'calculators', 'lab', 'studio', 'portfolio'])
    expect(curriculum.LESSONS.some(({ id }) => id === links[0].presetParams.lesson)).toBe(true)
    expectLearningTool(links[1])
    expectLearningTool(links[2])
    expect(GENERATOR_IDS).toContain(links[3].presetParams.generatorId)
    expect(links[4].presetParams.panel).toBe('artifacts')
    expect(projectLink(project.id).presetParams.project).toBe(project.id)
    for (const field of [project.requirements, project.initialConditions, project.acceptanceCriteria, project.interviewQuestions]) {
      expect(field.length).toBeGreaterThanOrEqual(2)
      expect(field.every((text) => text.trim().length > 5)).toBe(true)
    }
  }
})

it('ships paired evidence images and keeps the attached sample evidence out of readiness scoring', () => {
  const input = {
    completedLessonIds: [], quizAnswers: {},
    drillAnswers: Object.fromEntries(drills.PROFILE_CASES.map(({ id, correctIndex }) => [id, correctIndex])),
    artifacts: SAMPLE_ARTIFACTS, snapshots: SAMPLE_SNAPSHOTS, benchmarks: SAMPLE_BENCHMARKS,
  }
  expect(calculateReadiness(input)).toMatchObject({ score: 0, interviewPercent: 0 })
  const bundle = buildGithubPortfolioBundle({ ...input, profile: useAppStore.getState().profile })
  expect(bundle.filter((file) => file.isBase64)).toHaveLength(8)
  expect(bundle.filter((file) => file.relativePath.endsWith('.json'))).toHaveLength(4)
  for (const work of SAMPLE_ARTIFACTS) {
    const screenshots = SAMPLE_SNAPSHOTS.filter((shot) => work.snapshotIds.includes(shot.id))
    expect(screenshots).toHaveLength(2)
    expect(screenshots.every((shot) => shot.pngBase64.startsWith('data:image/png;base64,iVBORw0KGgo'))).toBe(true)
    expect(screenshots.map((shot) => shot.alt)).toEqual([
      expect.stringContaining('模擬ベンチマーク before'),
      expect.stringContaining('模擬ベンチマーク after'),
    ])
  }
})

it('renders the expanded reading, practical modes, glossary links and project at their academy entry points', () => {
  const original = useAppStore.getState()
  const initial = useAppStore.getInitialState()
  const originalPanel = initial.academyPanel
  const render = (presetParams: curriculum.DeepLink['presetParams']) => {
    original.openDeepLink({ targetTab: 'academy', presetParams })
    initial.academyPanel = useAppStore.getState().academyPanel
    return renderToStaticMarkup(createElement(LearnView))
  }
  try {
    const lesson = render({ lesson: 'graphics-3' })
    expect(lesson).toContain('UNITY_SETUP_STEREO_EYE_INDEX_POST_VERTEX')
    expect(lesson).toContain('理解度セルフチェック')
    expect(lesson.match(/<pre\b/g)).toHaveLength(2)
    expect(render({ panel: 'profiles' })).toContain('VRAM 要求 / 予算')
    expect(render({ panel: 'code-challenges' })).toContain('調査対象のコード')
    expect(render({ panel: 'whiteboard' })).toContain('AI Engine Hub で深掘り添削を依頼')
    expect(render({ panel: 'glossary', term: 'Gaussian Splatting' })).toContain('関連用語')
    expect(render({ panel: 'projects', project: 'tile-fog' })).toContain('海面フォグのコピーとオーバードローを減らす')
  } finally {
    initial.academyPanel = originalPanel
    useAppStore.setState(original, true)
  }
})
