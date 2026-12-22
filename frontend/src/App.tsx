// shell only: layout and colors. data and actions come in the next steps.
export default function App() {
  return (
    <div className="app">
      <aside className="sidebar">
        <div>
          <span className="label">Who</span>
          <div className="stack">
            <input placeholder="Your name" aria-label="Your name" />
            <select aria-label="Role" defaultValue="">
              <option value="" disabled>
                Role
              </option>
              <option value="operator">Operator</option>
              <option value="production_manager">Production manager</option>
              <option value="procurement">Procurement</option>
            </select>
          </div>
        </div>
        <div>
          <span className="label">Key</span>
          <div className="row">
            <span className="tag make">Make</span>
            <span className="tag buy">Buy</span>
          </div>
        </div>
      </aside>

      <main className="main">
        <section>
          <span className="label">Finding</span>
          <h1>Run a sweep to see where making beats buying.</h1>
        </section>

        <section className="card">
          <span className="label">Make vs buy</span>
          <table>
            <thead>
              <tr>
                <th>Qty</th>
                <th className="num make">Make / part</th>
                <th className="num buy">Buy / part</th>
                <th>Cheaper</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td colSpan={4} className="muted">
                  No sweep yet.
                </td>
              </tr>
            </tbody>
          </table>
        </section>

        <div className="row">
          <button className="make" disabled>
            Commit make
          </button>
          <button className="buy" disabled>
            Commit buy
          </button>
        </div>
      </main>
    </div>
  )
}
