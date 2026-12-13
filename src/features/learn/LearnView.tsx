import { useRef, useState } from 'react'
import { ArrowRight, CheckCircle, XCircle, Bot, Check } from 'lucide-react'
import { LESSONS, TRACKS, type TrackId, type DeepLink } from '@/data/curriculum'
import { workspaceName } from '@/data/catalog'
import { QUIZZES, INTERVIEW_DRILLS } from '@/data/drills'
import { searchGlossary } from '@/data/glossary'
import { useAppStore } from '@/store/useAppStore'
import { app, Tabs, useKey, hub, digits } from '@/components/ui/common'
import { EmptyState } from '@/components/ui/EmptyState'
function Link({ link }: { link: DeepLink }) {
  return (
    <button className="link" onClick={() => app().openDeepLink(link)}>
      {digits(workspaceName(link.targetTab))} を開く
      <ArrowRight />
    </button>
  )
}
function Curriculum() {
  const done = useAppStore((s) => s.completedLessonIds)
  const [lesson, choose] = useState(
    () => LESSONS.find((l) => l.id === app().deepLinkPayload?.presetParams.lesson) ?? LESSONS[0],
  )
  const complete = done.includes(lesson.id)
  return (
    <div className="split" style={{ gridTemplateColumns: '260px 1fr' }}>
      <div className="panel scroll p-2">
        {TRACKS.map((t) => {
          const items = LESSONS.filter((l) => l.trackId === t.id)
          return (
            <details key={t.id} open={lesson.trackId === t.id}>
              <summary title={t.title}>
                {t.shortTitle}
                <span className="num float-right text-muted-foreground">
                  {items.filter((l) => done.includes(l.id)).length} / {items.length}
                </span>
              </summary>
              {items.map((l) => (
                <button
                  className="list"
                  key={l.id}
                  onClick={() => choose(l)}
                  aria-current={lesson.id === l.id}
                >
                  <span>{digits(l.title)}</span>
                  {done.includes(l.id) && <Check className="ml-auto text-success" aria-label="完了" />}
                </button>
              ))}
            </details>
          )
        })}
      </div>
      <div className="scroll panel pad">
        <article className="reading max-w-[40em] mx-auto stack py-5" key={lesson.id}>
          <h2 className="!text-[24px]">{digits(lesson.title)}</h2>
          <p>{digits(lesson.body)}</p>
          <h2 className="pt-4 border-t">{digits(lesson.objective)}</h2>
          <p>{digits(lesson.exercise)}</p>
          <div className="spread">
            <Link link={lesson.deepLink} />
            <button
              className={complete ? 'text-success' : 'primary'}
              aria-pressed={complete}
              onClick={() => app().setLessonCompleted(lesson.id, !complete)}
            >
              <CheckCircle />
              {complete ? '完了済み' : '完了にする'}
            </button>
          </div>
        </article>
      </div>
    </div>
  )
}
function Exercise({ interview }: { interview: boolean }) {
  const quizAnswers = useAppStore((s) => s.quizAnswers),
    drillAnswers = useAppStore((s) => s.drillAnswers),
    drillUserNotes = useAppStore((s) => s.drillUserNotes),
    items = interview ? INTERVIEW_DRILLS : QUIZZES
  const [index, go] = useState(() =>
      Math.max(0, items.findIndex((item) => item.id === app().deepLinkPayload?.presetParams.question)),
    ),
    [choice, select] = useState<number>(),
    [answered, set] = useState(false)
  const q = items[index],
    d = interview ? INTERVIEW_DRILLS[index] : undefined,
    correct = choice === q.correctIndex,
    note = drillUserNotes[q.id] ?? ''
  function answer() {
    if (choice !== undefined && !answered) {
      ;(interview ? app().answerDrill : app().answerQuiz)(q.id, choice)
      set(true)
    }
  }
  function next(i: number) {
    go(i)
    select(undefined)
    set(false)
  }
  useKey((e) => {
    if (
      e.ctrlKey ||
      e.altKey ||
      e.metaKey ||
      (e.target as HTMLElement).matches('textarea,select,input:not([type=radio])')
    )
      return
    if (!answered && /^[1-4]$/.test(e.key)) {
      select(+e.key - 1)
      document.querySelectorAll<HTMLInputElement>('input[name=answer]')[+e.key - 1]?.focus()
    }
    if (e.key === 'Enter' && !answered && !(e.target as HTMLElement).matches('button')) {
      e.preventDefault()
      answer()
    }
    if (e.key.toLowerCase() === 'n' && answered) next((index + 1) % items.length)
  })
  return (
    <article className="stack" key={index}>
      <label>
        設問
        <select className="num" value={index} onChange={(e) => next(+e.target.value)}>
          {items.map((item, i) => (
            <option key={item.id} value={i}>
              {i + 1} / {items.length}{' '}
              {item.id in (interview ? drillAnswers : quizAnswers) ? '回答済み' : ''}
            </option>
          ))}
        </select>
      </label>
      {d && <p>{digits(d.scenario)}</p>}
      <h2 id="question">{digits(q.question)}</h2>
      <fieldset className="stack" aria-labelledby="question">
        {q.options.map((o, i) => (
          <label key={i} className="panel p-3 !text-foreground">
            <input
              type="radio"
              className="rounded-full not-checked:appearance-none not-checked:bg-transparent not-checked:border not-checked:border-border-strong"
              name="answer"
              disabled={answered}
              checked={choice === i}
              onChange={() => select(i)}
            />
            <kbd className="num border border-border-strong rounded-[4px] px-1 py-0.5">{i + 1}</kbd>
            <span>{digits(o)}</span>
            {answered && q.correctIndex === i && <CheckCircle aria-label="正解" className="text-success" />}
          </label>
        ))}
      </fieldset>
      {d && (
        <>
          <label className="field">
            回答メモ
            <textarea
              className="num"
              rows={3}
              value={note}
              onChange={(e) => app().setDrillUserNote(q.id, e.target.value)}
            />
          </label>
          <button
            className="self-start"
            disabled={!note.trim()}
            onClick={() =>
              hub(['VR 採用面接官として回答を添削してください。', d.scenario, q.question, note].join('\n'))
            }
          >
            <Bot />
            面接官として添削
          </button>
        </>
      )}
      {answered ? (
        <>
          <strong role="status" className={'row ' + (correct ? 'text-success' : 'text-warning')}>
            {correct ? <CheckCircle /> : <XCircle />}
            {correct ? '正解' : '不正解'}
          </strong>
          {(!d || q.explanation !== d.modelAnswer) && <p>{digits(q.explanation)}</p>}
          {d && (
            <dl>
              <dt>面接官の意図</dt>
              <dd className="mb-4">{digits(d.interviewerIntent)}</dd>
              <dt>模範回答</dt>
              <dd>{digits(d.modelAnswer)}</dd>
            </dl>
          )}
          <div className="spread">
            <Link link={q.deepLink} />
            <button className="primary" onClick={() => next((index + 1) % items.length)}>
              次へ (N)
            </button>
          </div>
        </>
      ) : (
        <button className="primary self-end" disabled={choice === undefined} onClick={answer}>
          回答 (Enter)
        </button>
      )}
    </article>
  )
}
function Practice() {
  const [interview, change] = useState(app().deepLinkPayload?.presetParams.panel === 'drills')
  return (
    <section className="scroll panel pad">
      <div className="stack mx-auto max-w-[46em]">
        <div className="row">
          {['基礎クイズ', '面接シナリオ'].map((title, i) => (
            <button key={title} aria-pressed={!!i === interview} onClick={() => change(!!i)}>
              {title}
              <span className="num">{i ? INTERVIEW_DRILLS.length : QUIZZES.length}</span>
            </button>
          ))}
        </div>
        <Exercise key={String(interview)} interview={interview} />
      </div>
    </section>
  )
}
function Glossary() {
  const [query, set] = useState(() => String(app().deepLinkPayload?.presetParams.term ?? '')),
    [category, change] = useState<TrackId>(),
    ref = useRef<HTMLInputElement>(null)
  useKey((e) => {
    if (e.key === '/' && e.target !== ref.current) {
      e.preventDefault()
      ref.current?.focus()
    }
  })
  const entries = searchGlossary(query, category)
  return (
    <div className="stack flex-1">
      <div className="row">
        <label>
          用語検索
          <input ref={ref} type="search" value={query} onChange={(e) => set(e.target.value)} />
          <kbd>/</kbd>
        </label>
        <select
          aria-label="カテゴリ"
          value={category ?? ''}
          onChange={(e) => change((e.target.value as TrackId) || undefined)}
        >
          <option value="">全カテゴリ</option>
          {TRACKS.map((t) => (
            <option key={t.id} value={t.id}>
              {t.shortTitle}
            </option>
          ))}
        </select>
        <span className="num">{entries.length} 件</span>
      </div>
      <div className="panel scroll pad">
        {entries.length ? (
          <dl>
            {entries.map((t) => (
              <div className="grid grid-cols-[190px_1fr] gap-4 py-3 border-b" key={t.term}>
                <dt>{digits(t.term)}</dt>
                <dd>{digits(t.definition)}</dd>
              </div>
            ))}
          </dl>
        ) : (
          <EmptyState
            message={'「' + query + '」に一致する用語はありません'}
            label="絞り込みを解除"
            action={() => {
              set('')
              change(undefined)
            }}
          />
        )}
      </div>
    </div>
  )
}
export default function LearnView() {
  const [index, set] = useState(() => {
    const panel = app().deepLinkPayload?.presetParams.panel
    return panel === 'drills' || panel === 'quizzes' ? 1 : panel === 'glossary' ? 2 : 0
  })
  return (
    <Tabs names={['カリキュラム', '演習＆技術面接', '用語集']} index={index} change={set}>
      {index === 0 ? <Curriculum /> : index === 1 ? <Practice /> : <Glossary />}
    </Tabs>
  )
}
