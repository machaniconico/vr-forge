import { ChevronLeft, ChevronRight } from 'lucide-react'
import { errorMessage } from '@/core/display'
import { useCallback, useLayoutEffect, useEffect, useId, useRef, useState, type ReactNode, type Ref } from 'react'
import { useAppStore as store } from '@/store/useAppStore'
import { getHeadset } from '@/core/headsets'
import type { PortfolioArtifact } from '@/core/portfolioBuilder'
import { create } from 'zustand'
export const app = store.getState
export const headset = () => getHeadset(app().selectedHeadsetId, app().customHeadset)
export const toast = (message: string, portfolio: boolean | string = false) =>
  app().pushToast({
    message,
    level: 'success',
    deepLink: portfolio
      ? {
          targetTab: 'portfolio',
          presetParams: typeof portfolio === 'string' ? { artifactId: portfolio } : {},
        }
      : undefined,
  })
export const fail = (e: unknown) => app().pushToast({ message: errorMessage(e), level: 'error' })
export function artifact(title: string, extra: Partial<PortfolioArtifact> = {}): PortfolioArtifact {
  return {
    id: crypto.randomUUID(),
    title,
    category: 'XR',
    targetHeadset: headset().name,
    summary: '',
    designIntent: '',
    selfMadeScope: '',
    externalAssets: '',
    beforeMetrics: {},
    afterMetrics: {},
    starProblem: '',
    starApproach: '',
    starResult: '',
    starLearning: '',
    code: '',
    language: '',
    demoVideoUrl: '',
    snapshotIds: [],
    benchmarkIds: [],
    isSample: false,
    createdAt: new Date().toISOString(),
    ...extra,
  }
}
export const useHub = create<{ draft: string | null }>()(() => ({ draft: null }))
export const hub = (draft: string | null = '') => useHub.setState({ draft })
/** term: null で閉じる。'' で検索画面、用語 ID か文字列でその語を開く。seq は開き直しのたびに中身を初期化する */
export const useGlossaryDrawer = create<{ term: string | null; seq: number }>()(() => ({ term: null, seq: 0 }))
export const openGlossaryDrawer = (term: string | null = '') =>
  useGlossaryDrawer.setState(({ seq }) => ({ term, seq: seq + 1 }))
export const isGlossaryShortcut = (e: KeyboardEvent) =>
  (e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && e.key.toLowerCase() === 'd'
export const usePalette = create<{ open: boolean }>()(() => ({ open: false }))
export const palette = (open = true) => usePalette.setState({ open })
export function useKey(fn: (event: KeyboardEvent) => void) {
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (!document.querySelector('dialog[open]') && !e.defaultPrevented && !e.isComposing) fn(e)
    }
    window.addEventListener('keydown', handler)
    return () => window.removeEventListener('keydown', handler)
  }, [fn])
}
export function Tabs({
  names,
  index,
  change,
  children,
}: {
  names: string[]
  index: number
  change: (n: number) => void
  children: ReactNode
}) {
  const id = useId()
  const label = names.join(' / ')
  const listRef = useRef<HTMLDivElement>(null)
  const [edges, setEdges] = useState({ left: false, right: false })

  function scrollTabs(left: number) {
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    listRef.current?.scrollBy({ left, behavior: reduced ? 'instant' : 'smooth' })
  }

  const updateEdges = useCallback(() => {
    const list = listRef.current
    if (!list) return
    const { scrollLeft, scrollWidth, clientWidth } = list
    // scrollLeft can be fractional while the widths are rounded to CSS pixels.
    const left = scrollLeft > 1
    const right = scrollWidth - clientWidth - scrollLeft > 1
    setEdges(current => current.left === left && current.right === right ? current : { left, right })
  }, [])

  useLayoutEffect(() => {
    const list = listRef.current
    if (!list) return
    updateEdges()
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', updateEdges)
      return () => window.removeEventListener('resize', updateEdges)
    }
    const observer = new ResizeObserver(updateEdges)
    observer.observe(list)
    for (const tab of list.children) observer.observe(tab)
    return () => observer.disconnect()
  }, [label, updateEdges])

  useLayoutEffect(() => {
    document.getElementById(id + index)?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
    updateEdges()
  }, [id, index, updateEdges])
  return (
    <>
      <div className="tabs-bar" data-scroll-left={edges.left} data-scroll-right={edges.right}>
        {edges.left && <button type="button" className="tab-scroll left-0" tabIndex={-1}
          aria-label="前のタブへスクロール" onClick={() => scrollTabs(-220)}>
          <ChevronLeft aria-hidden="true" />
        </button>}
        {edges.right && <button type="button" className="tab-scroll right-0" tabIndex={-1}
          aria-label="次のタブへスクロール" onClick={() => scrollTabs(220)}>
          <ChevronRight aria-hidden="true" />
        </button>}
        <div ref={listRef} role="tablist" aria-label={label} onScroll={updateEdges}>
          {names.map((name, i) => (
            <button
              key={name}
              role="tab"
              id={id + i}
              aria-controls={id}
              aria-selected={i === index}
              tabIndex={i === index ? 0 : -1}
              onClick={() => change(i)}
              onKeyDown={(e) => {
                if (['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(e.key)) {
                  e.preventDefault()
                  const n =
                    e.key === 'Home'
                      ? 0
                      : e.key === 'End'
                        ? names.length - 1
                        : (i + (e.key === 'ArrowRight' ? 1 : -1) + names.length) % names.length
                  change(n)
                  document.getElementById(id + n)?.focus()
                }
              }}
            >
              {digits(name)}
            </button>
          ))}
        </div>
      </div>
      <div className="column flex-1" role="tabpanel" id={id} aria-labelledby={id + index}>
        {children}
      </div>
    </>
  )
}

export function FilePickButton({
  label,
  accept,
  disabled,
  fileName,
  onFileChange,
  buttonRef,
  'aria-describedby': describedBy,
  'aria-invalid': invalid,
}: {
  label: string
  accept: string
  disabled?: boolean
  fileName?: string
  onFileChange: (file: File) => void
  buttonRef?: Ref<HTMLButtonElement>
  'aria-describedby'?: string
  'aria-invalid'?: boolean
}) {
  const id = useId()
  const input = useRef<HTMLInputElement>(null)
  const nameId = `${id}-name`
  return (
    <div className="column gap-1.5">
      <span id={`${id}-label`} className="text-sm text-muted-foreground">{label}</span>
      <div className="row flex-wrap">
        <button ref={buttonRef} id={id} type="button" disabled={disabled}
          aria-labelledby={`${id}-label ${id}`}
          aria-describedby={describedBy ? `${nameId} ${describedBy}` : nameId} aria-invalid={invalid}
          onClick={() => input.current?.click()}>
          ファイルを選択
        </button>
        <input ref={input} hidden type="file" accept={accept} disabled={disabled}
          aria-describedby={describedBy} aria-invalid={invalid} onChange={event => {
            const file = event.currentTarget.files?.[0]
            event.currentTarget.value = ''
            if (file) onFileChange(file)
          }} />
        <span id={nameId} role="status" className="text-sm text-muted-foreground [overflow-wrap:anywhere]">
          {fileName || '未選択'}
        </span>
      </div>
    </div>
  )
}
export function Modal({
  title,
  close,
  sheet,
  alert,
  description,
  children,
}: {
  title: string
  close: () => void
  sheet?: boolean
  /** 確認が必須の割り込み。role="alertdialog" になる */
  alert?: boolean
  description?: string
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const descriptionId = useId()
  useLayoutEffect(() => {
    const el = ref.current!
    const trigger = document.activeElement as HTMLElement | null
    el.showModal()
    return () => {
      el.close()
      if (trigger?.isConnected) trigger.focus()
    }
  }, [])
  return (
    <dialog
      ref={ref}
      className={sheet ? 'sheet' : ''}
      role={alert ? 'alertdialog' : undefined}
      aria-modal="true"
      aria-label={title}
      aria-describedby={description ? descriptionId : undefined}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onKeyDown={(e) => {
        if (e.key !== 'Tab') return
        const items = Array.from(
          e.currentTarget.querySelectorAll<HTMLElement>(
            'a[href],button:enabled,input:enabled,select:enabled,textarea:enabled,[tabindex="0"]',
          ),
        )
        const first = items[0],
          last = items.at(-1)
        if (e.shiftKey ? document.activeElement === first : document.activeElement === last) {
          e.preventDefault()
          ;(e.shiftKey ? last : first)?.focus()
        }
      }}
    >
      <div className="stack">
        <h2>{title}</h2>
        {description && <p id={descriptionId}>{description}</p>}
        {children}
      </div>
    </dialog>
  )
}
export function digits(text: string) {
  return text.split(/(\d+(?:\.\d+)?)/g).map((v, i) =>
    i % 2 ? (
      <span key={i} className="num">
        {v}
      </span>
    ) : (
      v
    ),
  )
}

/** 移動先 main の中で最初に受け取らせる操作要素。選択中のタブを最優先する */
const WORKSPACE_TARGETS = [
  '[role="tab"][aria-selected="true"]',
  'a[href],button:enabled,input:enabled,select:enabled,textarea:enabled,[tabindex="0"]',
]
/** 遅延ロード(Suspense の Skeleton)を待つ上限。超えたら main 自身へ渡す */
export const WORKSPACE_FOCUS_FRAMES = 30
let workspaceFocusSeq = 0

/**
 * 実ツールへ移った直後、元のボタンはアンマウントされうるので移動先へフォーカスを渡す。
 * main(.workspace)内の先頭の操作要素を優先し、無ければ数フレーム待ってから main 自身へ。
 * 移動先が自分でフォーカスを置いた場合・利用者が別の場所へ動かした場合は触らない。
 * 連続で呼ばれたら最後の呼び出しだけが動く
 */
export function focusWorkspaceTarget() {
  const seq = ++workspaceFocusSeq
  let baseline: Element | null | undefined
  let frame = 0
  const tick = () => {
    if (seq !== workspaceFocusSeq) return
    const main = document.querySelector<HTMLElement>('main')
    const active = document.activeElement
    if (main && active && active !== main && main.contains(active)) return
    if (baseline === undefined) baseline = active
    else if (active !== baseline && active !== main && active !== document.body) return
    if (main) {
      for (const selector of WORKSPACE_TARGETS) {
        const target = main.querySelector<HTMLElement>(selector)
        if (target) return target.focus()
      }
    }
    if (++frame < WORKSPACE_FOCUS_FRAMES) return void requestAnimationFrame(tick)
    main?.focus()
  }
  requestAnimationFrame(tick)
}

/** クリップボード API が無い環境や拒否された場合も例外にせず、失敗を toast で知らせる */
export async function copyCode(code: string) {
  try {
    await navigator.clipboard.writeText(code)
    toast('コードをコピーしました')
  } catch {
    app().pushToast({ level: 'error', message: 'コピーできませんでした。コードを選択して手動でコピーしてください。' })
  }
}
