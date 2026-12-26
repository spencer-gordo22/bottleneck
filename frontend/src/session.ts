// Which copy of the shop is yours (backend/sandbox.py). Kept in memory only, so a reload or a new tab is a fresh shop.
export const random = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('')
let id = random()
let notice: string | undefined
let changed = () => {}

export const sessionId = () => id
/** why your copy is a new one, when you didn't ask for it */
export const sessionNotice = () => notice
/** a new id, so the next call is about a fresh shop */
export function startOver(why?: string) {
  id = random()
  notice = why
  changed()
}
/** the page listens here; returns how to stop */
export const onStartOver = (listener: () => void) => {
  changed = listener
  return () => {
    changed = () => {}
  }
}
