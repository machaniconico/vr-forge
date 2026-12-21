import { useEffect, useRef, type KeyboardEvent, type RefObject } from 'react'
import { ArrowLeft, ArrowRight, BookOpen, Copy, TriangleAlert } from 'lucide-react'
import { app, digits, openGlossaryDrawer, toast } from '@/components/ui/common'
import { findGuideModule, GUIDE_MODULES, GUIDE_PART_LABELS, type GuideModule, type GuidePart } from '@/data/beginnerHardwareGuide'
import { findGlossaryEntry } from '@/data/glossary'
import { CodeHighlight } from '@/features/studio/CodeHighlight'
import { useAppStore } from '@/store/useAppStore'
import { AcademyLink } from './AcademyLink'

const parts: GuidePart[] = ['software', 'hardware']

/** クリップボード API が無い環境や拒否された場合も例外にせず、失敗を toast で知らせる */
export async function copyCode(code: string) {
  try {
    await navigator.clipboard.writeText(code)
    toast('コードをコピーしました')
  } catch {
    app().pushToast({ level: 'error', message: 'コピーできませんでした。コードを選択して手動でコピーしてください。' })
  }
}

function ModuleArticle({ module, headingRef }: { module: GuideModule; headingRef: RefObject<HTMLHeadingElement | null> }) {
  const tables = module.comparisonTable ?? []
  return (
    <article className="reading academy-article guide-article">
      <header className="stack">
        <div className="row flex-wrap">
          <span className="level-badge num">{module.badge}</span>
          <span className="level-badge">{module.audience}</span>
        </div>
        <h2 className="academy-title" ref={headingRef} tabIndex={-1}>{digits(module.title)}</h2>
        <p>{digits(module.summary)}</p>
      </header>

      {module.sections.map((section) => (
        <section className="academy-section" key={section.heading}>
          <h3>{digits(section.heading)}</h3>
          {section.paragraphs.map((text) => <p key={text}>{digits(text)}</p>)}
          {section.points && (
            <ul className="academy-list">
              {section.points.map((point) => <li key={point}>{digits(point)}</li>)}
            </ul>
          )}
        </section>
      ))}

      {module.costBreakdown && (
        <section className="academy-section">
          <h3>部材原価の構成比</h3>
          <p className="guide-estimate row">
            <TriangleAlert aria-hidden className="text-warning shrink-0" />
            <span>推定値です。実際の原価ではなく、組立や開発費は含みません。</span>
          </p>
          <figure className="guide-bars">
            {module.costCaption && <figcaption>{digits(module.costCaption)}</figcaption>}
            <ul>
              {module.costBreakdown.map((row) => {
                const assumed = row.note.startsWith('教材用の仮定')
                return (
                  <li key={row.label}>
                    <div className="spread">
                      <span>{digits(row.label)}</span>
                      <span className="num">{row.sharePercent.toFixed(1)} %</span>
                    </div>
                    <div className="guide-bar-track" aria-hidden>
                      <span className={assumed ? 'guide-bar guide-bar-assumed' : 'guide-bar'} style={{ inlineSize: `${row.sharePercent}%` }} />
                    </div>
                    <small>
                      <strong className={assumed ? undefined : 'text-foreground'}>{row.note.split(':')[0]}</strong>
                      {digits(row.note.slice(row.note.split(':')[0].length))}
                    </small>
                  </li>
                )
              })}
            </ul>
          </figure>
        </section>
      )}

      {tables.map((table) => (
        <section className="academy-section" key={table.caption}>
          <h3>{digits(table.caption)}</h3>
          <div className="guide-table-wrap" tabIndex={0} role="region" aria-label={table.caption}>
            <table className="guide-table">
              <thead>
                <tr>{table.headers.map((header) => <th key={header} scope="col">{header}</th>)}</tr>
              </thead>
              <tbody>
                {table.rows.map((row) => (
                  <tr key={row[0]}>
                    {row.map((cell, i) => i === 0
                      ? <th key={i} scope="row">{digits(cell)}</th>
                      : <td key={i}>{digits(cell)}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {table.note && <small className="text-muted-foreground">{digits(table.note)}</small>}
        </section>
      ))}

      {module.codeSample && (
        <section className="academy-section">
          <h3>{digits(module.codeSample.title)}</h3>
          <figure className="academy-code">
            <figcaption className="spread">
              <span className="num">index.html</span>
              <button onClick={() => void copyCode(module.codeSample!.code)}>
                <Copy aria-hidden />
                コピー
              </button>
            </figcaption>
            <CodeHighlight language={module.codeSample.language} code={module.codeSample.code} label={module.codeSample.title} />
            <p>{digits(module.codeSample.note)}</p>
          </figure>
        </section>
      )}

      <section className="academy-section">
        <h3>理解度セルフチェック</h3>
        <ol className="academy-list">
          {module.selfCheck.map(({ question, answer }) => (
            <li key={question}>
              <details className="academy-self-check">
                <summary>{digits(question)}</summary>
                <p>{digits(answer)}</p>
              </details>
            </li>
          ))}
        </ol>
      </section>

      <section className="academy-section">
        <h3>関連用語を辞書で引く</h3>
        <div className="row flex-wrap">
          {module.termIds.map((id) => (
            <button key={id} onClick={() => openGlossaryDrawer(id)}>
              <BookOpen aria-hidden />
              {findGlossaryEntry(id)?.term ?? id}
            </button>
          ))}
        </div>
      </section>

      <section className="academy-section">
        <h3>実ツールで検証する</h3>
        <ul className="guide-tools">
          {module.toolLinks.map((tool) => (
            <li key={tool.label}>
              <AcademyLink link={tool.link} label={tool.label} />
              <p className="text-muted-foreground">{digits(tool.description)}</p>
            </li>
          ))}
        </ul>
      </section>

      {module.references && (
        <section className="academy-section">
          <h3>出典と参考資料</h3>
          <ul className="academy-list">
            {module.references.map((ref) => (
              <li key={ref.url}><a href={ref.url} target="_blank" rel="noreferrer">{digits(ref.title)}</a></li>
            ))}
          </ul>
        </section>
      )}
    </article>
  )
}

export function BeginnerHardwareGuide() {
  const module = findGuideModule(useAppStore((s) => s.guideModuleId))
  const setModule = useAppStore((s) => s.setGuideModule)
  const index = GUIDE_MODULES.indexOf(module)
  const heading = useRef<HTMLHeadingElement>(null)
  const nav = useRef<HTMLElement>(null)
  const focusHeading = useRef(false)

  useEffect(() => {
    if (!focusHeading.current) return
    focusHeading.current = false
    heading.current?.focus()
  }, [module.id])

  const open = (id: string) => {
    if (id === module.id) return heading.current?.focus()
    focusHeading.current = true
    setModule(id)
  }
  const step = (event: KeyboardEvent<HTMLButtonElement>) => {
    // 選択中ではなく、フォーカスしている項目を基準に動かす
    const from = GUIDE_MODULES.findIndex((item) => item.id === event.currentTarget.dataset.module)
    const next = { ArrowUp: from - 1, ArrowDown: from + 1, Home: 0, End: GUIDE_MODULES.length - 1 }[event.key]
    if (next === undefined) return
    event.preventDefault()
    const target = GUIDE_MODULES[Math.min(Math.max(next, 0), GUIDE_MODULES.length - 1)]
    setModule(target.id)
    nav.current?.querySelector<HTMLButtonElement>(`[data-module="${target.id}"]`)?.focus()
  }
  const previous = GUIDE_MODULES[index - 1]
  const next = GUIDE_MODULES[index + 1]

  return (
    <div className="academy-layout">
      <nav className="panel scroll p-2 guide-nav" aria-label="入門・機材ガイドのモジュール" ref={nav}>
        {parts.map((part) => (
          <section key={part} aria-label={GUIDE_PART_LABELS[part]}>
            <h2 className="guide-part">{GUIDE_PART_LABELS[part]}</h2>
            <ol>
              {GUIDE_MODULES.filter((item) => item.part === part).map((item) => (
                <li key={item.id}>
                  <button
                    className="list"
                    data-module={item.id}
                    aria-current={item.id === module.id ? 'page' : undefined}
                    onClick={() => open(item.id)}
                    onKeyDown={step}
                  >
                    <span className="num guide-badge">{item.badge}</span>
                    <span className="guide-module-title">{digits(item.title)}</span>
                  </button>
                </li>
              ))}
            </ol>
          </section>
        ))}
        <p className="guide-hint text-muted-foreground">↑ ↓ キーで移動</p>
      </nav>
      <section className="panel scroll" aria-label="ガイド本文" key={module.id}>
        <ModuleArticle module={module} headingRef={heading} />
        <div className="guide-pager spread">
          {previous ? (
            <button onClick={() => open(previous.id)}>
              <ArrowLeft aria-hidden />
              <span>前へ: {previous.badge}</span>
            </button>
          ) : <span />}
          {next ? (
            <button className="primary" onClick={() => open(next.id)}>
              <span>次へ: {next.badge}</span>
              <ArrowRight aria-hidden />
            </button>
          ) : <span />}
        </div>
      </section>
    </div>
  )
}
