import { INTERVIEW_DRILLS, QUIZZES, type InterviewDrill, type Question } from '../data/drills'

export interface DailyChallenge {
  /** ローカル日付 YYYY-MM-DD。回答をその日だけ保持するキー */
  day: string
  kind: 'quiz' | 'drill'
  question: Question
  scenario?: string
}

const pool: readonly Question[] = [...QUIZZES, ...INTERVIEW_DRILLS]
const isDrill = (question: Question): question is InterviewDrill => 'scenario' in question

/** 端末のローカル日付で 1 問を決める。同じ日は同じ問題になる */
export function dailyChallenge(date: Date): DailyChallenge {
  const year = date.getFullYear()
  const month = date.getMonth()
  const dayOfMonth = date.getDate()
  const serial = Math.floor(Date.UTC(year, month, dayOfMonth) / 86_400_000)
  // 問題数と互いに素な歩幅で、隣り合う日に同じトラックが続きにくくする
  const question = pool[(((serial * 7) % pool.length) + pool.length) % pool.length]
  const two = (value: number) => String(value).padStart(2, '0')
  return {
    day: `${year}-${two(month + 1)}-${two(dayOfMonth)}`,
    kind: isDrill(question) ? 'drill' : 'quiz',
    question,
    scenario: isDrill(question) ? question.scenario : undefined,
  }
}
