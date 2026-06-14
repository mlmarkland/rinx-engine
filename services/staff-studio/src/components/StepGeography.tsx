import { useCallback, useEffect, useMemo, useState } from 'react'
import type { CoiSuggestion, GeoPreset, SegmentFilter, SegmentMeta, PreviewResult } from '../types'
import {
  dismissCoiSuggestion,
  fetchCoiSuggestions,
  fetchGeoPresets,
  promoteCoiSuggestion,
  runCoiTierB,
} from '../api/client'
import { countiesForCds, pruneCountiesForCds } from '../lib/geography'
import { parsePrecinctPaste, parseVtdList, toggleArray } from '../lib/filter'
import { PreviewBadge } from './PreviewBadge'
import { StepToolbar } from './StepToolbar'

type Props = {
  meta: SegmentMeta
  filter: SegmentFilter
  onChange: (filter: SegmentFilter) => void
  preview: PreviewResult | null
  previewLoading: boolean
  previewError: string | null
  staffEmail: string | null
  onNext: () => void
  onReset: () => void
}

function signalHint(signals: CoiSuggestion['signals']): string {
  const parts: string[] = []
  if (signals.primaryCorr != null) parts.push(`primary ${signals.primaryCorr.toFixed(2)}`)
  if (signals.trumpFileCorr != null) parts.push(`Trump file ${signals.trumpFileCorr.toFixed(2)}`)
  if (signals.resultsSim != null) parts.push(`results ${signals.resultsSim.toFixed(2)}`)
  return parts.join(' · ') || 'adjacent counties'
}

export function StepGeography({
  meta,
  filter,
  onChange,
  preview,
  previewLoading,
  previewError,
  staffEmail,
  onNext,
  onReset,
}: Props) {
  const geo = filter.geography
  const [vtdText, setVtdText] = useState(geo.vtds.join('\n'))
  const [precinctText, setPrecinctText] = useState('')
  const [suggestions, setSuggestions] = useState<CoiSuggestion[]>([])
  const [presets, setPresets] = useState<GeoPreset[]>([])
  const [coiLoading, setCoiLoading] = useState(false)
  const [coiRunning, setCoiRunning] = useState(false)
  const [coiError, setCoiError] = useState<string | null>(null)
  const [coiActionId, setCoiActionId] = useState<string | null>(null)

  const countyOptions = useMemo(
    () => countiesForCds(meta, geo.congressionalDistricts),
    [meta, geo.congressionalDistricts],
  )

  const actor = staffEmail || 'studio-staff'

  const refreshCoi = useCallback(async () => {
    setCoiLoading(true)
    setCoiError(null)
    try {
      const [sugRes, presetRes] = await Promise.all([
        fetchCoiSuggestions(filter.state),
        fetchGeoPresets(filter.state),
      ])
      setSuggestions(sugRes.suggestions)
      setPresets(presetRes.presets)
    } catch (err) {
      setCoiError(err instanceof Error ? err.message : 'COI load failed')
    } finally {
      setCoiLoading(false)
    }
  }, [filter.state])

  useEffect(() => {
    void refreshCoi()
  }, [refreshCoi])

  function setGeo(patch: Partial<typeof geo>) {
    onChange({ ...filter, geography: { ...geo, ...patch } })
  }

  function handleReset() {
    setVtdText('')
    setPrecinctText('')
    onReset()
  }

  function toggleCd(cd: string) {
    const nextCds = toggleArray(geo.congressionalDistricts, cd)
    const next = {
      ...filter,
      geography: { ...geo, congressionalDistricts: nextCds },
    }
    onChange(pruneCountiesForCds(next, meta))
  }

  function applyVtds(text: string) {
    setVtdText(text)
    setGeo({ vtds: parseVtdList(text) })
  }

  function applyPrecincts(text: string) {
    setPrecinctText(text)
    setGeo({ precincts: parsePrecinctPaste(text, geo.counties) })
  }

  function applyCounties(counties: string[]) {
    const merged = Array.from(new Set([...geo.counties, ...counties]))
    setGeo({ counties: merged })
  }

  async function handleRunTierB() {
    setCoiRunning(true)
    setCoiError(null)
    try {
      await runCoiTierB(filter.state, true)
      await refreshCoi()
    } catch (err) {
      setCoiError(err instanceof Error ? err.message : 'Tier B run failed')
    } finally {
      setCoiRunning(false)
    }
  }

  async function handlePromote(suggestion: CoiSuggestion) {
    setCoiActionId(suggestion.suggestionId)
    setCoiError(null)
    try {
      await promoteCoiSuggestion(suggestion.suggestionId, actor)
      await refreshCoi()
    } catch (err) {
      setCoiError(err instanceof Error ? err.message : 'Promote failed')
    } finally {
      setCoiActionId(null)
    }
  }

  async function handleDismiss(suggestionId: string) {
    setCoiActionId(suggestionId)
    setCoiError(null)
    try {
      await dismissCoiSuggestion(suggestionId, actor)
      await refreshCoi()
    } catch (err) {
      setCoiError(err instanceof Error ? err.message : 'Dismiss failed')
    } finally {
      setCoiActionId(null)
    }
  }

  const canNext =
    geo.congressionalDistricts.length > 0 ||
    geo.counties.length > 0 ||
    geo.vtds.length > 0 ||
    geo.precincts.length > 0

  const cdHint =
    geo.congressionalDistricts.length > 0
      ? `Counties in CD-${geo.congressionalDistricts.map((d) => d.padStart(2, '0')).join(', CD-')} (${countyOptions.length} listed)`
      : 'Select a congressional district to narrow the county list'

  return (
    <div className="panel">
      <h2>Geography</h2>
      <StepToolbar onReset={handleReset} />
      <p className="muted">North Carolina only. Pick a CD first — counties filter to that district.</p>

      <label className="field">
        <span>State</span>
        <input type="text" value={filter.state} disabled />
      </label>

      <fieldset className="field">
        <legend>Congressional district</legend>
        <div className="chip-grid">
          {meta.congressionalDistricts.map((cd) => (
            <label key={cd} className="chip-check">
              <input
                type="checkbox"
                checked={geo.congressionalDistricts.includes(cd)}
                onChange={() => toggleCd(cd)}
              />
              CD-{cd}
            </label>
          ))}
        </div>
      </fieldset>

      <label className="field">
        <span>County</span>
        <select
          multiple
          size={8}
          value={geo.counties}
          onChange={(e) => {
            const selected = Array.from(e.target.selectedOptions).map((o) => o.value)
            setGeo({ counties: selected })
          }}
        >
          {countyOptions.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <span className="hint">{cdHint} · Ctrl+click to select multiple</span>
      </label>

      <details className="field coi-panel" open>
        <summary>COI suggestions (Tier B — staff review)</summary>
        <p className="hint block">
          Algorithmic community-of-interest hints from adjacent counties. Never auto-applied — promote to a
          preset or add counties manually.
        </p>
        <div className="coi-toolbar">
          <button
            type="button"
            className="btn subtle"
            disabled={coiRunning}
            onClick={() => void handleRunTierB()}
          >
            {coiRunning ? 'Running Tier B…' : 'Run Tier B (NC)'}
          </button>
          <button type="button" className="btn link" disabled={coiLoading} onClick={() => void refreshCoi()}>
            Refresh
          </button>
        </div>
        {coiError && <p className="error-text">{coiError}</p>}
        {coiLoading && suggestions.length === 0 && <p className="muted">Loading suggestions…</p>}
        {!coiLoading && suggestions.length === 0 && (
          <p className="muted">No pending suggestions — run Tier B to generate.</p>
        )}
        <ul className="coi-list">
          {suggestions.map((s) => (
            <li key={s.suggestionId} className="coi-item">
              <div className="coi-item-main">
                <strong>{s.label}</strong>
                <span className="hint">{signalHint(s.signals)}</span>
              </div>
              <div className="coi-item-actions">
                <button
                  type="button"
                  className="btn link"
                  onClick={() => applyCounties(s.counties)}
                >
                  Add counties
                </button>
                <button
                  type="button"
                  className="btn subtle"
                  disabled={coiActionId === s.suggestionId}
                  onClick={() => void handlePromote(s)}
                >
                  Promote
                </button>
                <button
                  type="button"
                  className="btn link"
                  disabled={coiActionId === s.suggestionId}
                  onClick={() => void handleDismiss(s.suggestionId)}
                >
                  Dismiss
                </button>
              </div>
            </li>
          ))}
        </ul>
        {presets.length > 0 && (
          <div className="coi-presets">
            <p className="hint block">Tier A presets ({presets.length})</p>
            <ul className="coi-preset-list">
              {presets.slice(0, 8).map((p) => (
                <li key={p.presetId}>
                  <button type="button" className="chip-btn" onClick={() => applyCounties(p.counties)}>
                    {p.name}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </details>

      <label className="field">
        <span>Precinct (COUNTY|PRECINCT per line — requires county selection)</span>
        <textarea
          rows={3}
          value={precinctText}
          placeholder="MECKLENBURG|001"
          onChange={(e) => applyPrecincts(e.target.value)}
        />
      </label>

      <details className="field advanced-geo">
        <summary>Advanced · VTD (staff only)</summary>
        <p className="hint">Prefer precinct targeting. VTDs are an internal redistricting bridge.</p>
        <textarea
          rows={4}
          value={vtdText}
          placeholder="037.001&#10;037.002"
          onChange={(e) => applyVtds(e.target.value)}
        />
      </details>

      <PreviewBadge
        preview={preview}
        loading={previewLoading}
        error={previewError}
        cap={meta.caps.studio}
      />

      <div className="actions">
        <button type="button" className="btn primary" disabled={!canNext} onClick={onNext}>
          Next: voter criteria
        </button>
      </div>
    </div>
  )
}