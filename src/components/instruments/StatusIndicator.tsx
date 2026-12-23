import type { ReactNode } from 'react'
import { TriangleAlert } from 'lucide-react'

export type StatusTone = 'ok' | 'off' | 'warn' | 'error'

/** 形と文言で状態を区別する(色だけに頼らない) */
export function StatusIndicator({ tone, children }: { tone: StatusTone; children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      {tone === 'error' ? (
        <TriangleAlert className="text-destructive !size-3" aria-hidden />
      ) : (
        <span
          aria-hidden
          className={
            'size-2 shrink-0 ' +
            (tone === 'ok'
              ? 'rounded-full bg-success'
              : tone === 'warn'
                ? 'rotate-45 bg-warning'
                : 'rounded-full border border-muted-foreground')
          }
        />
      )}
      <span>{children}</span>
    </span>
  )
}
