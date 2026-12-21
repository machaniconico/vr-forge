import { useEffect, useState } from 'react'
import { errorMessage } from '@/core/display'

export function useResource<T>(load: () => Promise<T>) {
  const [data, setData] = useState<T>()
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [version, setVersion] = useState(0)
  useEffect(() => {
    let current = true
    setLoading(true)
    setError('')
    void load().then(value => {
      if (current) setData(value)
    }).catch(e => {
      if (current) { setError(errorMessage(e)); setData(undefined) }
    }).finally(() => { if (current) setLoading(false) })
    return () => { current = false }
  }, [load, version])
  return { data, error, loading, refresh: () => setVersion(n => n + 1) }
}
