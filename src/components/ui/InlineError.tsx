import { digits } from './common'
import { TriangleAlert } from 'lucide-react'
export function InlineError({
  message,
  retry,
  label = '再試行',
}: {
  message: string
  retry: () => void
  label?: string
}) {
  return (
    <div role="alert" className="row text-destructive">
      <TriangleAlert />
      <p>{digits(message)}</p>
      <button onClick={retry}>{label}</button>
    </div>
  )
}
