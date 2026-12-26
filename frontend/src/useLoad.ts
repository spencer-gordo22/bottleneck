import { useEffect, useRef, useState } from 'react'
import { ApiError } from './api'
import { problem } from './words'

export type Load<T> = { data: T | null; error: string | null; loading: boolean }

/** a value once it has stopped changing for a moment, so the server is asked once and not at every press of an arrow */
export function useSettled<T>(value: T, ms = 350): T {
  const [settled, setSettled] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => setSettled(value), ms)
    return () => clearTimeout(t)
  }, [value, ms])
  return settled
}

/** runs load() whenever key changes; keeps the last data on screen while the next load runs. told to wait, it asks again by itself.
 *  keep: also when the next load fails, for what has a form in it */
export function useLoad<T>(load: () => Promise<T>, key: string, keep = false): Load<T> {
  const [done, setDone] = useState<{ key: string | null; data: T | null; error: string | null }>({
    key: null, data: null, error: null,
  })
  const [again, setAgain] = useState(0)
  useEffect(() => {
    let live = true
    let wait: ReturnType<typeof setTimeout> | undefined
    load().then(
      (data) => live && setDone({ key, data, error: null }),
      (e: unknown) => {
        if (!live) return
        setDone((was) => ({ key, data: keep ? was.data : null, error: problem(e) }))
        if (e instanceof ApiError && e.wait > 0) wait = setTimeout(() => setAgain((n) => n + 1), e.wait * 1000)
      },
    )
    return () => {
      live = false
      clearTimeout(wait)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- key stands for everything load reads
  }, [key, again])
  return { data: done.data, error: done.error, loading: done.key !== key }
}

/** for a slider: a finger that lands on one to scroll the page has moved the handle by the time the browser sees it's a scroll, so that is put back */
export function usePutBack<T>(now: T, set: (before: T) => void) {
  const before = useRef(now)
  return { onPointerDown: () => void (before.current = now), onPointerCancel: () => set(before.current) }
}
