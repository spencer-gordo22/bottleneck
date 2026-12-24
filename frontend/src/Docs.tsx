// WRITEUP.md on the page. The file itself is read when the page is built, so editing it is all it takes.
import { marked } from 'marked'
import writeup from '../../WRITEUP.md?raw'

/** our own markdown files only: whatever html is in them goes on the page as it is */
const Markdown = ({ text, className }: { text: string; className: string }) => (
  <div className={`doc ${className}`} dangerouslySetInnerHTML={{ __html: marked.parse(text, { async: false }) }} />
)

/** what's under "## Summary", up to the next heading as big; '' if there is no such section */
const summaryOf = (text: string) =>
  (/^## Summary[ \t]*\r?\n([\s\S]*?)(?=^##? |$(?![\s\S]))/m.exec(text)?.[1] ?? '').trim()

export function WriteupSummary({ text = writeup }: { text?: string }) {
  const summary = summaryOf(text)
  return summary && <Markdown className="small" text={summary} />
}
