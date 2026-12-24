// WRITEUP.md and predictions.md on the page. The files themselves are read when the page is built: edit them, then deploy.
import { useEffect } from 'react'
import { marked } from 'marked'
import writeup from '../../WRITEUP.md?raw'

/** our own markdown files only: whatever html is in them goes on the page as it is */
const Markdown = ({ text, className = '' }: { text: string; className?: string }) => (
  <div className={`doc ${className}`} dangerouslySetInnerHTML={{ __html: marked.parse(text, { async: false }) }} />
)

/** what's under "## Summary", up to the next heading as big; '' if there is no such section */
const summaryOf = (text: string) =>
  (/^## Summary[ \t]*\r?\n([\s\S]*?)(?=^##? |$(?![\s\S]))/m.exec(text)?.[1] ?? '').trim()

export function WriteupSummary({ text = writeup }: { text?: string }) {
  const summary = summaryOf(text)
  return summary && <Markdown className="small" text={summary} />
}

/** a whole file as its own page, in place of the shop */
export function DocPage({ text }: { text: string }) {
  useEffect(() => {
    window.scrollTo(0, 0) // in braces: newer chrome returns a promise, which react would call as the cleanup
  }, [text])
  return (
    <main className="main">
      <a href="#">← Back to the shop</a>
      <Markdown text={text} />
    </main>
  )
}
