import { createContext } from 'react'

/** the ids of the closed sections and how to change them: one list for the page, so one button can close them all */
export const Closed = createContext<[string[], (ids: string[]) => void] | null>(null)
