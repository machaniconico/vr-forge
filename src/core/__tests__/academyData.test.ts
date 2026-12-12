import { expect, it } from 'vitest'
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
