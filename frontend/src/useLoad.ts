import { useEffect, useState } from 'react'
import { problem } from './words'

export type Load<T> = { data: T | null; error: string | null; loading: boolean }

/** runs load() whenever key changes; keeps the last data on screen while the next load runs */
export function useLoad<T>(load: () => Promise<T>, key: string): Load<T> {
  const [done, setDone] = useState<{ key: string | null; data: T | null; error: string | null }>({
    key: null, data: null, error: null,
  })
  useEffect(() => {
    let live = true
    load().then(
      (data) => live && setDone({ key, data, error: null }),
      (e: unknown) => live && setDone({ key, data: null, error: problem(e) }),
    )
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- key stands for everything load reads
  }, [key])
  return { data: done.data, error: done.error, loading: done.key !== key }
}
