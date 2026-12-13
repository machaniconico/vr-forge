import { LESSON_INDEX as LESSONS, type DeepLink } from '../data/curriculumIndex'
import { PROJECTS, projectLink } from '../data/projects'
import { calculateReadiness, type ReadinessInput } from './readiness'

export type NextActionKind = 'retry-save' | 'first-lesson' | 'lesson' | 'checklist' | 'project' | 'export'
export interface NextAction {
  kind: NextActionKind
  title: string
  reason: string
  actionLabel: string
  /** retry-save は画面遷移せず保存を再試行するため null */
  deepLink: DeepLink | null
}
export interface NextActionInput extends ReadinessInput {
  persistenceError?: string | null
  completedProjectIds?: readonly string[]
}

const lessonLink = (id: string): DeepLink => ({ targetTab: 'academy', presetParams: { lesson: id } })

/** 保存エラー > 初回レッスン > 最弱トラックの未完了レッスン > 初回実践課題 > 未完了の提出チェック > 提出出力 */
export function nextAction(input: NextActionInput): NextAction {
  if (input.persistenceError) {
    return {
      kind: 'retry-save',
      title: '保存エラーを解消する',
      reason: '変更がまだ保存されていません。',
      actionLabel: '保存を再試行',
      deepLink: null,
    }
  }
  const untouched =
    !input.completedLessonIds.length &&
    !Object.keys(input.quizAnswers).length &&
    !Object.keys(input.drillAnswers).length
  if (untouched) {
    const first = LESSONS[0]
    return {
      kind: 'first-lesson',
      title: first.title,
      reason: '最初のレッスンから始めます。',
      actionLabel: 'レッスンを開く',
      deepLink: lessonLink(first.id),
    }
  }
  const { skills, checklist } = calculateReadiness(input)
  const completed = new Set(input.completedLessonIds)
  for (const skill of [...skills].sort((a, b) => a.score - b.score)) {
    const lesson = LESSONS.find((item) => item.trackId === skill.trackId && !completed.has(item.id))
    if (lesson) {
      return {
        kind: 'lesson',
        title: lesson.title,
        reason: `重点トラック「${skill.label}」は ${skill.score} 点です。`,
        actionLabel: '再開する',
        deepLink: lessonLink(lesson.id),
      }
    }
  }
  const completedProjects = input.completedProjectIds
  const project = completedProjects &&
    PROJECTS.find((item) => !completedProjects.includes(item.id))
  if (project && !completedProjects.length) {
    return {
      kind: 'project',
      title: project.title,
      reason: 'レッスンの知識を、計算・実験・提出資料で検証します。',
      actionLabel: '実践課題を開く',
      deepLink: projectLink(project.id),
    }
  }
  const pending = checklist.find((item) => !item.complete)
  if (pending) {
    return {
      kind: 'checklist',
      title: pending.label,
      reason: '全レッスン完了。提出に必要な証拠が残っています。',
      actionLabel: '取りかかる',
      deepLink: pending.deepLink,
    }
  }
  return {
    kind: 'export',
    title: '提出物を書き出す',
    reason: '提出チェックはすべて完了しています。',
    actionLabel: '書き出しへ',
    deepLink: { targetTab: 'portfolio', presetParams: { action: 'export', format: 'html' } },
  }
}
