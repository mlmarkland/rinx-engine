import { useMemo, useState } from 'react'
import type { SegmentFilter } from '../types'
import { WALK_LIST_LABELS } from '../types'

type Props = {
  rows: Record<string, string>[]
  filter: SegmentFilter
  exportId: string
  onSave: (name: string) => void
  onHome: () => void
}

export function ResultsGrid({ rows, filter, exportId, onSave, onHome }: Props) {
  const [sortKey, setSortKey] = useState('last_name')
  const [filterText, setFilterText] = useState('')
  const [saveName, setSaveName] = useState('')
  const columns = useMemo(() => {
    if (!rows.length) return Object.keys(WALK_LIST_LABELS)
    return Object.keys(rows[0])
  }, [rows])

  const displayCols = columns.filter((c) => WALK_LIST_LABELS[c] || rows[0]?.[c])

  const filtered = useMemo(() => {
    const q = filterText.trim().toLowerCase()
    let list = [...rows]
    if (q) {
      list = list.filter((row) =>
        displayCols.some((col) => String(row[col] || '').toLowerCase().includes(q)),
      )
    }
    list.sort((a, b) => String(a[sortKey] || '').localeCompare(String(b[sortKey] || '')))
    return list
  }, [rows, filterText, sortKey, displayCols])

  function downloadCsv() {
    const header = displayCols.join(',')
    const body = filtered
      .map((row) =>
        displayCols
          .map((col) => {
            const v = String(row[col] ?? '')
            return v.includes(',') || v.includes('"') ? `"${v.replace(/"/g, '""')}"` : v
          })
          .join(','),
      )
      .join('\n')
    const blob = new Blob([header + '\n' + body], { type: 'text/csv' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `rinx-segment-${exportId.slice(0, 8)}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="panel wide">
      <div className="results-header">
        <div>
          <h2>Results</h2>
          <p className="muted">
            {filtered.length.toLocaleString()} rows · export {exportId.slice(0, 8)}
          </p>
        </div>
        <div className="results-actions">
          <button type="button" className="btn" onClick={downloadCsv}>
            Download CSV
          </button>
          <button type="button" className="btn" onClick={onHome}>
            Home
          </button>
        </div>
      </div>

      <div className="grid-toolbar">
        <input
          type="search"
          placeholder="Filter rows…"
          value={filterText}
          onChange={(e) => setFilterText(e.target.value)}
        />
        <label>
          Sort by
          <select value={sortKey} onChange={(e) => setSortKey(e.target.value)}>
            {displayCols.map((c) => (
              <option key={c} value={c}>
                {WALK_LIST_LABELS[c] || c}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="table-wrap">
        <table className="table dense">
          <thead>
            <tr>
              {displayCols.map((c) => (
                <th key={c}>{WALK_LIST_LABELS[c] || c}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {filtered.map((row, i) => (
              <tr key={i}>
                {displayCols.map((c) => (
                  <td key={c}>{row[c] ?? ''}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="save-row">
        <input
          type="text"
          placeholder="Save segment name"
          value={saveName}
          onChange={(e) => setSaveName(e.target.value)}
        />
        <button
          type="button"
          className="btn"
          disabled={!saveName.trim()}
          onClick={() => onSave(saveName.trim())}
        >
          Save segment
        </button>
      </div>

      <p className="muted small">
        Send for review (PR-16) and campaign export (PR-18) will appear here when wired.
      </p>
      <input type="hidden" value={JSON.stringify(filter)} readOnly />
    </div>
  )
}