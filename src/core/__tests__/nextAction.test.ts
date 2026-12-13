import { describe, expect, it } from 'vitest'
import { LESSONS } from '../../data/curriculum'
import { INTERVIEW_DRILLS, QUIZZES } from '../../data/drills'
import { nextAction, type NextActionInput } from '../nextAction'

const empty: NextActionInput = { completedLessonIds: [], quizAnswers: {}, drillAnswers: {} }
const correct = (items: typeof QUIZZES | typeof INTERVIEW_DRILLS) =>
  Object.fromEntries(items.map((item) => [item.id, item.correctIndex]))
const studied: NextActionInput = {
  completedLessonIds: LESSONS.map((lesson) => lesson.id),
  quizAnswers: correct(QUIZZES),
  drillAnswers: correct(INTERVIEW_DRILLS),
}
const work = {
  code: 'code',
  isSample: false,
  snapshotIds: ['shot'],
  benchmarkIds: ['bench'],
}
const submitted: NextActionInput = {
  ...studied,
  profile: { name: '作者', targetRole: 'XR Engineer' },
  artifacts: [work, work],
  snapshots: [{ id: 'shot', sceneId: 'stereo' }],
  benchmarks: [{ id: 'bench', category: 'gpu' }],
}

describe('nextAction', () => {
  it('returns the first lesson for an empty workspace', () => {
    expect(nextAction(empty)).toMatchObject({
      kind: 'first-lesson',
      deepLink: { targetTab: 'academy', presetParams: { lesson: LESSONS[0].id } },
    })
  })

  it('prefers a persistence error over learning', () => {
    expect(nextAction({ ...empty, persistenceError: '保存できません' })).toMatchObject({
      kind: 'retry-save',
      deepLink: null,
    })
    expect(nextAction({ ...submitted, persistenceError: '保存できません' }).kind).toBe('retry-save')
  })

  it('picks the next incomplete lesson of the weakest track', () => {
    // graphics 以外は全レッスン完了、graphics は 1 件だけ完了
    const completed = LESSONS.filter((lesson) => lesson.trackId !== 'graphics' || lesson.id === 'graphics-1').map(
      (lesson) => lesson.id,
    )
    expect(nextAction({ ...studied, completedLessonIds: completed })).toMatchObject({
      kind: 'lesson',
      deepLink: { targetTab: 'academy', presetParams: { lesson: 'graphics-2' } },
    })
  })

  it('moves to the next weakest track when the weakest has no lesson left', () => {
    // 最弱は spatial(クイズ・演習が未回答)だがレッスンは全完了。未完了が残る optics を返す
    const without = <T>(answers: Record<string, T>, ids: string[]) =>
      Object.fromEntries(Object.entries(answers).filter(([id]) => !ids.includes(id)))
    const spatial = [...QUIZZES, ...INTERVIEW_DRILLS].filter((q) => q.trackId === 'spatial').map((q) => q.id)
    const result = nextAction({
      completedLessonIds: studied.completedLessonIds.filter((id) => id !== 'optics-4'),
      quizAnswers: without(studied.quizAnswers as Record<string, number>, spatial),
      drillAnswers: without(studied.drillAnswers as Record<string, number>, spatial),
    })
    expect(result.deepLink?.presetParams.lesson).toBe('optics-4')
  })

  it('points at the first incomplete submission check after all lessons', () => {
    expect(nextAction(studied)).toMatchObject({
      kind: 'checklist',
      deepLink: { targetTab: 'portfolio', presetParams: { panel: 'profile' } },
    })
  })

  it('falls back to export when everything is complete', () => {
    expect(nextAction(submitted)).toMatchObject({
      kind: 'export',
      deepLink: { targetTab: 'portfolio', presetParams: { action: 'export', format: 'html' } },
    })
  })
})

it('opens the first practical project from the dashboard after the last lesson', () => {
  expect(nextAction({ ...studied, completedProjectIds: [] })).toMatchObject({
    kind: 'project',
    deepLink: { targetTab: 'academy', presetParams: { panel: 'projects', project: 'readable-ui' } },
  })
  expect(nextAction({ ...studied, completedProjectIds: ['readable-ui'] }).kind).toBe('checklist')
})
