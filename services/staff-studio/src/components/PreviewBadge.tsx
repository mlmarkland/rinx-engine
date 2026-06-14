import type { PreviewResult } from '../types'

type Props = {
  preview: PreviewResult | null
  loading: boolean
  error: string | null
  cap: number
}

export function PreviewBadge({ preview, loading, error, cap }: Props) {
  if (error) {
    return <div className="preview-badge error">Preview error: {error}</div>
  }
  if (loading) {
    return <div className="preview-badge loading">Counting voters… heavy filters may take up to 5 min</div>
  }
  if (!preview) {
    return <div className="preview-badge muted">Select geography to preview count</div>
  }

  const over = preview.count > cap
  return (
    <div className={`preview-badge ${over ? 'warn' : 'ok'}`}>
      <strong>{preview.count.toLocaleString()}</strong> active voters in selection
      {over && <span className="preview-warn"> — exceeds {cap.toLocaleString()} pull cap</span>}
      {(preview.adjudicationNotes?.length || preview.warnings.length) > 0 && (
        <ul className="preview-warnings">
          {(preview.adjudicationNotes || []).map((w) => (
            <li key={`adj-${w}`}>{w}</li>
          ))}
          {preview.warnings.map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ul>
      )}
    </div>
  )
}