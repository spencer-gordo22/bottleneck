// shell only: layout and colors. data and actions come in the next steps.
export default function App() {
  return (
    <div className="app">
      <aside className="sidebar">
        <div>
          <span className="label">Who</span>
          <div className="stack">
            <select aria-label="Role" defaultValue="">
              <option value="" disabled>
                Role
              </option>
              <option value="owner">Owner</option>
              <option value="kitchen_manager">Kitchen manager</option>
              <option value="prep_cook">Prep cook</option>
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
                <th>Dumplings / day</th>
                <th className="num make">Make / dumpling</th>
                <th className="num buy">Buy / dumpling</th>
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
            Switch to make
          </button>
          <button className="buy" disabled>
            Switch to buy
          </button>
        </div>
      </main>
    </div>
  )
}
