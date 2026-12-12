import { expect, it } from 'vitest'
import { calculateReadiness } from '../readiness'
import { LESSONS } from '../../data/curriculum'
import { INTERVIEW_DRILLS, QUIZZES } from '../../data/drills'
import { SAMPLE_ARTIFACT } from '../../data/samplePortfolio'

const empty = { completedLessonIds: [], quizAnswers: {}, drillAnswers: {} }
const key = (rows: typeof QUIZZES) => Object.fromEntries(rows.map((row) => [row.id, row.correctIndex]))

it('scores empty, partial and full progress with a six-axis profile', () => {
  expect(calculateReadiness(empty)).toMatchObject({ score: 0, rank: 'D', skills: Array(6).fill(expect.objectContaining({ score: 0 })) })
  const partial = calculateReadiness({ ...empty, completedLessonIds: ['optics-1', 'optics-1', 'unknown'],
    quizAnswers: key(QUIZZES.slice(0, 4)) })
  expect(partial.skills[0]).toMatchObject({ trackId: 'optics', completedLessons: 1, score: 35 })
  expect(partial.weakTracks).toHaveLength(3)
  expect(partial.weakTracks.every(({ score }) => score === 0)).toBe(true)
  const completed = calculateReadiness({ completedLessonIds: LESSONS.map(({ id }) => id),
    quizAnswers: key(QUIZZES), drillAnswers: key(INTERVIEW_DRILLS) })
  expect(completed).toMatchObject({ score: 100, rank: 'S', weakTracks: [], interviewPercent: 100 })
})

it('counts own work and verifies attached evidence by ID', () => {
  const sample = { ...SAMPLE_ARTIFACT, snapshotIds: ['snap'], benchmarkIds: ['gpu'] }
  const artifacts = [sample, { ...sample, id: 'mine', isSample: false }, { ...sample, id: 'my-other', isSample: false }]
  const result = calculateReadiness({ ...empty, artifacts, snapshots: [{ id: 'snap' }], benchmarks: [{ id: 'gpu', category: 'gpu' }],
    profile: { name: '氏名', targetRole: 'XR' }, drillAnswers: key(INTERVIEW_DRILLS.slice(0, 10)) })
  expect(result.checklist.every((item) => item.complete)).toBe(true)
  const sampleOnly = calculateReadiness({ ...empty, artifacts: [sample], snapshots: [{ id: 'snap' }], benchmarks: [{ id: 'gpu', category: 'gpu' }] })
  expect(sampleOnly.checklist.every((item) => !item.complete)).toBe(true)
  expect(calculateReadiness({ ...empty, artifacts }).checklist.find(({ id }) => id === 'snapshot')?.complete).toBe(false)
})
