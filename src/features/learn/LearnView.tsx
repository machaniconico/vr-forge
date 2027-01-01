import { useEffect, useRef, useState } from 'react'
import { CheckCircle, XCircle, Bot, Check } from 'lucide-react'
import { LESSONS, TRACKS, type DeepLink, type TrackId } from '@/data/curriculum'
import { QUIZZES, INTERVIEW_DRILLS, PROFILE_CASES, CODE_CHALLENGES } from '@/data/drills'
import { ACADEMY_GLOSSARY, searchGlossary, type GlossaryLevel } from '@/data/glossary'
import { useAppStore, type AcademyPanel } from '@/store/useAppStore'
import { app, Tabs, useKey, hub, digits } from '@/components/ui/common'
import { EmptyState } from '@/components/ui/EmptyState'
import { LevelBadge, LevelFilter, PlainSummary } from '@/components/ui/glossaryParts'
import { AcademyLink } from './AcademyLink'
import { BeginnerHardwareGuide } from './BeginnerHardwareGuide'
import { LessonArticle } from './LessonArticle'
import { PracticalExercise, WhiteboardExercise } from './PracticalDrills'
import { ProjectView } from './ProjectView'
import { MockInterviewSimulator } from './MockInterviewSimulator'
import './academy.css'

function Curriculum() {
  const done = useAppStore((s) => s.completedLessonIds)
  const [lesson, choose] = useState(
    () => LESSONS.find((l) => l.id === app().deepLinkPayload?.presetParams.lesson) ?? LESSONS[0],
  )
  const complete = done.includes(lesson.id)
  return (
    <div className="academy-layout">
      <aside className="panel scroll p-2" aria-label="レッスン一覧">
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
      </aside>
      <div className="scroll panel" key={lesson.id}>
        <LessonArticle lesson={lesson} complete={complete} />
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
            <AcademyLink link={q.deepLink} />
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
  const panels = ['quizzes', 'drills', 'profiles', 'code-challenges', 'whiteboard', 'mock-interview']
  const [mode, change] = useState(() => {
    const panel = app().deepLinkPayload?.presetParams.panel
    return Math.max(0, panels.indexOf(typeof panel === 'string' ? panel : ''))
  })
  return (
    <div className="academy-practice column flex-1">
      <Tabs names={['基礎クイズ (24)', '面接シナリオ (12)', 'プロファイル読解 (6)', 'バグ修正 (6)', 'ホワイトボード (6)', '模擬面接']}
        index={mode} change={change}>
        <section className="panel scroll" key={mode}>
          {mode < 2 && <div className="reading academy-article"><Exercise interview={mode === 1} /></div>}
          {mode === 2 && <PracticalExercise items={PROFILE_CASES} />}
          {mode === 3 && <PracticalExercise items={CODE_CHALLENGES} />}
          {mode === 4 && <WhiteboardExercise />}
          {mode === 5 && <div className="max-w-[1080px] mx-auto px-4"><MockInterviewSimulator /></div>}
        </section>
      </Tabs>
    </div>
  )
}

const glossaryById = new Map(ACADEMY_GLOSSARY.map((entry) => [entry.id, entry]))
/** フォーカスを渡し終えた deepLink。タブの切り替えで用語集が作り直されても奪い直さない */
const focusedLinks = new WeakSet<DeepLink>()

/** 辞書ドロワーの全画面表示は遷移元のボタンが消えるので、移動先の見出し(無ければ検索欄)へ一度だけ移す */
export function focusGlossaryArrival(link: DeepLink | null, heading: HTMLElement | null, input: HTMLElement | null) {
  if (link?.presetParams.panel !== 'glossary' || focusedLinks.has(link)) return
  focusedLinks.add(link)
  ;(heading ?? input)?.focus()
}

function Glossary() {
  const term = app().deepLinkPayload?.presetParams.term
  const initial = typeof term === 'string' ? term : ''
  const [query, set] = useState(glossaryById.has(initial) ? '' : initial)
  const [category, change] = useState<TrackId>()
  const [level, setLevel] = useState<GlossaryLevel>()
  const [id, select] = useState(initial)
  const input = useRef<HTMLInputElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const moveFocus = useRef(false)
  const results = useRef<HTMLDivElement>(null)

  useKey((e) => {
    if (e.key === '/' && !(e.target instanceof Element && e.target.closest('input, textarea, select, [contenteditable]'))) {
      e.preventDefault()
      input.current?.focus()
    }
  })

  // Modal がフォーカスを戻そうとした後に動かすため useEffect を使う
  useEffect(() => focusGlossaryArrival(app().deepLinkPayload, heading.current, input.current), [])

  const entries = searchGlossary(query, category, level, ACADEMY_GLOSSARY)
  const current = entries.find((entry) => entry.id === id) ?? entries[0]
  useEffect(() => {
    if (!moveFocus.current) return
    moveFocus.current = false
    heading.current?.focus()
    results.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [current?.id])

  const hop = (relatedId: string) => {
    if (relatedId === current?.id) return
    moveFocus.current = true
    set('')
    change(undefined)
    setLevel(undefined)
    select(relatedId)
  }

  return (
    <div className="academy-layout">
      <aside className="panel column min-h-0 p-2" aria-label="用語の検索と絞り込み">
        <div className="stack px-2 py-2">
          <label className="field">用語検索 <input ref={input} type="search" value={query} onChange={(e) => set(e.target.value)} /></label>
          <LevelFilter value={level} change={setLevel} />
          <label className="field">カテゴリ
            <select value={category ?? ''} onChange={(e) => change((e.target.value as TrackId) || undefined)}>
              <option value="">全カテゴリ</option>
              {TRACKS.map((track) => <option key={track.id} value={track.id}>{track.shortTitle}</option>)}
            </select>
          </label>
          <span className="num" role="status">{entries.length} 件</span>
        </div>
        <div className="scroll min-h-0" ref={results}>
          {entries.map((entry) => (
            <button className="list" key={entry.id} aria-current={current?.id === entry.id} onClick={() => {
              if (current?.id === entry.id) heading.current?.focus()
              else { moveFocus.current = true; select(entry.id) }
            }}>
              <span>{entry.term}</span>
              <span className="ml-auto"><LevelBadge level={entry.level} /></span>
            </button>
          ))}
        </div>
      </aside>
      <section className="panel scroll" aria-label="用語の詳細" key={current?.id ?? 'empty'}>
        {current ? (
          <article className="reading academy-article">
            <div className="row flex-wrap">
              <h2 className="academy-title" ref={heading} tabIndex={-1}>{current.term}</h2>
              <LevelBadge level={current.level} />
            </div>
            {current.aliases && <small className="text-muted-foreground">{current.aliases}</small>}
            <PlainSummary text={current.plainSummary} />
            <p>{digits(current.definition)}</p>
            <section className="academy-section">
              <h3>現場で問題になる理由</h3>
              <p>{digits(current.whyItMatters)}</p>
              <div className="row flex-wrap">
                <AcademyLink link={current.deepLink} />
                {current.sourceUrl && <a href={current.sourceUrl} target="_blank" rel="noreferrer">一次資料</a>}
              </div>
            </section>
            <section className="academy-section">
              <h3>関連用語</h3>
              <div className="row flex-wrap">
                {current.relatedIds.map((relatedId) => (
                  <button key={relatedId} onClick={() => hop(relatedId)}>{glossaryById.get(relatedId)?.term}</button>
                ))}
              </div>
            </section>
          </article>
        ) : (
          <EmptyState message={query ? `「${query}」に一致する用語はありません` : 'この条件に一致する用語はありません'} label="絞り込みを解除"
            action={() => { set(''); change(undefined); setLevel(undefined); input.current?.focus() }} />
        )}
      </section>
    </div>
  )
}

const panels: AcademyPanel[] = ['curriculum', 'guide', 'practice', 'glossary', 'projects']

export default function LearnView() {
  const panel = useAppStore((s) => s.academyPanel)
  const setPanel = useAppStore((s) => s.setAcademyPanel)
  return (
    <div className="academy column flex-1">
      <Tabs names={['カリキュラム', '入門・機材ガイド', '演習＆技術面接', '用語集', '実践課題']} index={panels.indexOf(panel)} change={(index) => setPanel(panels[index])}>
        {panel === 'curriculum' ? <Curriculum /> : panel === 'guide' ? <BeginnerHardwareGuide /> : panel === 'practice' ? <Practice /> : panel === 'glossary' ? <Glossary /> : <ProjectView />}
      </Tabs>
    </div>
  )
}
