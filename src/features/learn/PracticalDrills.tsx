import { useId, useState } from 'react'
import { Bot, CheckCircle, XCircle } from 'lucide-react'
import { app, digits, hub } from '@/components/ui/common'
import { calculateFrameBudget } from '@/core/optics'
import {
  whiteboardPrompt,
  WHITEBOARD_PROMPTS,
  type CodeChallenge,
  type ProfileCase,
} from '@/data/drills'
import { CodeHighlight } from '@/features/studio/CodeHighlight'
import { useAppStore } from '@/store/useAppStore'
import { AcademyLink } from './AcademyLink'

function LessonLink({ lessonId }: { lessonId: string }) {
  return <AcademyLink link={{ targetTab: 'academy', presetParams: { lesson: lessonId } }} label="解説レッスンを開く" />
}

function CasePicker<T extends { id: string; title: string }>({
  items, index, select, answered,
}: { items: readonly T[]; index: number; select: (index: number) => void; answered?: (id: string) => boolean }) {
  return (
    <label className="field">
      設問を選択
      <select value={index} onChange={(e) => select(Number(e.target.value))}>
        {items.map((item, i) => (
          <option key={item.id} value={i}>
            {i + 1} / {items.length} · {item.title}{answered?.(item.id) ? '（回答済み）' : ''}
          </option>
        ))}
      </select>
    </label>
  )
}

function ProfileFigure({ item }: { item: ProfileCase }) {
  const budget = calculateFrameBudget(item.hz).frameMs
  const values = item.timelineMs
  const scale = Math.max(...values, budget)
  const gridTemplateColumns = `repeat(${values.length}, minmax(0, 1fr))`
  const metrics = [
    ['CPU 実作業 p95', `${item.cpuMs} ms`],
    ['GPU p95', `${item.gpuMs} ms`],
    ['コンポジタ p95', `${item.compositorMs} ms`],
    ['AppSW 合成率', `${item.appSwPercent}%`],
    ['VRAM 要求 / 予算', `${item.vramGb} / ${item.vramBudgetGb} GB`],
  ]
  return (
    <figure className="academy-case">
      <figcaption>模擬プロファイル · {digits(item.hz + ' Hz / 表示周期 ' + budget.toFixed(2) + ' ms')}</figcaption>
      <dl className="academy-parameters">
        {metrics.map(([label, value]) => <div key={label}><dt>{label}</dt><dd className="num">{value}</dd></div>)}
      </dl>
      <div className="overflow-x-auto" tabIndex={0} role="group" aria-label={item.timelineLabel}>
        <div className="min-w-[22rem]">
          <div className="academy-wave" style={{ display: 'grid', gridTemplateColumns }} aria-hidden>
            <div className="academy-threshold" style={{ bottom: `${100 * budget / scale}%` }} />
            {values.map((value, i) => (
              <span key={i} className={value > budget ? 'academy-wave-over' : ''} style={{ height: `${100 * value / scale}%` }} />
            ))}
          </div>
          <ol aria-label="各サンプルの時間（ミリ秒）" className="grid list-none gap-1 pt-1" style={{ gridTemplateColumns }}>
            {values.map((value, i) => <li key={i} className="text-center num tabular-nums text-xs">{value.toFixed(1)}</li>)}
          </ol>
        </div>
      </div>
      <p className="academy-wave-caption">{item.timelineLabel}（ms） · 破線は表示周期</p>
      {item.appSwPercent === 50 && (
        <p>合成を挟むため、実描画は {item.hz / 2} FPS。アプリ周期は <span className="num">{(budget * 2).toFixed(2)} ms</span>。</p>
      )}
    </figure>
  )
}

function PracticalQuestionForm({ item, saved }: { item: ProfileCase | CodeChallenge; saved?: number }) {
  const fieldId = useId()
  const [choice, choose] = useState(saved)
  const [review, setReview] = useState(saved !== undefined)
  const code = 'code' in item ? item : null
  return (
    <>
      <h2 className="academy-title">{item.title}</h2>
      <p>{digits(item.scenario)}</p>
      {'timelineMs' in item && <ProfileFigure item={item} />}
      {code && (
        <figure className="academy-code">
          <figcaption>調査対象 · {code.language}</figcaption>
          <CodeHighlight code={code.code} language={code.language} label="調査対象のコード" />
        </figure>
      )}
      <form className="stack" onSubmit={(e) => {
        e.preventDefault()
        if (choice === undefined) return
        app().answerDrill(item.id, choice)
        setReview(true)
      }}>
        <fieldset className="stack" disabled={review}>
          <legend>{code ? '原因箇所と修正方針を選ぶ' : 'ボトルネックと打ち手を選ぶ'}</legend>
          {item.options.map((option, i) => (
            <label className="academy-choice" key={option}>
              <input type="radio" name={fieldId} checked={choice === i} onChange={() => choose(i)} />
              {digits(option)}
              {review && item.correctIndex === i && <CheckCircle className="text-success" aria-label="正解" />}
            </label>
          ))}
        </fieldset>
        {!review && <button className="primary self-start" type="submit" disabled={choice === undefined}>回答を確認</button>}
      </form>
      {review && (
        <section className="academy-section">
          <strong role="status" className={`row ${choice === item.correctIndex ? 'text-success' : 'text-warning'}`}>
            {choice === item.correctIndex ? <><CheckCircle aria-hidden /> 正解</> : <><XCircle aria-hidden /> 不正解</>}
          </strong>
          <p>{digits(item.explanation)}</p>
          {code && (
            <figure className="academy-code">
              <figcaption>修正例</figcaption>
              <CodeHighlight code={code.fixedCode} language={code.fixedLanguage ?? code.language} label="修正コード" />
            </figure>
          )}
          <div className="row flex-wrap">
            <LessonLink lessonId={item.lessonId} />
            <button onClick={() => { setReview(false); choose(undefined) }}>解き直す</button>
          </div>
        </section>
      )}
    </>
  )
}

export function PracticalExercise({ items }: { items: readonly (ProfileCase | CodeChallenge)[] }) {
  const [index, select] = useState(() => Math.max(0, items.findIndex((item) => item.id === app().deepLinkPayload?.presetParams.question)))
  const answers = useAppStore((s) => s.drillAnswers)
  const item = items[index]
  return (
    <article className="reading academy-article">
      <CasePicker items={items} index={index} select={select} answered={(id) => Object.hasOwn(answers, id)} />
      <PracticalQuestionForm key={item.id} item={item} saved={answers[item.id]} />
    </article>
  )
}

export function WhiteboardExercise() {
  const [index, select] = useState(() => Math.max(0, WHITEBOARD_PROMPTS.findIndex((item) => item.id === app().deepLinkPayload?.presetParams.question)))
  const item = WHITEBOARD_PROMPTS[index]
  const answer = useAppStore((s) => s.drillUserNotes[item.id] ?? '')
  return (
    <article className="reading academy-article">
      <CasePicker items={WHITEBOARD_PROMPTS} index={index} select={select} />
      <h2 className="academy-title">{item.title}</h2>
      <p>{digits(item.scenario)}</p>
      <ul className="academy-list">{item.constraints.map((condition) => <li key={condition}>{digits(condition)}</li>)}</ul>
      <section className="academy-section">
        <h3>採点ルーブリック</h3>
        <p>各項目 0〜3 点。未言及 0、方針のみ 1、実装説明 2、検証可能 3。</p>
        <dl className="academy-parameters">
          {item.rubric.map(({ criterion, evidence }) => <div key={criterion}><dt>{criterion}</dt><dd>{evidence}</dd></div>)}
        </dl>
      </section>
      <label className="field">
        自分の設計案
        <textarea rows={8} value={answer} onChange={(e) => app().setDrillUserNote(item.id, e.target.value)} />
      </label>
      <div className="row flex-wrap">
        <button className="primary" disabled={!answer.trim()} onClick={() => hub(whiteboardPrompt(item, answer))}>
          <Bot aria-hidden /> AI Engine Hub で深掘り添削を依頼
        </button>
        <LessonLink lessonId={item.lessonId} />
      </div>
    </article>
  )
}
