import { str, strings } from './workspaceData'
import { LESSON_INDEX as LESSONS, TRACKS, type DeepLink, type TrackId } from '../data/curriculumIndex'
import { INTERVIEW_DRILLS, QUIZZES } from '../data/drills'

export interface ReadinessInput {
  completedLessonIds: readonly string[]
  quizAnswers: Readonly<Record<string, number>>
  drillAnswers: Readonly<Record<string, number>>
  artifacts?: readonly { code: string; snapshotIds: readonly string[]; benchmarkIds: readonly string[]; isSample: boolean }[]
  snapshots?: readonly { id: string; sceneId?: string }[]
  benchmarks?: readonly { id: string; category: string }[]
  profile?: { name: string; targetRole: string }
}
export interface SkillScore {
  trackId: TrackId
  label: string
  score: number
  completedLessons: number
  correctQuizzes: number
  correctDrills: number
}
export interface SubmissionCheck { id: string; label: string; complete: boolean; deepLink: DeepLink }
/** Rank の下限点。焼き色ゲージの 5 段もこの境界を使う */
export const RANKS = [
  { rank: 'D', min: 0 },
  { rank: 'C', min: 40 },
  { rank: 'B', min: 65 },
  { rank: 'A', min: 80 },
  { rank: 'S', min: 90 },
] as const
export type Rank = typeof RANKS[number]['rank']

export const rankOf = (score: number): Rank => RANKS.reduce<Rank>((found, step) => (score >= step.min ? step.rank : found), 'D')

/** 次の Rank と必要点。S 到達後は null */
export function nextRank(score: number): { rank: Rank; points: number } | null {
  const step = RANKS.find((item) => item.min > score)
  return step ? { rank: step.rank, points: step.min - score } : null
}

export function calculateReadiness(input: ReadinessInput) {
  const completed = new Set(input.completedLessonIds)
  const skills: SkillScore[] = TRACKS.map((track) => {
    const lessons = LESSONS.filter((lesson) => lesson.trackId === track.id)
    const quizzes = QUIZZES.filter((quiz) => quiz.trackId === track.id)
    const drills = INTERVIEW_DRILLS.filter((drill) => drill.trackId === track.id)
    const completedLessons = lessons.filter((lesson) => completed.has(lesson.id)).length
    const correctQuizzes = quizzes.filter((quiz) => input.quizAnswers[quiz.id] === quiz.correctIndex).length
    const correctDrills = drills.filter((drill) => input.drillAnswers[drill.id] === drill.correctIndex).length
    const score = Math.round(40 * completedLessons / lessons.length + 25 * correctQuizzes / quizzes.length + 35 * correctDrills / drills.length)
    return { trackId: track.id, label: track.shortTitle, score, completedLessons, correctQuizzes, correctDrills }
  })
  const score = Math.round(skills.reduce((sum, skill) => sum + skill.score, 0) / skills.length)
  const interviewPercent = 100 * skills.reduce((sum, skill) => sum + skill.correctDrills, 0) / INTERVIEW_DRILLS.length
  const weakTracks = skills.filter((skill) => skill.score < 80).sort((a, b) => a.score - b.score).slice(0, 3)
  const ownArtifacts = input.artifacts?.filter((artifact) => artifact && !artifact.isSample) ?? []
  const snapshotIds = new Set(input.snapshots?.filter((item) => item && item.sceneId !== 'external').map((item) => item.id))
  const benchmarkIds = new Set(input.benchmarks?.filter((item) => item && ['gpu', 'graphics', 'frame-budget', 'optimization'].includes(item.category)).map((item) => item.id))
  const checklist: SubmissionCheck[] = [
    { id: 'profile', label: '氏名と志望職種を記入', complete: Boolean(str(input.profile?.name).trim() && str(input.profile?.targetRole).trim()),
      deepLink: { targetTab: 'portfolio', presetParams: { panel: 'profile' } } },
    { id: 'code', label: '実務コード作品を 2 件登録', complete: ownArtifacts.filter((item) => str(item.code).trim()).length >= 2,
      deepLink: { targetTab: 'studio', presetParams: { panel: 'code' } } },
    { id: 'benchmark', label: 'GPU 最適化ベンチマークを添付', complete: ownArtifacts.some((item) => strings(item.benchmarkIds).some((id) => benchmarkIds.has(id))),
      deepLink: { targetTab: 'calculators', presetParams: { panel: 'frame-budget' } } },
    { id: 'snapshot', label: '3D 実験室の画像を添付', complete: ownArtifacts.some((item) => strings(item.snapshotIds).some((id) => snapshotIds.has(id))),
      deepLink: { targetTab: 'lab', presetParams: {} } },
    { id: 'interview', label: '面接演習で 80% 以上正解', complete: interviewPercent >= 80,
      deepLink: { targetTab: 'academy', presetParams: { panel: 'drills' } } },
  ]
  return { score, rank: rankOf(score), skills, weakTracks, interviewPercent, checklist }
}
