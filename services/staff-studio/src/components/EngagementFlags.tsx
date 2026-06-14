import { adjudicateFeatures, hasOverlappingPropensity } from '../lib/adjudication'
import { BAND_PRESETS, isPresetActive, toggleBandPreset } from '../lib/bands'
import type { SegmentFilter } from '../types'

const PROPENSITY_IDS = new Set(['primaryFighter', 'highPropensity', 'mediumPropensity'])
const LOYALTY_IDS = new Set(['highLoyalty', 'trumpLoyal', 'trump2024Rep'])

type Props = {
  filter: SegmentFilter
  onChange: (filter: SegmentFilter) => void
}

function chipsFor(ids: Set<string>) {
  return BAND_PRESETS.filter((p) => ids.has(p.id))
}

export function EngagementFlags({ filter, onChange }: Props) {
  const propensity = chipsFor(PROPENSITY_IDS)
  const loyalty = chipsFor(LOYALTY_IDS)
  const { notes: adjudicationNotes } = adjudicateFeatures(filter)
  const overlap = hasOverlappingPropensity(filter)

  function applyPreset(presetId: string) {
    const toggled = toggleBandPreset(filter, presetId)
    const { filter: adjudicated } = adjudicateFeatures(toggled)
    onChange(adjudicated)
  }

  return (
    <>
      <fieldset className="field">
        <legend>Primary propensity</legend>
        <div className="chip-grid band-presets">
          {propensity.map((preset) => {
            const on = isPresetActive(filter, preset.id)
            return (
              <button
                key={preset.id}
                type="button"
                className={`chip-btn ${on ? 'on' : ''}`}
                title={preset.note}
                onClick={() => applyPreset(preset.id)}
              >
                {preset.label}
              </button>
            )
          })}
        </div>
      </fieldset>

      <fieldset className="field">
        <legend>GOP loyalty</legend>
        <div className="chip-grid band-presets">
          {loyalty.map((preset) => {
            const on = isPresetActive(filter, preset.id)
            return (
              <button
                key={preset.id}
                type="button"
                className={`chip-btn ${on ? 'on' : ''}`}
                title={preset.note}
                onClick={() => applyPreset(preset.id)}
              >
                {preset.label}
              </button>
            )
          })}
        </div>
        <p className="hint">
          Loyalty flags combine (AND). Propensity tiers overlap — the engine keeps the strictest rule.
        </p>
      </fieldset>

      {(overlap || adjudicationNotes.length > 0) && (
        <div className="alert info">
          <strong>Effective criteria</strong>
          <ul className="preview-warnings">
            {adjudicationNotes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        </div>
      )}
    </>
  )
}