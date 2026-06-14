import type { RecentExport, SavedSegment } from '../types'

type Props = {
  saved: SavedSegment[]
  recent: RecentExport[]
  onNew: () => void
  onOpenArmReview: () => void
  onOpenSaved: (segment: SavedSegment) => void
  onOpenExport: (exportId: string) => void
  onDeleteSaved: (segment: SavedSegment) => void
  onDeleteExport: (entry: RecentExport) => void
  deletingId: string | null
  awaitingReview?: number | null
}

export function Home({
  saved,
  recent,
  onNew,
  onOpenArmReview,
  onOpenSaved,
  onOpenExport,
  onDeleteSaved,
  onDeleteExport,
  deletingId,
  awaitingReview = null,
}: Props) {
  function confirmDeleteSaved(segment: SavedSegment) {
    const exportsNote =
      segment.exportIds?.length ?
        ` This will also delete ${segment.exportIds.length} walk-list export(s) from S3.`
      : ''
    if (
      window.confirm(
        `Delete saved segment "${segment.name}"?${exportsNote} Voter registration data is not affected.`,
      )
    ) {
      onDeleteSaved(segment)
    }
  }

  function confirmDeleteExport(entry: RecentExport) {
    if (
      window.confirm(
        `Delete export ${entry.label || entry.exportId.slice(0, 8)}? Removes the walk-list CSV from S3. Voter data is not affected.`,
      )
    ) {
      onDeleteExport(entry)
    }
  }

  return (
    <div className="home">
      <section className="hero">
        <h1>Build a voter segment</h1>
        <p>Checkbox criteria → preview count → pull a capped walk list for field ops.</p>
        <div className="hero-actions">
          <button type="button" className="btn primary" onClick={onNew}>
            New segment
          </button>
          <button type="button" className="btn btn-with-badge" onClick={onOpenArmReview}>
            <span>ARM Review</span>
            {awaitingReview != null && awaitingReview > 0 && (
              <span className="badge" aria-label={`${awaitingReview} awaiting review`}>
                {awaitingReview}
              </span>
            )}
          </button>
        </div>
      </section>

      {saved.length > 0 && (
        <section>
          <h2>My saved segments</h2>
          <div className="card-grid">
            {saved.map((s) => (
              <article key={s.id} className="card">
                <h3>{s.name}</h3>
                <p className="muted">
                  {s.lastCount != null ? `${s.lastCount.toLocaleString()} voters` : 'Not run yet'}
                  {s.exportIds?.length ? ` · ${s.exportIds.length} export(s)` : ''}
                </p>
                <div className="card-actions">
                  <button type="button" className="btn" onClick={() => onOpenSaved(s)}>
                    Run again
                  </button>
                  <button
                    type="button"
                    className="btn danger"
                    disabled={deletingId === s.id}
                    onClick={() => confirmDeleteSaved(s)}
                  >
                    {deletingId === s.id ? 'Deleting…' : 'Delete'}
                  </button>
                </div>
              </article>
            ))}
          </div>
        </section>
      )}

      {recent.length > 0 && (
        <section>
          <h2>Recent exports</h2>
          <table className="table">
            <thead>
              <tr>
                <th>Export</th>
                <th>Status</th>
                <th>Rows</th>
                <th>When</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {recent.map((e) => (
                <tr key={e.exportId}>
                  <td className="mono">{e.label || e.exportId.slice(0, 8)}</td>
                  <td>
                    <span className={`chip ${e.status}`}>{e.status}</span>
                  </td>
                  <td>{e.rowCount?.toLocaleString() ?? '—'}</td>
                  <td>{new Date(e.createdAt).toLocaleString()}</td>
                  <td className="table-actions">
                    {e.status === 'ready' && (
                      <button type="button" className="btn link" onClick={() => onOpenExport(e.exportId)}>
                        View
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn link danger-text"
                      disabled={deletingId === e.exportId}
                      onClick={() => confirmDeleteExport(e)}
                    >
                      {deletingId === e.exportId ? 'Deleting…' : 'Delete'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  )
}