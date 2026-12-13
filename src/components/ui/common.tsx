import { errorMessage } from '@/core/display'
import { useLayoutEffect, useEffect, useId, useRef, type ReactNode } from 'react'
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
  return (
    <>
      <div role="tablist" aria-label={names.join(' / ')}>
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
      <div className="column flex-1" role="tabpanel" id={id} aria-labelledby={id + index}>
        {children}
      </div>
    </>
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
            'button:enabled,input:enabled,select:enabled,textarea:enabled,[tabindex="0"]',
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
