import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { Maximize2 } from 'lucide-react'
import { TRACKS, type TrackId } from '@/data/curriculumIndex'
import { ACADEMY_GLOSSARY, GLOSSARY, TOOL_GLOSSARY, findGlossaryEntry, searchGlossary, type GlossaryLevel } from '@/data/glossary'
import { AcademyLink } from '@/features/learn/AcademyLink'
import { app, digits, isGlossaryShortcut, Modal, openGlossaryDrawer, useGlossaryDrawer } from './common'
import { EmptyState } from './EmptyState'
import { LevelBadge, LevelFilter, PlainSummary } from './glossaryParts'

const close = () => openGlossaryDrawer(null)

/**
 * ドロワーから実ツールへ移るとき用。閉じるだけで、移動先へのフォーカス移譲は AcademyLink の
 * focusWorkspaceTarget() に任せる(Esc や閉じるボタンでは Modal が呼び出し元へ戻す)
 */
export function navigateFromDrawer() {
  close()
}

/** ドロワーを閉じて Academy の用語集でその語を開く。フォーカスは移動先の用語集が受け取る */
export function openFullGlossary(term: string) {
  close()
  app().openDeepLink({ targetTab: 'academy', presetParams: { panel: 'glossary', term } })
}

/** ドロワーの中身。term が用語に一致すればその語を開き、それ以外は検索語にする */
export function GlossaryBrowser({ term }: { term: string }) {
  const [initial] = useState(() => findGlossaryEntry(term))
  const [query, setQuery] = useState(initial ? '' : term)
  const [level, setLevel] = useState<GlossaryLevel>()
  const [category, setCategory] = useState<TrackId>()
  const [id, select] = useState(initial?.id ?? '')
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const moveFocus = useRef(false)

  const entries = searchGlossary(query, category, level, ACADEMY_GLOSSARY)
  const current = entries.find((entry) => entry.id === id) ?? entries[0]
  const currentButton = () => list.current?.querySelector<HTMLButtonElement>('[aria-current="true"]')

  // Modal の showModal() より後に動かすため useEffect を使う
  useEffect(() => {
    currentButton()?.scrollIntoView({ block: 'nearest' })
    input.current?.focus()
  }, [])
  useEffect(() => {
    if (!moveFocus.current) return
    moveFocus.current = false
    currentButton()?.scrollIntoView({ block: 'nearest' })
    heading.current?.focus()
  }, [current?.id])

  const open = (nextId: string) => {
    if (nextId === current?.id) return heading.current?.focus()
    moveFocus.current = true
    select(nextId)
  }
  const reset = () => {
    setQuery('')
    setLevel(undefined)
    setCategory(undefined)
  }
  const hop = (relatedId: string) => {
    reset()
    open(relatedId)
  }
  const step = (event: ReactKeyboardEvent<HTMLButtonElement>, index: number) => {
    const next = { ArrowUp: index - 1, ArrowDown: index + 1, Home: 0, End: entries.length - 1 }[event.key]
    if (next === undefined) return
    event.preventDefault()
    const target = entries[Math.min(Math.max(next, 0), entries.length - 1)]
    select(target.id)
    list.current?.querySelectorAll('button')[entries.indexOf(target)]?.focus()
  }

  return (
    <div className="stack glossary-drawer">
      <div className="actions">
        <button onClick={close}>閉じる</button>
      </div>
      <label className="field">
        用語検索
        <input
          ref={input}
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return
            if (e.key === 'ArrowDown') {
              e.preventDefault()
              currentButton()?.focus()
            } else if (e.key === 'Enter') heading.current?.focus()
          }}
        />
      </label>
      <LevelFilter value={level} change={setLevel} />
      <label className="field">
        カテゴリ
        <select value={category ?? ''} onChange={(e) => setCategory((e.target.value as TrackId) || undefined)}>
          <option value="">全カテゴリ</option>
          {TRACKS.map((track) => (
            <option key={track.id} value={track.id}>{track.shortTitle}</option>
          ))}
        </select>
      </label>
      <span className="num" role="status">{entries.length} 件
        {entries.length === ACADEMY_GLOSSARY.length && <small>（標準 {GLOSSARY.length} 件・ツール別 {TOOL_GLOSSARY.length} 件）</small>}
      </span>
      {current ? (
        <>
          <div className="glossary-list" ref={list} role="group" aria-label="用語一覧">
            {entries.map((entry, index) => (
              <button
                className="list"
                key={entry.id}
                aria-current={current.id === entry.id}
                tabIndex={current.id === entry.id ? 0 : -1}
                onClick={() => open(entry.id)}
                onKeyDown={(e) => step(e, index)}
              >
                <span>{entry.term}</span>
                <LevelBadge level={entry.level} />
              </button>
            ))}
          </div>
          <article className="stack reading" aria-label="用語の詳細">
            <div className="row flex-wrap">
              <h2 ref={heading} tabIndex={-1}>{current.term}</h2>
              <LevelBadge level={current.level} />
            </div>
            {current.aliases && <small>{current.aliases}</small>}
            <PlainSummary text={current.plainSummary} />
            <section>
              <h3>正確な定義</h3>
              <p>{digits(current.definition)}</p>
            </section>
            <section>
              <h3>現場で問題になる理由</h3>
              <p>{digits(current.whyItMatters)}</p>
            </section>
            <section className="stack">
              <h3>関連用語</h3>
              <div className="row flex-wrap">
                {current.relatedIds.map((relatedId) => (
                  <button key={relatedId} onClick={() => hop(relatedId)}>{findGlossaryEntry(relatedId)?.term}</button>
                ))}
              </div>
            </section>
            <div className="row flex-wrap">
              <AcademyLink link={current.deepLink} onNavigate={navigateFromDrawer} />
              {current.sourceUrl && <a className="underline" href={current.sourceUrl} target="_blank" rel="noreferrer">一次資料</a>}
              <button onClick={() => openFullGlossary(current.id)}>
                <Maximize2 aria-hidden />
                用語集タブで全画面表示
              </button>
            </div>
          </article>
        </>
      ) : (
        <EmptyState
          message={query ? `「${query}」に一致する用語はありません` : 'この条件に一致する用語はありません'}
          label="絞り込みを解除"
          action={() => {
            reset()
            input.current?.focus()
          }}
        />
      )}
    </div>
  )
}

export function GlossaryDrawer() {
  const { term, seq } = useGlossaryDrawer()
  const isOpen = term !== null
  // useKey は dialog が開いている間は反応しないため、閉じる側はここで受ける
  useEffect(() => {
    if (!isOpen) return
    const handler = (event: KeyboardEvent) => {
      if (!isGlossaryShortcut(event) || event.repeat || event.isComposing) return
      event.preventDefault()
      close()
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [isOpen])
  if (term === null) return null
  return (
    <Modal sheet title="単語辞書" close={close}>
      <GlossaryBrowser key={seq} term={term} />
    </Modal>
  )
}
