import { useState, useEffect } from 'react'
export function Skeleton() {
  const [show, set] = useState(false)
  useEffect(() => {
    const t = setTimeout(() => set(true), 150)
    return () => clearTimeout(t)
  }, [])
  return (
    <div
      role="status"
      aria-label="読み込み中"
      className={'min-h-24 rounded-[6px] ' + (show ? 'bg-surface-3' : '')}
    />
  )
}
