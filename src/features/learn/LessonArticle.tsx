import { useState } from 'react'
import { CheckCircle } from 'lucide-react'
import { app, digits } from '@/components/ui/common'
import { calculateFrameBudget, calculatePpd } from '@/core/optics'
import { eulerToQuaternion, slerp } from '@/core/spatialMath'
import type { Lesson } from '@/data/curriculum'
import { CodeHighlight } from '@/features/studio/CodeHighlight'
import { AcademyLink } from './AcademyLink'

function MiniExperiment({ lessonId }: { lessonId: Lesson['id'] }) {
  const [fov, setFov] = useState(100)
  const [progress, setProgress] = useState(50)
  const [hz, setHz] = useState(90)

  if (lessonId === 'optics-1') {
    return (
      <label className="field">
        片眼の水平 FOV <output className="num">{fov}°</output>
        <input type="range" min={70} max={120} value={fov} onChange={(e) => setFov(e.currentTarget.valueAsNumber)} />
        <output aria-live="polite">片眼 2,000 px の水平平均 <span className="num">{calculatePpd(2000, 2000, fov, fov).horizontal.toFixed(2)} px/°</span></output>
      </label>
    )
  }
  if (lessonId === 'spatial-3') {
    const q = eulerToQuaternion({ yaw: 90, pitch: 0, roll: 0 })
    const negated = { x: -q.x, y: -q.y, z: -q.z, w: -q.w }
    const pose = slerp({ x: 0, y: 0, z: 0, w: 1 }, negated, progress / 100)
    const yaw = 2 * Math.atan2(pose.y, pose.w) * 180 / Math.PI
    return (
      <label className="field">
        −q を終点にした補間率 <output className="num">{progress}%</output>
        <input type="range" min={0} max={100} value={progress} onChange={(e) => setProgress(e.currentTarget.valueAsNumber)} />
        <output aria-live="polite">最短弧でのヨー角 <span className="num">{yaw.toFixed(1)}° / 90°</span></output>
      </label>
    )
  }
  if (lessonId === 'graphics-1') {
    const budget = calculateFrameBudget(hz).frameMs
    return (
      <label className="field">
        表示周波数 <output className="num">{hz} Hz</output>
        <input type="range" min={60} max={144} value={hz} onChange={(e) => setHz(e.currentTarget.valueAsNumber)} />
        <output aria-live="polite"><span className="num">{budget.toFixed(2)} ms</span> / フレーム。GPU 12 ms は{budget >= 12 ? '周期内' : '周期超過'}</output>
      </label>
    )
  }
  return null
}

export function LessonArticle({ lesson, complete }: { lesson: Lesson; complete: boolean }) {
  const { pitfall, codeComparison } = lesson
  return (
    <article className="reading academy-article">
      <header className="stack">
        <h2 className="academy-title">{digits(lesson.title)}</h2>
        <p>{digits(lesson.intro)}</p>
        <strong>{digits(lesson.objective)}</strong>
      </header>

      <section className="academy-section">
        <h3>原理と検証条件</h3>
        <p>{digits(lesson.body)}</p>
        <dl className="academy-parameters">
          {lesson.formulaOrDiagram.map(({ label, value }) => (
            <div key={label}><dt>{label}</dt><dd>{digits(value)}</dd></div>
          ))}
        </dl>
      </section>

      <section className="academy-section">
        <h3>現場の落とし穴</h3>
        <div className="academy-case">
          <h4>{pitfall.title}</h4>
          <dl className="stack">
            <div><dt>模擬計測</dt><dd>{digits(pitfall.scenario)}</dd></div>
            <div><dt>原因</dt><dd>{digits(pitfall.cause)}</dd></div>
            <div><dt>切り分けと回避</dt><dd>{digits(pitfall.mitigation)}</dd></div>
          </dl>
        </div>
      </section>

      <section className="academy-section">
        <h3>実装の比較 <small className="num text-muted-foreground">{codeComparison.language}</small></h3>
        {(['bad', 'good'] as const).map((kind) => {
          const { code, explanation } = codeComparison[kind]
          return (
            <figure key={kind} className="academy-code">
              <figcaption className={kind === 'bad' ? 'text-warning' : 'text-success'}>
                {kind === 'bad' ? 'Bad / 問題のある例' : 'Good / 改善例'}
              </figcaption>
              <CodeHighlight language={codeComparison.language} code={code}
                label={kind === 'bad' ? '問題のあるコード' : '改善コード'} />
              <p>{digits(explanation)}</p>
            </figure>
          )
        })}
      </section>

      <section className="academy-section">
        <h3>手元で検証</h3>
        <p>{digits(lesson.exercise)}</p>
        <ol className="academy-list">
          {lesson.fieldwork.procedure.map((step) => <li key={step}>{digits(step)}</li>)}
        </ol>
        <h4>結果の読み方</h4>
        <p>{digits(lesson.fieldwork.interpretation)}</p>
        <MiniExperiment key={lesson.id} lessonId={lesson.id} />
        <div className="row flex-wrap">
          <AcademyLink link={lesson.labDeepLink} />
          {lesson.deepLink !== lesson.labDeepLink && <AcademyLink link={lesson.deepLink} />}
        </div>
      </section>

      <section className="academy-section">
        <h3>理解度セルフチェック</h3>
        <ol className="academy-list">
          {lesson.checkPoints.map((question, index) => (
            <li key={question}>
              <details className="academy-self-check">
                <summary>{digits(question)}</summary>
                <p>{digits(lesson.checkAnswers[index])}</p>
              </details>
            </li>
          ))}
        </ol>
        <h4>面接での説明</h4>
        <p>{digits(lesson.fieldwork.interview)}</p>
      </section>

      <section className="academy-section">
        <h3>一次資料</h3>
        <ul className="academy-list">
          {lesson.references.map(({ title, url }) => (
            <li key={url}><a href={url} target="_blank" rel="noreferrer">{title}</a></li>
          ))}
        </ul>
        <button
          className={complete ? 'text-success self-start' : 'primary self-start'}
          aria-pressed={complete}
          onClick={() => app().setLessonCompleted(lesson.id, !complete)}
        >
          <CheckCircle aria-hidden />
          {complete ? '完了済み' : '完了にする'}
        </button>
      </section>
    </article>
  )
}
