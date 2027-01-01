import { expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import LearnView, { focusGlossaryArrival } from '../../features/learn/LearnView'
import { GlossaryBrowser, GlossaryDrawer, navigateFromDrawer, openFullGlossary } from '../../components/ui/GlossaryDrawer'
import { focusWorkspaceTarget, openGlossaryDrawer, useGlossaryDrawer, WORKSPACE_FOCUS_FRAMES } from '../../components/ui/common'
import { AcademyLink } from '../../features/learn/AcademyLink'
import { SAMPLE_SNAPSHOTS } from '../../features/portfolio/sampleSnapshots'
import { useAppStore } from '../../store/useAppStore'
import { listenWorkspaceHistory } from '../../store/workspaceRoute'
import { calculateReadiness } from '../readiness'
import { buildGithubPortfolioBundle } from '../portfolioBuilder'
import { CALCULATOR_PANELS } from '../../data/catalog'
import { PROJECTS, projectLink } from '../../data/projects'
import { SAMPLE_ARTIFACTS, SAMPLE_BENCHMARKS } from '../../data/samplePortfolio'
import { CUSTOM_HEADSET, getHeadset, HEADSETS } from '../headsets'
import { sceneNames } from '../snapshots'
import * as curriculum from '../../data/curriculum'
import * as drills from '../../data/drills'
import * as glossary from '../../data/glossary'
import { GENERATOR_IDS } from '../generators'
import * as guide from '../../data/beginnerHardwareGuide'
import { copyCode } from '../../features/learn/BeginnerHardwareGuide'
import { generateCode } from '../generators'
import { calculatorFields } from '../../features/calculators/CalculatorsView'
import { stereo } from '../../features/lab/scenes/StereoFrustumScene'
import { coordinates } from '../../features/lab/scenes/CoordQuaternionScene'
import { locomotion } from '../../features/lab/scenes/LocomotionVignetteScene'
import { gpu } from '../../features/lab/scenes/GpuProfilerScene'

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

it('has nine valid profiles, repairs and whiteboard interviews with distinct IDs and structured prompts', () => {
  const { PROFILE_CASES, CODE_CHALLENGES, WHITEBOARD_PROMPTS } = drills
  const lessons = new Set<string>(curriculum.LESSONS.map(({ id }) => id))
  const questions = [...PROFILE_CASES, ...CODE_CHALLENGES, ...WHITEBOARD_PROMPTS]
  const legacyQuestions = [...drills.QUIZZES, ...drills.INTERVIEW_DRILLS]
  expect(new Set([...questions, ...legacyQuestions].map(({ id }) => id)).size).toBe(63)
  for (const mode of [PROFILE_CASES, CODE_CHALLENGES, WHITEBOARD_PROMPTS]) expect(mode).toHaveLength(9)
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

const beginnerWords = [
  'HMD', '3DoF', '6DoF', 'SLAM', 'FPS', 'リフレッシュレート', 'レイテンシー', 'ポリゴン', 'メッシュ',
  'テクスチャ', 'マテリアル', 'シェーダー', 'レイキャスト', 'コライダー', 'LOD', 'WebXR', 'GLB', 'VRM',
]

it('gives every glossary entry a level and a plain summary, including the new beginner words', () => {
  const { GLOSSARY, GLOSSARY_LEVEL_LABELS } = glossary
  expect(GLOSSARY_LEVEL_LABELS).toEqual({ intro: '超入門', basic: '基礎', field: '現場' })
  expect(GLOSSARY.length).toBeGreaterThanOrEqual(95)
  for (const entry of GLOSSARY) {
    expect(Object.keys(GLOSSARY_LEVEL_LABELS)).toContain(entry.level)
    expect(entry.plainSummary.trim().length, entry.id).toBeGreaterThan(15)
    expect(entry.plainSummary).not.toBe(entry.definition)
  }
  for (const id of beginnerWords) expect(GLOSSARY.find((entry) => entry.id === id)?.level, id).toBe('intro')
  for (const { id: category } of curriculum.TRACKS) {
    expect(GLOSSARY.some((entry) => entry.category === category && entry.level !== 'field'), category).toBe(true)
  }
})

it('filters the glossary by level and searches plain summaries, naming matches first', () => {
  const { searchGlossary, findGlossaryEntry, GLOSSARY } = glossary
  for (const level of ['intro', 'basic', 'field'] as const) {
    const found = searchGlossary('', undefined, level)
    expect(found.length).toBeGreaterThan(0)
    expect(found).toEqual(GLOSSARY.filter((entry) => entry.level === level))
  }
  expect(searchGlossary('', 'optics', 'intro').every((entry) => entry.category === 'optics' && entry.level === 'intro')).toBe(true)
  expect(searchGlossary('PPD', undefined, 'intro')).not.toContainEqual(expect.objectContaining({ id: 'PPD' }))
  // plainSummary にしかない言い回し
  expect(searchGlossary('パラパラ漫画').map((entry) => entry.id)).toEqual(['FPS'])
  expect(searchGlossary('HMD')[0].id).toBe('HMD')
  expect(findGlossaryEntry('ｗｅｂｘｒ')?.id).toBe('WebXR')
  expect(findGlossaryEntry('存在しない語')).toBeUndefined()
})

it('renders the glossary drawer closed, on a requested term, on a search and with no hits', () => {
  expect(renderToStaticMarkup(createElement(GlossaryDrawer))).toBe('')

  const opened = renderToStaticMarkup(createElement(GlossaryBrowser, { term: 'SLAM' }))
  for (const text of ['用語検索', '超入門', '現場', '全カテゴリ', 'ひとこと解説', '正確な定義', '現場で問題になる理由', '関連用語', '用語集タブで全画面表示']) {
    expect(opened).toContain(text)
  }
  expect(opened).toContain(glossary.findGlossaryEntry('SLAM')!.plainSummary)
  expect(renderToStaticMarkup(createElement(GlossaryBrowser, { term: 'VRM' }))).not.toContain('[object Object]')
  expect(opened).toContain(`${glossary.GLOSSARY.length} 件`)

  expect(renderToStaticMarkup(createElement(GlossaryBrowser, { term: 'パラパラ漫画' }))).toContain('value="パラパラ漫画"')
  expect(renderToStaticMarkup(createElement(GlossaryBrowser, { term: '存在しない語' }))).toContain('絞り込みを解除')

  const initial = useGlossaryDrawer.getInitialState()
  try {
    initial.term = ''
    const sheet = renderToStaticMarkup(createElement(GlossaryDrawer))
    expect(sheet).toContain('class="sheet"')
    expect(sheet).toContain('aria-label="単語辞書"')
  } finally {
    initial.term = null
  }

  openGlossaryDrawer('VRM')
  expect(useGlossaryDrawer.getState().term).toBe('VRM')
  openGlossaryDrawer(null)
  expect(useGlossaryDrawer.getState().term).toBeNull()
})

const hardwareTerms = ['BOM', 'EVT / DVT / PVT', 'グローバルシャッター', '色収差', 'ゴッドレイ', 'ベイパーチャンバー', 'MIPI CSI-2', '歩留まり']

it('A1: adds eight hardware terms with every field, searchable and linked to real entries (112 total)', () => {
  const { GLOSSARY, GLOSSARY_LEVEL_LABELS, searchGlossary } = glossary
  expect(GLOSSARY).toHaveLength(112)
  const ids = new Set(GLOSSARY.map(({ id }) => id))
  expect(ids.size).toBe(GLOSSARY.length)
  expect(new Set(GLOSSARY.map(({ term }) => term)).size).toBe(GLOSSARY.length)
  for (const id of hardwareTerms) {
    const entry = GLOSSARY.find((item) => item.id === id)
    expect(entry, id).toBeDefined()
    expect(Object.keys(GLOSSARY_LEVEL_LABELS)).toContain(entry!.level)
    expect(entry!.plainSummary.trim().length, id).toBeGreaterThan(15)
    expect(entry!.definition.trim(), id).not.toBe('')
    expect(entry!.whyItMatters.length, id).toBeGreaterThanOrEqual(16)
    expect(entry!.relatedIds.length, id).toBeGreaterThanOrEqual(2)
    expect(entry!.relatedIds.every((related) => ids.has(related) && related !== id), id).toBe(true)
    expectLearningTool(entry!.deepLink)
    expect(searchGlossary(id).map((item) => item.id), id).toContain(id)
  }
  expect(searchGlossary('部品表')[0].id).toBe('BOM')
  expect(searchGlossary('yield')[0].id).toBe('歩留まり')
  expect(searchGlossary('EVT/DVT/PVT')[0].id).toBe('EVT / DVT / PVT')
  expect(searchGlossary('ＥＶＴ／ＤＶＴ／ＰＶＴ')[0].id).toBe('EVT / DVT / PVT')
})

it('A2: has eight guide modules, five software then three hardware, with unique IDs and required fields', () => {
  expect(guide.GUIDE_MODULES).toHaveLength(8)
  expect(guide.GUIDE_MODULES.map(({ part }) => part)).toEqual([...Array(5).fill('software'), ...Array(3).fill('hardware')])
  expect(guide.GUIDE_MODULES.map(({ badge }) => badge)).toEqual(['Level 0', 'Level 1', 'Level 2', 'Level 3', 'Level 4', 'H-1', 'H-2', 'H-3'])
  expect(new Set(guide.GUIDE_MODULES.map(({ id }) => id)).size).toBe(8)
  for (const module of guide.GUIDE_MODULES) {
    for (const text of [module.id, module.badge, module.title, module.audience, module.summary]) expect(text.trim(), module.id).not.toBe('')
    expect(module.sections.length, module.id).toBeGreaterThanOrEqual(3)
    for (const section of module.sections) {
      expect(section.heading.trim()).not.toBe('')
      expect(section.paragraphs.length).toBeGreaterThan(0)
      expect(section.paragraphs.every((text) => text.trim().length > 20)).toBe(true)
    }
    expect(module.selfCheck.length, module.id).toBeGreaterThanOrEqual(2)
    expect(module.selfCheck.length, module.id).toBeLessThanOrEqual(3)
    expect(module.selfCheck.every(({ question, answer }) => question.trim() && answer.trim().length > 20)).toBe(true)
    expect(module.termIds.length, module.id).toBeGreaterThan(0)
    expect(module.toolLinks.length, module.id).toBeGreaterThan(0)
    for (const ref of module.references ?? []) expect(new URL(ref.url).protocol).toBe('https:')
  }
})

type Field = readonly [string, string, ...unknown[]]

/** 受け側の画面が実際に読むキーと値だけで組まれ、説明文が遷移先の中身と合っているかを調べ、問題を文字列で返す */
function toolLinkProblems({ link, description }: guide.GuideToolLink): string[] {
  const problems: string[] = []
  const params = link.presetParams
  const checkField = (fields: readonly Field[], key: string, value: unknown) => {
    const field = fields.find(([name]) => name === key)
    if (!field) return problems.push(`${key}: 受け側に無いキー`)
    const [, , initial, min, max] = field
    if (typeof initial === 'number') {
      if (typeof value !== 'number' || value < (min as number) || value > (max as number)) problems.push(`${key}: 範囲外 ${String(value)}`)
    } else if (typeof initial === 'boolean') {
      if (typeof value !== 'boolean') problems.push(`${key}: 真偽値ではない`)
    } else if (!(initial as readonly string[]).includes(value as string)) problems.push(`${key}: 選択肢に無い ${String(value)}`)
  }
  if (link.targetTab === 'calculators') {
    const { panel, ...rest } = params
    const index = CALCULATOR_PANELS.findIndex(({ id }) => id === panel)
    if (index < 0) return [`panel: 計算機に無い ${String(panel)}`]
    const fields = calculatorFields(index, params)
    for (const [key, value] of Object.entries(rest)) checkField(fields, key, value)
  } else if (link.targetTab === 'lab') {
    const { sceneId, ...rest } = params
    const scene = [stereo, coordinates, locomotion, gpu].find(({ id }) => id === sceneId)
    if (!scene) return [`sceneId: 3D Lab に無い ${String(sceneId)}`]
    for (const [key, value] of Object.entries(rest)) checkField(scene.controls(HEADSETS[0]), key, value)
    // StereoFrustumScene は Optical Bench のときだけ左右の視錐台を表示する
    if (sceneId === 'stereo' && /視錐台/.test(description) && (params.view ?? 'Optical Bench') !== 'Optical Bench') {
      problems.push('view: 視錐台が表示されない視点')
    }
  } else if (link.targetTab === 'studio') {
    const { generatorId, xriVariant, unrealTarget, panel, ...rest } = params
    if (!GENERATOR_IDS.includes(generatorId as never)) return [`generatorId: 無い ${String(generatorId)}`]
    for (const key of Object.keys(rest)) problems.push(`${key}: Tool Studio が読まないキー`)
    if (xriVariant !== undefined && (generatorId !== 'unity-xri' || !['grab', 'physics-hand', 'comfort-vignette'].includes(xriVariant as string))) {
      problems.push(`xriVariant: ${String(generatorId)} では使えない ${String(xriVariant)}`)
    }
    if (unrealTarget !== undefined && (generatorId !== 'unreal-vr-bridge' || !['quest', 'pcvr'].includes(unrealTarget as string))) {
      problems.push(`unrealTarget: ${String(generatorId)} では使えない ${String(unrealTarget)}`)
    }
    if (panel !== undefined && panel !== 'code') problems.push(`panel: 生成器と両立しない ${String(panel)}`)
    if (problems.length) return problems
    const original = useAppStore.getState()
    try {
      original.openDeepLink(link)
      const { studio } = useAppStore.getState()
      const files = generateCode(studio.generatorId, { unrealTarget: studio.unrealTarget })
      const shown = files[studio.fileIndex] ?? files[0]
      if (studio.tab !== 1 || studio.generatorId !== generatorId) problems.push('studio: 生成器が開かない')
      // 説明文は最初に表示されるファイル名を挙げ、挙げた OpenXR の関数は生成コードに実在する
      if (!description.includes(shown.filename)) problems.push(`description: 最初に表示される ${shown.filename} に触れていない`)
      for (const name of description.match(/\bxr[A-Z]\w+/g) ?? []) {
        if (!files.some(({ content }) => content.includes(name))) problems.push(`description: 生成コードに無い ${name}`)
      }
    } finally {
      useAppStore.setState(original, true)
    }
  } else problems.push(`targetTab: 実ツールではない ${link.targetTab}`)
  return problems
}

it('A3: links every guide term to the glossary and every tool link to a real view and accepted parameters', () => {
  const ids = new Set(glossary.GLOSSARY.map(({ id }) => id))
  for (const module of guide.GUIDE_MODULES) {
    for (const id of module.termIds) expect(ids.has(id), `${module.id}: ${id}`).toBe(true)
    for (const tool of module.toolLinks) {
      expect(tool.label.trim() && tool.description.trim()).toBeTruthy()
      expect(toolLinkProblems(tool), `${module.id}: ${tool.label}`).toEqual([])
    }
  }
  // 検査そのものが不整合を落とせること
  const bad = (presetParams: curriculum.DeepLink['presetParams'], targetTab: curriculum.WorkspaceTab = 'studio', description = 'xr_frame_loop.cpp') =>
    toolLinkProblems({ label: 'x', description, link: { targetTab, presetParams } })
  expect(bad({ generatorId: 'unreal-vr-bridge', unrealTarget: 'invalid' })).not.toEqual([])
  expect(bad({ generatorId: 'openxr-cpp', xriVariant: 'physics-hand' })).not.toEqual([])
  expect(bad({ generatorId: 'openxr-cpp' }, 'studio', 'xrLocateViews を読む xr_frame_loop.cpp')).not.toEqual([])
  expect(bad({ generatorId: 'openxr-cpp' }, 'studio', 'セッションを作る流れ')).not.toEqual([])
  expect(bad({ panel: 'frame-budget', hz: 1000 }, 'calculators')).not.toEqual([])
  expect(bad({ panel: 'frame-budget', sceneId: 'gpu' }, 'calculators')).not.toEqual([])
  expect(bad({ sceneId: 'gpu', panel: 'optics' }, 'lab')).not.toEqual([])
  expect(bad({ sceneId: 'stereo', view: '左右眼比較' }, 'lab', '左右の視錐台を並べる')).not.toEqual([])
})

it('A4: sums each cost breakdown to 100 percent and labels every row as a public estimate or a teaching assumption', () => {
  const breakdowns = guide.GUIDE_MODULES.flatMap(({ costBreakdown }) => costBreakdown ? [costBreakdown] : [])
  expect(breakdowns.length).toBeGreaterThan(0)
  for (const rows of breakdowns) {
    expect(rows.reduce((sum, row) => sum + row.sharePercent, 0)).toBeCloseTo(100, 6)
    for (const row of rows) {
      expect(row.sharePercent).toBeGreaterThan(0)
      expect(row.note).toMatch(/^(公開推定|教材用の仮定)/)
    }
  }
})

it('A5: keeps every comparison table row as wide as its header', () => {
  const tables = guide.GUIDE_MODULES.flatMap(({ comparisonTable }) => comparisonTable ?? [])
  expect(tables.length).toBeGreaterThanOrEqual(8)
  for (const table of tables) {
    expect(table.rows.length, table.caption).toBeGreaterThan(0)
    for (const row of table.rows) expect(row, table.caption).toHaveLength(table.headers.length)
  }
})

it('A6: contains no U+2014 or U+2015 in the guide data, glossary or guide UI source', () => {
  expect(JSON.stringify(guide)).not.toMatch(/[\u2014\u2015]/u)
  expect(JSON.stringify(glossary)).not.toMatch(/[\u2014\u2015]/u)
  const sources = import.meta.glob(['../../features/learn/BeginnerHardwareGuide.tsx', '../../features/learn/academy.css'], { eager: true, query: '?raw', import: 'default' })
  expect(Object.keys(sources)).toHaveLength(2)
  for (const source of Object.values(sources)) expect(source).not.toMatch(/[\u2014\u2015]/u)
})

function renderGuide(presetParams: curriculum.DeepLink['presetParams']) {
  useAppStore.getState().openDeepLink({ targetTab: 'academy', presetParams })
  Object.assign(useAppStore.getInitialState(), useAppStore.getState())
  return plainText(renderToStaticMarkup(createElement(LearnView)))
}

/** digits() が数字を span で包むので、本文の照合用に数字まわりのタグだけを外す */
const plainText = (html: string) => html.replace(/<span class="num">(\d+(?:\.\d+)?)<\/span>/g, '$1')

function withStore(run: () => void) {
  const original = useAppStore.getState()
  const initial = useAppStore.getInitialState()
  const defaults = { ...initial }
  try {
    run()
  } finally {
    Object.assign(initial, defaults)
    useAppStore.setState(original, true)
  }
}

it('A7: renders the guide panel from Level 0 to hardware development and every module without throwing', () => {
  withStore(() => {
    const first = renderGuide({ panel: 'guide' })
    expect(first).toContain('入門・機材ガイド')
    expect(first).toContain('VR の仕組み超入門')
    expect(first).toContain('ゴーグル内部の 6 大サブシステム')
    expect(first).toContain('aria-current="page"')
    for (const module of guide.GUIDE_MODULES) {
      const html = renderGuide({ panel: 'guide', module: module.id })
      expect(html, module.id).toContain(module.sections.at(-1)!.heading)
      expect(html, module.id).toContain(`<h2 class="academy-title" tabindex="-1">${module.title}</h2>`)
      expect(html, module.id).toContain('理解度セルフチェック')
      expect(html, module.id).toContain('関連用語を辞書で引く')
      expect(html, module.id).toContain('実ツールで検証する')
      expect(html.match(/<details class="academy-self-check">/g), module.id).toHaveLength(module.selfCheck.length)
      expect(html, module.id).not.toContain('[object Object]')
    }
    const hardware = renderGuide({ panel: 'guide', module: 'h-3' })
    expect(hardware).toContain('EVT / DVT / PVT の通過基準(例)')
    expect(renderGuide({ panel: 'guide', module: 'h-2' })).toContain('class="guide-bar-track"')
  })
})

it('A8: keeps curriculum as the default panel, opens the guide by deep link and falls back on an unknown module', () => {
  expect(useAppStore.getInitialState().academyPanel).toBe('curriculum')
  withStore(() => {
    expect(renderGuide({})).not.toContain('aria-label="入門・機材ガイドのモジュール"')
    expect(useAppStore.getState().academyPanel).toBe('curriculum')

    const link = guide.guideLink('h-2')
    expect(link).toEqual({ targetTab: 'academy', presetParams: { panel: 'guide', module: 'h-2' } })
    const h2 = renderGuide(link.presetParams)
    expect(useAppStore.getState()).toMatchObject({ academyPanel: 'guide', guideModuleId: 'h-2' })
    expect(h2).toContain('<h2 class="academy-title" tabindex="-1">なぜ VR ゴーグルは高価なのか</h2>')
    expect(h2).toMatch(/aria-current="page"[^>]*>.{0,200}H-2/)

    const unknown = renderGuide({ panel: 'guide', module: 'no-such-module' })
    expect(unknown).toContain('<h2 class="academy-title" tabindex="-1">VR の仕組み超入門</h2>')
    expect(guide.findGuideModule(undefined).id).toBe('level-0')
    expect(guide.findGuideModule(42).id).toBe('level-0')
  })
})

it('A9: returns to the same guide module after a tool link, via the side nav, without persisting it', () => {
  withStore(() => {
    const store = () => useAppStore.getState()
    store().openDeepLink(guide.guideLink('level-3'))
    const tool = guide.findGuideModule('level-3').toolLinks[0].link
    store().openDeepLink(tool)
    expect(store().activeTab).toBe(tool.targetTab)
    // サイドナビと数字キーはどちらも setActiveTab を呼ぶ
    store().setActiveTab('academy')
    expect(store()).toMatchObject({ academyPanel: 'guide', guideModuleId: 'level-3' })
    Object.assign(useAppStore.getInitialState(), store())
    expect(renderToStaticMarkup(createElement(LearnView))).toContain('<h2 class="academy-title" tabindex="-1">画質・重さ・快適さの最適化</h2>')

    // 戻り先の記憶は 1 回きり。ガイド以外から実ツールへ出た場合は従来どおりカリキュラム
    store().setActiveTab('lab')
    store().setActiveTab('academy')
    expect(store().academyPanel).toBe('curriculum')
    store().openDeepLink({ targetTab: 'academy', presetParams: { panel: 'glossary', term: 'BOM' } })
    store().openDeepLink({ targetTab: 'lab', presetParams: { sceneId: 'gpu' } })
    store().setActiveTab('academy')
    expect(store().academyPanel).toBe('curriculum')

    // ガイドからサイドナビで出た場合も従来どおり
    store().openDeepLink(guide.guideLink('h-1'))
    store().setActiveTab('calculators')
    store().setActiveTab('academy')
    expect(store().academyPanel).toBe('curriculum')
    expect(store().guideModuleId).toBe('h-1')
    expect(renderGuide({ panel: 'guide' })).toContain('<h2 class="academy-title" tabindex="-1">ゴーグル内部の 6 大サブシステム</h2>')
  })
  // セッションの UI 状態なので、選んでも未保存の変更として扱わない(workspace.json に書かない)
  withStore(() => {
    useAppStore.setState({ unsaved: false })
    useAppStore.getState().setGuideModule('h-1')
    expect(useAppStore.getState()).toMatchObject({ guideModuleId: 'h-1', unsaved: false })
  })
})

/** 2026-12-13 に HTTP 200 と UMD 本体を確認した版。版を変えるときは実在を確かめてからここも更新する */
const VERIFIED_AFRAME = 'https://aframe.io/releases/1.8.0/aframe.min.js'
const VOID_TAGS = new Set(['meta', 'link', 'br', 'img', 'input', 'hr', 'source'])

/** サンプル HTML の構造の問題を返す。開始と終了のタグが入れ子どおりに閉じているかも見る */
function sampleProblems(code: string): string[] {
  const problems: string[] = []
  if (!/^<!DOCTYPE html>\n<html lang="ja">/.test(code)) problems.push('doctype')
  const scripts = [...code.matchAll(/<script src="([^"]+)"><\/script>/g)].map(([, src]) => src)
  if (scripts.length !== 1 || scripts[0] !== VERIFIED_AFRAME) problems.push(`script: ${scripts.join(', ')}`)
  if (/#[0-9a-fA-F]{3,8}\b/.test(code)) problems.push('raw hex')
  const stack: string[] = []
  for (const [tag, closing, name] of code.replace(/<!--[\s\S]*?-->/g, '').replace(/<!DOCTYPE[^>]*>/i, '').matchAll(/<(\/?)([a-zA-Z][\w-]*)[^>]*>/g)) {
    const lower = name.toLowerCase()
    if (VOID_TAGS.has(lower)) continue
    if (!closing) stack.push(lower)
    else if (stack.pop() !== lower) problems.push(`閉じタグの不一致: ${tag}`)
  }
  if (stack.length) problems.push(`閉じていない: ${stack.join(', ')}`)
  for (const name of ['a-scene', 'a-camera', 'a-cursor']) if (!code.includes(`<${name}`)) problems.push(`missing ${name}`)
  return problems
}

it('A10: ships an A-Frame sample that is a well-formed HTML page on a verified CDN with named colors only', () => {
  const samples = guide.GUIDE_MODULES.flatMap(({ codeSample }) => codeSample ? [codeSample] : [])
  expect(samples.length).toBeGreaterThan(0)
  for (const { code } of samples) {
    expect(code).toContain('<a-scene')
    expect(sampleProblems(code)).toEqual([])
  }
  const code = samples[0].code
  expect(sampleProblems(code.replace('</a-scene>', ''))).not.toEqual([])
  expect(sampleProblems(code.replace('</a-box>', ''))).not.toEqual([])
  expect(sampleProblems(code.replace('1.8.0', '9.9.9'))).not.toEqual([])
  expect(sampleProblems(code.replace('color="tomato"', 'color="#ff0000"'))).not.toEqual([])
})

it('B1/B2: ignores malformed or inherited deep link parameters instead of throwing or trusting them', () => {
  withStore(() => {
    const store = () => useAppStore.getState()
    for (const presetParams of [null, undefined, 'guide', 42, ['guide']]) {
      expect(() => store().openDeepLink({ targetTab: 'academy', presetParams } as never), String(presetParams)).not.toThrow()
      expect(store().academyPanel).toBe('curriculum')
      expect(store().deepLinkPayload?.presetParams).toEqual(Array.isArray(presetParams) ? { 0: 'guide' } : {})
      Object.assign(useAppStore.getInitialState(), store())
      expect(() => renderToStaticMarkup(createElement(LearnView))).not.toThrow()
    }
    for (const module of [{ toString: 0 }, ['h-2'], 42, {}, null]) {
      useAppStore.setState({ guideModuleId: null })
      expect(() => store().openDeepLink({ targetTab: 'academy', presetParams: { panel: 'guide', module } } as never)).not.toThrow()
      expect(store()).toMatchObject({ academyPanel: 'guide', guideModuleId: null })
      Object.assign(useAppStore.getInitialState(), store())
      expect(renderToStaticMarkup(createElement(LearnView))).toContain('<h2 class="academy-title" tabindex="-1">VR の仕組み超入門</h2>')
    }
    store().openDeepLink({ targetTab: 'academy', presetParams: { panel: ['guide'] } } as never)
    expect(store().academyPanel).toBe('curriculum')
    store().openDeepLink({ targetTab: 'academy', presetParams: Object.create({ panel: 'guide', module: 'h-1' }) })
    expect(store()).toMatchObject({ academyPanel: 'curriculum', guideModuleId: null })
  })
})

const WORKSPACE_KEYS = [
  'schemaVersion', 'selectedHeadsetId', 'customHeadset', 'completedLessonIds', 'completedProjectIds', 'quizAnswers',
  'drillAnswers', 'drillUserNotes', 'artifacts', 'snapshots', 'benchmarks', 'aiConfig', 'profile',
] as const

it('B4: opening any guide tool link leaves WorkspaceData untouched, even with a custom headset', () => {
  withStore(() => {
    useAppStore.setState({
      selectedHeadsetId: 'custom', unsaved: false,
      customHeadset: { ...CUSTOM_HEADSET, id: 'custom', name: 'Mine', width: 1800, height: 1900, fovHorizontal: 95, fovVertical: 90, refreshRates: [72, 90] },
    })
    const snapshot = () => JSON.stringify(WORKSPACE_KEYS.map((key) => useAppStore.getState()[key]))
    const before = snapshot()
    for (const { toolLinks } of guide.GUIDE_MODULES) {
      for (const { link, label } of toolLinks) {
        useAppStore.getState().openDeepLink(link)
        expect(snapshot(), label).toBe(before)
        expect(useAppStore.getState().unsaved, label).toBe(false)
        // 画面側の書き戻しはストアの呼び出しでは起きないので、受け側コードの条件で確かめる。
        // CalculatorsView の光学パネル(先頭)は表示中の幅、高さ、FOV、Hz を Custom 機材へ setCustomHeadset で書き戻す。
        // LabView は presetParams.headsetId があれば selectHeadset を呼ぶ。
        if (link.targetTab === 'calculators') expect(link.presetParams.panel, label).not.toBe(CALCULATOR_PANELS[0].id)
        expect(link.presetParams, label).not.toHaveProperty('headsetId')
      }
    }
  })
})

it('B7: reports a failed copy with a toast when the clipboard API is missing or rejects', async () => {
  const original = useAppStore.getState()
  try {
    const last = () => useAppStore.getState().toastQueue.at(-1)
    vi.stubGlobal('navigator', {})
    await expect(copyCode('x')).resolves.toBeUndefined()
    expect(last()?.level).toBe('error')
    vi.stubGlobal('navigator', { clipboard: { writeText: () => Promise.reject(new Error('denied')) } })
    await copyCode('x')
    expect(last()?.level).toBe('error')
    vi.stubGlobal('navigator', { clipboard: { writeText: () => Promise.resolve() } })
    await copyCode('x')
    expect(last()).toMatchObject({ level: 'success', message: 'コードをコピーしました' })
  } finally {
    vi.unstubAllGlobals()
    useAppStore.setState(original, true)
  }
})

it('R1: renders glossary and practice panels without stringifying non-string deep link values', () => {
  withStore(() => {
    const term = { toString: 0 } as never
    expect(() => renderGuide({ panel: 'glossary', term })).not.toThrow()
    expect(renderGuide({ panel: 'glossary', term })).toContain('用語の検索と絞り込み')
    useAppStore.getState().openDeepLink({ targetTab: 'academy', presetParams: { panel: term } })
    useAppStore.getState().setAcademyPanel('practice')
    Object.assign(useAppStore.getInitialState(), useAppStore.getState())
    expect(() => renderToStaticMarkup(createElement(LearnView))).not.toThrow()
  })
})

it('R2: forgets the guide return target when browser history changes the workspace', () => {
  withStore(() => {
    const store = () => useAppStore.getState()
    const listeners = new Map<string, () => void>()
    const location = { hash: '' }
    vi.stubGlobal('window', {
      location,
      history: { pushState: (_state: unknown, _title: string, hash: string) => { location.hash = hash } },
      addEventListener: (type: string, listener: () => void) => listeners.set(type, listener),
      removeEventListener: (type: string) => listeners.delete(type),
    })
    try {
      store().openDeepLink(guide.guideLink('h-2'))
      store().openDeepLink(guide.findGuideModule('h-2').toolLinks[0].link)
      const stop = listenWorkspaceHistory(store().restoreTab)
      // 登録直後の同期は同じタブなので、戻り先を消さない
      expect(store().guideReturn).toBe(true)

      location.hash = '#academy'
      listeners.get('popstate')!()
      expect(store()).toMatchObject({ activeTab: 'academy', academyPanel: 'curriculum', guideReturn: false, deepLinkPayload: null })
      store().setActiveTab('lab')
      store().setActiveTab('academy')
      expect(store().academyPanel).toBe('curriculum')

      // Academy 以外へ戻る場合も同じく消す
      store().openDeepLink(guide.guideLink('h-2'))
      store().openDeepLink(guide.findGuideModule('h-2').toolLinks[0].link)
      location.hash = '#dashboard'
      listeners.get('popstate')!()
      expect(store()).toMatchObject({ activeTab: 'dashboard', guideReturn: false })
      stop?.()
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

it('R3: hands focus to the full-screen glossary once per drawer navigation', () => {
  withStore(() => {
    const heading = { focus: vi.fn() } as unknown as HTMLElement
    const input = { focus: vi.fn() } as unknown as HTMLElement
    const link = () => useAppStore.getState().deepLinkPayload

    openGlossaryDrawer('SLAM')
    openFullGlossary('SLAM')
    expect(useGlossaryDrawer.getState().term).toBeNull()
    expect(useAppStore.getState()).toMatchObject({ activeTab: 'academy', academyPanel: 'glossary' })
    expect(link()?.presetParams).toEqual({ panel: 'glossary', term: 'SLAM' })

    focusGlossaryArrival(link(), heading, input)
    expect(heading.focus).toHaveBeenCalledTimes(1)
    expect(input.focus).not.toHaveBeenCalled()
    // Academy 内のタブ切り替えで作り直されても、タブからフォーカスを奪わない
    focusGlossaryArrival(link(), heading, input)
    expect(heading.focus).toHaveBeenCalledTimes(1)

    // 同じ語でも、もう一度ドロワーから来れば改めて移す。見出しが無ければ検索欄へ
    openFullGlossary('SLAM')
    focusGlossaryArrival(link(), null, input)
    expect(input.focus).toHaveBeenCalledTimes(1)

    useAppStore.getState().openDeepLink({ targetTab: 'academy', presetParams: { lesson: 'graphics-3' } })
    focusGlossaryArrival(link(), heading, input)
    focusGlossaryArrival(null, heading, input)
    expect(heading.focus).toHaveBeenCalledTimes(1)
    expect(input.focus).toHaveBeenCalledTimes(1)
  })
})

type FakeEl = { focus: ReturnType<typeof vi.fn>; contains?: (el: unknown) => boolean; querySelector?: (sel: string) => unknown }

/** node 環境用の最小 DOM。main の中身(selector -> 要素)は途中で差し替えられる */
function fakeWorkspace(initial: Record<string, FakeEl> = {}) {
  const body = { focus: vi.fn() }
  const doc = { activeElement: body as unknown, body, querySelector: vi.fn() }
  let inside: Record<string, FakeEl> = initial
  const focusable = (el: FakeEl) => {
    el.focus.mockImplementation(() => {
      doc.activeElement = el
    })
    return el
  }
  const main: FakeEl = focusable({
    focus: vi.fn(),
    contains: (el) => Object.values(inside).includes(el as FakeEl),
    querySelector: (sel) => inside[sel] ?? null,
  })
  Object.values(inside).forEach(focusable)
  doc.querySelector.mockImplementation((sel: string) => (sel === 'main' ? main : null))
  const frames: FrameRequestCallback[] = []
  vi.stubGlobal('document', doc)
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => frames.push(cb))
  const flush = (n = 1) => {
    for (let i = 0; i < n; i++) frames.splice(0).forEach((cb) => cb(0))
  }
  const fill = (next: Record<string, FakeEl>) => {
    inside = next
    Object.values(next).forEach(focusable)
  }
  return { doc, main, flush, fill, frames }
}
const TAB = '[role="tab"][aria-selected="true"]'
const CONTROLS = 'a[href],button:enabled,input:enabled,select:enabled,textarea:enabled,[tabindex="0"]'

it('focusWorkspaceTarget prefers the selected tab, then the first control, and falls back to main only when none exist', () => {
  try {
    const tab = { focus: vi.fn() }
    const button = { focus: vi.fn() }
    const a = fakeWorkspace({ [TAB]: tab, [CONTROLS]: button })
    focusWorkspaceTarget()
    expect(tab.focus).not.toHaveBeenCalled()
    a.flush()
    expect(tab.focus).toHaveBeenCalledTimes(1)
    expect(button.focus).not.toHaveBeenCalled()
    expect(a.main.focus).not.toHaveBeenCalled()

    const only = { focus: vi.fn() }
    const b = fakeWorkspace({ [CONTROLS]: only })
    focusWorkspaceTarget()
    b.flush()
    expect(only.focus).toHaveBeenCalledTimes(1)
    expect(b.main.focus).not.toHaveBeenCalled()

    const c = fakeWorkspace()
    focusWorkspaceTarget()
    c.flush(WORKSPACE_FOCUS_FRAMES - 1)
    expect(c.main.focus).not.toHaveBeenCalled()
    c.flush(5)
    expect(c.main.focus).toHaveBeenCalledTimes(1)
    expect(c.frames).toHaveLength(0)
  } finally {
    vi.unstubAllGlobals()
  }
})

it('focusWorkspaceTarget waits for lazy content, keeps only the latest request, and respects focus set by the destination', () => {
  try {
    // Suspense の Skeleton だけの間は待ち、中身が出たら main ではなく操作要素へ
    const w = fakeWorkspace()
    focusWorkspaceTarget()
    w.flush(3)
    const tab = { focus: vi.fn() }
    w.fill({ [TAB]: tab })
    w.flush()
    expect(tab.focus).toHaveBeenCalledTimes(1)
    expect(w.main.focus).not.toHaveBeenCalled()

    // 連打: 古い要求は何もしない
    const x = fakeWorkspace()
    focusWorkspaceTarget()
    focusWorkspaceTarget()
    const button = { focus: vi.fn() }
    x.fill({ [CONTROLS]: button })
    x.flush()
    expect(button.focus).toHaveBeenCalledTimes(1)

    // 移動先(用語集の見出しなど)が自分でフォーカスを置いた場合は奪わない
    const heading = { focus: vi.fn() }
    const other = { focus: vi.fn() }
    const y = fakeWorkspace({ h2: heading, [CONTROLS]: other })
    y.doc.activeElement = heading
    focusWorkspaceTarget()
    y.flush()
    expect(other.focus).not.toHaveBeenCalled()

    // 待っている間に利用者が別の場所へ動かしたら諦める
    const z = fakeWorkspace()
    focusWorkspaceTarget()
    z.flush()
    z.doc.activeElement = { focus: vi.fn() }
    z.flush(WORKSPACE_FOCUS_FRAMES)
    expect(z.main.focus).not.toHaveBeenCalled()
  } finally {
    vi.unstubAllGlobals()
  }
})

it('AcademyLink and the glossary drawer hand focus to the destination instead of dropping it on body', () => {
  try {
    const tab = { focus: vi.fn() }
    const w = fakeWorkspace({ [TAB]: tab })
    const link = { targetTab: 'calculators', presetParams: {} } as const
    const onNavigate = vi.fn()
    const before = useAppStore.getState().navSeq
    const element = AcademyLink({ link, onNavigate }) as unknown as { props: { onClick: () => void } }
    element.props.onClick()
    expect(onNavigate).toHaveBeenCalledTimes(1)
    expect(useAppStore.getState().activeTab).toBe('calculators')
    expect(useAppStore.getState().navSeq).toBe(before + 1)
    w.flush()
    expect(tab.focus).toHaveBeenCalledTimes(1)

    // ドロワー経由: 閉じるだけで main.focus() を重ねず、AcademyLink 側の移譲に一本化
    const d = fakeWorkspace({ [CONTROLS]: { focus: vi.fn() } })
    openGlossaryDrawer('HMD')
    const viaDrawer = AcademyLink({ link, onNavigate: navigateFromDrawer }) as unknown as { props: { onClick: () => void } }
    viaDrawer.props.onClick()
    expect(useGlossaryDrawer.getState().term).toBeNull()
    expect(d.frames).toHaveLength(1)
    d.flush(WORKSPACE_FOCUS_FRAMES)
    expect(d.main.focus).not.toHaveBeenCalled()
    expect(d.doc.activeElement).not.toBe(d.doc.body)
  } finally {
    vi.unstubAllGlobals()
  }
})
