// Which copy of the shop is yours (backend/sandbox.py). Kept in memory only, so a reload or a new tab is a fresh shop.
const random = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('')
const id = random()

export const sessionId = () => id
