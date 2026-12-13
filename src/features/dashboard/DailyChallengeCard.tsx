import { ArrowRight, CheckCircle, XCircle } from 'lucide-react'
import { app, digits } from '@/components/ui/common'
import { dailyChallenge } from '@/core/dailyChallenge'
import { useAppStore } from '@/store/useAppStore'

export function DailyChallengeCard() {
  const { day, kind, question, scenario } = dailyChallenge(new Date())
  const stored = useAppStore((s) => s.dailyAnswer)
  const choice = stored?.day === day ? stored.choice : undefined
  const answered = choice !== undefined
  const correct = choice === question.correctIndex

  function answer(index: number) {
    const s = app()
    s.answerDaily(day, index)
    const [previous, record] =
      kind === 'quiz' ? [s.quizAnswers[question.id], s.answerQuiz] : [s.drillAnswers[question.id], s.answerDrill]
    // 正解済みの記録を、ここでの誤答で下げない
    if (previous !== question.correctIndex) record(question.id, index)
  }

  return (
    <section aria-labelledby="daily-heading" className="panel pad stack col-span-5">
      <div className="spread">
        <h2 id="daily-heading">{digits('今日の 3 分ドリル')}</h2>
        <small>
          {kind === 'quiz' ? '基礎クイズ' : '面接演習'} <span className="num">{day}</span>
        </small>
      </div>
      {scenario && <p className="text-muted-foreground">{digits(scenario)}</p>}
      <p id="daily-question" className="font-medium">
        {digits(question.question)}
      </p>
      <div className="stack !gap-2" role="group" aria-labelledby="daily-question">
        {question.options.map((option, index) => {
          const right = answered && index === question.correctIndex
          const wrong = answered && index === choice && !correct
          return (
            <button
              key={option}
              className={
                '!justify-start !text-left !whitespace-normal ' +
                (right ? '!border-success' : wrong ? '!border-warning' : '')
              }
              aria-pressed={index === choice}
              disabled={answered && !right && !wrong}
              onClick={() => !answered && answer(index)}
            >
              <kbd>{index + 1}</kbd>
              <span className="flex-1">{digits(option)}</span>
              {right && <CheckCircle aria-label="正解" className="text-success" />}
              {wrong && <XCircle aria-label="不正解" className="text-warning" />}
            </button>
          )
        })}
      </div>
      <div role="status" className="stack !gap-2">
        {answered && (
          <>
            <strong className={'row ' + (correct ? 'text-success' : 'text-warning')}>
              {correct ? <CheckCircle /> : <XCircle />}
              {correct ? '正解' : '不正解'}
            </strong>
            <p>{digits(question.explanation)}</p>
          </>
        )}
      </div>
      {answered && (
        <button
          className="link self-start"
          onClick={() =>
            app().openDeepLink({
              targetTab: 'academy',
              presetParams: { panel: kind === 'quiz' ? 'quizzes' : 'drills', question: question.id },
            })
          }
        >
          Academy で続ける
          <ArrowRight />
        </button>
      )}
    </section>
  )
}
