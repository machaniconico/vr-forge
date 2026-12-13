import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { Pause, Play, RotateCcw, TriangleAlert } from 'lucide-react'
import { useAppStore } from '@/store/useAppStore'
import { HeroFallback } from './HeroFallback'
import { shouldRunHero } from './heroMotion'
// 型だけを読む。実体は動的 import() で遅延読み込みし、Dashboard の初期チャンクに three を入れない
import type { HeroSceneHandle } from './HeroOpticsScene'

const motionQuery = () => window.matchMedia('(prefers-reduced-motion: reduce)')
function useReducedMotion() {
  return useSyncExternalStore(
    (notify) => {
      const query = motionQuery()
      query.addEventListener('change', notify)
      return () => query.removeEventListener('change', notify)
    },
    () => motionQuery().matches,
  )
}

export function HeroOpticsViewport({
  fovHorizontal,
  fovVertical,
  distanceM,
  ipdMm,
  children,
}: {
  fovHorizontal: number
  fovVertical: number
  distanceM: number
  ipdMm: number
  /** 舞台の下段に重ねる読み値と操作。pause は 3D が動くときだけ渡る */
  children: (pause: ReactNode) => ReactNode
}) {
  const reducedMotion = useReducedMotion()
  const paused = useAppStore((s) => s.heroPaused)
  const setPaused = useAppStore((s) => s.setHeroPaused)
  const host = useRef<HTMLDivElement>(null)
  const scene = useRef<HeroSceneHandle | null>(null)
  const optics = useRef({ fovHorizontal, fovVertical })
  optics.current = { fovHorizontal, fovVertical }
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading')
  const [attempt, setAttempt] = useState(0)
  const [documentHidden, setHidden] = useState(() => document.hidden)
  const [windowFocused, setFocused] = useState(() => document.hasFocus())
  const [inViewport, setInViewport] = useState(true)

  useEffect(() => {
    if (reducedMotion) return
    let cancelled = false
    setStatus('loading')
    const fail = () => {
      scene.current?.dispose()
      scene.current = null
      if (!cancelled) setStatus('failed')
    }
    void import('./HeroOpticsScene')
      .then(({ mountHeroScene }) => {
        if (cancelled || !host.current) return
        scene.current = mountHeroScene(host.current, optics.current, fail)
        setStatus('ready')
      })
      .catch(fail)
    return () => {
      cancelled = true
      scene.current?.dispose()
      scene.current = null
    }
  }, [reducedMotion, attempt])

  useEffect(() => {
    scene.current?.update({ fovHorizontal, fovVertical })
  }, [fovHorizontal, fovVertical])

  useEffect(() => {
    scene.current?.setRunning(
      shouldRunHero({ paused, documentHidden, windowFocused, inViewport, reducedMotion }),
    )
  }, [status, paused, documentHidden, windowFocused, inViewport, reducedMotion])

  useEffect(() => {
    const visibility = () => setHidden(document.hidden)
    const focus = () => setFocused(true)
    const blur = () => setFocused(false)
    document.addEventListener('visibilitychange', visibility)
    window.addEventListener('focus', focus)
    window.addEventListener('blur', blur)
    const observer = new IntersectionObserver(([entry]) => setInViewport(entry.isIntersecting))
    observer.observe(host.current!)
    return () => {
      document.removeEventListener('visibilitychange', visibility)
      window.removeEventListener('focus', focus)
      window.removeEventListener('blur', blur)
      observer.disconnect()
    }
  }, [])

  const ready = status === 'ready' && !reducedMotion
  return (
    <>
      <div ref={host} className="absolute inset-0" />
      {!ready && <HeroFallback fovHorizontal={fovHorizontal} distanceM={distanceM} ipdMm={ipdMm} />}
      {status === 'failed' && !reducedMotion && (
        <div role="alert" className="row absolute inset-x-0 top-12 justify-center text-[13px]">
          <TriangleAlert className="text-warning" />
          3D を表示できません
          <button onClick={() => setAttempt((n) => n + 1)}>
            <RotateCcw />
            再初期化
          </button>
        </div>
      )}
      {children(
        ready ? (
          <button aria-pressed={paused} aria-label={paused ? '3D の周回を再開' : '3D の周回を一時停止'} onClick={() => setPaused(!paused)}>
            {paused ? <Play /> : <Pause />}
          </button>
        ) : null,
      )}
    </>
  )
}
