import { useEffect, useState } from 'react'
import { useAppStore, type Toast } from '@/store/useAppStore'
import { X, CheckCircle, TriangleAlert } from 'lucide-react'
import { app, fail, digits } from './common'
function Notice({ t }: { t: Toast }) {
  const [paused, set] = useState(false),
    error = t.level === 'error',
    close = () => app().dismissToast(t.id)
  useEffect(() => {
    if (!paused && !error) {
      const timer = setTimeout(close, 5000)
      return () => clearTimeout(timer)
    }
  }, [paused, error, t.id])
  return (
    <div
      role={error ? 'alert' : 'status'}
      className="toast row"
      onMouseEnter={() => set(true)}
      onMouseLeave={() => set(false)}
      onFocus={() => set(true)}
      onBlur={() => set(false)}
    >
      {error ? <TriangleAlert className="text-destructive" /> : <CheckCircle className="text-success" />}
      <span>{digits(t.message)}</span>
      {t.deepLink && (
        <button
          className="link"
          onClick={() => {
            app().openDeepLink(t.deepLink!)
            close()
          }}
        >
          Portfolio で開く
        </button>
      )}
      {t.persistence && app().persistenceError && (
        <button
          onClick={() => {
            void app()
              .savePersistence()
              .then(() => {
                if (!app().persistenceError) close()
              })
          }}
        >
          再試行
        </button>
      )}
      {t.copy && (
        <button onClick={() => navigator.clipboard.writeText(t.copy!).then(close, fail)}>コピー</button>
      )}
      {t.action && (
        <button
          onClick={() => {
            t.action?.()
            close()
          }}
        >
          再初期化
        </button>
      )}
      <button aria-label="通知を閉じる" onClick={close}>
        <X />
      </button>
    </div>
  )
}
export function ToastViewport() {
  const activeTab = useAppStore((s) => s.activeTab)
  const queue = useAppStore((s) => s.toastQueue)
  return (
    <div
      aria-live="polite"
      className={`fixed right-4 ${activeTab === 'portfolio' ? 'bottom-10' : 'top-12'} z-50 stack max-w-[500px] max-h-[60vh] overflow-auto p-1`}
    >
      {queue.filter((t) => activeTab !== 'dashboard' || !t.persistence).map((t) => (
        <Notice key={t.id} t={t} />
      ))}
    </div>
  )
}
