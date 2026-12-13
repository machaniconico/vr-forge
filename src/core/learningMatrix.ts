import { LESSON_INDEX as LESSONS, TRACKS, type DeepLink, type TrackId } from '../data/curriculumIndex'
import { INTERVIEW_DRILLS, QUIZZES, type Question } from '../data/drills'
import type { ReadinessInput } from './readiness'

export type CellState = 'done' | 'wrong' | 'todo'
export type CellKind = 'lesson' | 'quiz' | 'drill'
export interface MatrixCell {
  id: string
  kind: CellKind
  /** トラック内の 1 始まりの番号 */
  number: number
  title: string
  state: CellState
  deepLink: DeepLink
}
export interface MatrixRow {
  trackId: TrackId
  label: string
  cells: MatrixCell[]
}
export const KIND_LABEL: Readonly<Record<CellKind, string>> = { lesson: 'レッスン', quiz: 'クイズ', drill: '演習' }
export const STATE_LABEL: Readonly<Record<CellState, string>> = { done: '完了', wrong: '誤答', todo: '未着手' }

/** 6 トラック x (レッスン 4 + クイズ 4 + 演習 2) = 60 マス */
export function learningMatrix(
  input: Pick<ReadinessInput, 'completedLessonIds' | 'quizAnswers' | 'drillAnswers'>,
): MatrixRow[] {
  const completed = new Set(input.completedLessonIds)
  const questions = (
    kind: 'quiz' | 'drill',
    items: readonly Question[],
    answers: Readonly<Record<string, number>>,
    trackId: TrackId,
  ): MatrixCell[] =>
    items
      .filter((item) => item.trackId === trackId)
      .map((item, index) => ({
        id: item.id,
        kind,
        number: index + 1,
        title: item.question,
        state: answers[item.id] === undefined ? 'todo' : answers[item.id] === item.correctIndex ? 'done' : 'wrong',
        deepLink: {
          targetTab: 'academy',
          presetParams: { panel: kind === 'quiz' ? 'quizzes' : 'drills', question: item.id },
        },
      }))

  return TRACKS.map((track) => ({
    trackId: track.id,
    label: track.shortTitle,
    cells: [
      ...LESSONS.filter((lesson) => lesson.trackId === track.id).map(
        (lesson, index): MatrixCell => ({
          id: lesson.id,
          kind: 'lesson',
          number: index + 1,
          title: lesson.title,
          state: completed.has(lesson.id) ? 'done' : 'todo',
          deepLink: { targetTab: 'academy', presetParams: { lesson: lesson.id } },
        }),
      ),
      ...questions('quiz', QUIZZES, input.quizAnswers, track.id),
      ...questions('drill', INTERVIEW_DRILLS, input.drillAnswers, track.id),
    ],
  }))
}
