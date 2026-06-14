import { useState } from 'react'
import type { PreviewResult, SegmentFilter, SegmentMeta } from '../types'
import { filterSchemaMatchesMeta } from '../lib/bands'
import { summarizeFilter } from '../lib/filter'
import { PreviewBadge } from './PreviewBadge'
import { StepToolbar } from './StepToolbar'

type Props = {
  meta: SegmentMeta
  filter: SegmentFilter
  preview: PreviewResult | null
  previewLoading: boolean
  previewError: string | null
  pulling: boolean
  pullError: string | null
  onBack: () => void
  onPull: (label: string) => void
}

export function StepReview({
  meta,
  filter,
  preview,
  previewLoading,
  previewError,
  pulling,
  pullError,
  onBack,
  onPull,
}: Props) {
  const [label, setLabel] = useState('')
  const cap = meta.caps.studio
  const count = preview?.count ?? 0
  const blocked = count > cap || count === 0 || previewLoading || !!previewError
  const schemaOk = filterSchemaMatchesMeta(filter, meta)

  return (
    <div className="panel">
      <h2>Review & pull</h2>
      <StepToolbar onReset={() => setLabel('')} />
      <p className="summary">{summarizeFilter(filter)}</p>
      {!schemaOk && (
        <div className="alert warn">
          Saved criteria use an older band schema ({filter.featureSet || 'unknown'} v
          {filter.bandSchemaVersion ?? '?'}). Preview may differ from when this segment was saved.
        </div>
      )}
      <p className="meta-line">
        Engine {meta.featureSet} · band schema v{meta.bandSchemaVersion}
      </p>

      <PreviewBadge
        preview={preview}
        loading={previewLoading}
        error={previewError}
        cap={cap}
      />

      {count > cap && (
        <div className="alert warn">
          {count.toLocaleString()} voters exceeds the {cap.toLocaleString()} Studio cap. Narrow geography or
          add election filters before pulling.
        </div>
      )}

      <label className="field">
        <span>Label (optional)</span>
        <input
          type="text"
          value={label}
          placeholder="e.g. CD-03 primary fighters"
          onChange={(e) => setLabel(e.target.value)}
        />
      </label>

      {pullError && <div className="alert error">{pullError}</div>}

      <div className="actions">
        <button type="button" className="btn" onClick={onBack} disabled={pulling}>
          Back
        </button>
        <button
          type="button"
          className="btn primary"
          disabled={blocked || pulling}
          onClick={() => onPull(label.trim())}
        >
          {pulling ? 'Pulling…' : 'Pull segment'}
        </button>
      </div>
    </div>
  )
}