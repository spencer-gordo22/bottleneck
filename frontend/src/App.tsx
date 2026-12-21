import { useState } from 'react'
import Video from './pages/Video'
import Ontology from './pages/Ontology'
import Stats from './pages/Stats'
import WhatIf from './pages/WhatIf'
import Incidents from './pages/Incidents'

const pages = { Video, Ontology, Stats, WhatIf, Incidents }
type PageName = keyof typeof pages

export default function App() {
  const [page, setPage] = useState<PageName>('Video')
  const Page = pages[page]
  return (
    <>
      <nav>
        {(Object.keys(pages) as PageName[]).map((name) => (
          <button key={name} onClick={() => setPage(name)} aria-current={name === page}>
            {name}
          </button>
        ))}
      </nav>
      <Page />
    </>
  )
}
