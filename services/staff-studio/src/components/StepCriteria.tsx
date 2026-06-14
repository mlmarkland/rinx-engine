import type { ElectionRule, PreviewResult, SegmentFilter, SegmentMeta } from '../types'
import { electionGroupsFromMeta } from '../lib/elections'
import {
  electionLabel,
  removeElectionRule,
  toggleArray,
  upsertElectionRule,
} from '../lib/filter'
import { EngagementFlags } from './EngagementFlags'
import { PreviewBadge } from './PreviewBadge'
import { StepToolbar } from './StepToolbar'

type Props = {
  meta: SegmentMeta
  filter: SegmentFilter
  onChange: (filter: SegmentFilter) => void
  preview: PreviewResult | null
  previewLoading: boolean
  previewError: string | null
  onBack: () => void
  onNext: () => void
  onReset: () => void
}

function ElectionRows({
  elections,
  filter,
  onChange,
}: {
  elections: string[]
  filter: SegmentFilter
  onChange: (filter: SegmentFilter) => void
}) {
  const selectedElections = new Set(filter.elections.all.map((r) => r.electionDesc))

  function toggleElection(desc: string, on: boolean) {
    let all = filter.elections.all
    if (on) {
      const rule: ElectionRule = { electionDesc: desc, voted: true, votedParty: ['REP'] }
      all = upsertElectionRule(all, rule)
    } else {
      all = removeElectionRule(all, desc)
    }
    onChange({ ...filter, elections: { ...filter.elections, all } })
  }

  function updateElection(desc: string, patch: Partial<ElectionRule>) {
    const existing = filter.elections.all.find((r) => r.electionDesc === desc)
    if (!existing) return
    onChange({
      ...filter,
      elections: {
        ...filter.elections,
        all: upsertElectionRule(filter.elections.all, { ...existing, ...patch }),
      },
    })
  }

  return (
    <div className="election-list">
      {elections.map((desc) => {
        const on = selectedElections.has(desc)
        const rule = filter.elections.all.find((r) => r.electionDesc === desc)
        return (
          <div key={desc} className="election-row">
            <label className="chip-check">
              <input type="checkbox" checked={on} onChange={(e) => toggleElection(desc, e.target.checked)} />
              {electionLabel(desc)}
            </label>
            {on && rule && (
              <div className="election-options">
                <label>
                  Voted
                  <select
                    value={rule.voted ? 'yes' : 'no'}
                    onChange={(e) => updateElection(desc, { voted: e.target.value === 'yes' })}
                  >
                    <option value="yes">Yes</option>
                    <option value="no">No</option>
                  </select>
                </label>
                {rule.voted && (
                  <label>
                    Ballot
                    <select
                      value={rule.votedParty?.[0] || 'REP'}
                      onChange={(e) => updateElection(desc, { votedParty: [e.target.value] })}
                    >
                      <option value="REP">REP</option>
                      <option value="DEM">DEM</option>
                      <option value="UNA">UNA</option>
                    </select>
                  </label>
                )}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

export function StepCriteria({
  meta,
  filter,
  onChange,
  preview,
  previewLoading,
  previewError,
  onBack,
  onNext,
  onReset,
}: Props) {
  const reg = filter.registration
  const { primaries, generals } = electionGroupsFromMeta(meta)
  function setReg(patch: Partial<typeof reg>) {
    onChange({ ...filter, registration: { ...reg, ...patch } })
  }

  const activeOnly = reg.status?.includes('A') ?? true
  const includeInactive = reg.status !== null && reg.status.length === 0

  function setActiveOnly(on: boolean) {
    setReg({ status: on ? ['A'] : [] })
  }

  return (
    <div className="panel">
      <h2>Voter criteria & engagement</h2>
      <StepToolbar onReset={onReset} />

      <fieldset className="field">
        <legend>Registration status</legend>
        <label className="chip-check">
          <input
            type="checkbox"
            checked={activeOnly && !includeInactive}
            onChange={(e) => setActiveOnly(e.target.checked)}
          />
          Active only (default)
        </label>
        <label className="chip-check">
          <input
            type="checkbox"
            checked={includeInactive}
            onChange={(e) => setReg({ status: e.target.checked ? [] : ['A'] })}
          />
          Include inactive
        </label>
      </fieldset>

      <fieldset className="field">
        <legend>Party</legend>
        <div className="chip-grid">
          {meta.partyCodes.map((p) => (
            <label key={p} className="chip-check">
              <input
                type="checkbox"
                checked={reg.party?.includes(p) ?? false}
                onChange={() => setReg({ party: toggleArray(reg.party || [], p) })}
              />
              {p}
            </label>
          ))}
        </div>
      </fieldset>

      <EngagementFlags filter={filter} onChange={onChange} />

      <fieldset className="field">
        <legend>Even-year primaries — must have voted in all selected</legend>
        <ElectionRows elections={primaries} filter={filter} onChange={onChange} />
      </fieldset>

      <fieldset className="field">
        <legend>General elections — must have voted in all selected</legend>
        <ElectionRows elections={generals} filter={filter} onChange={onChange} />
      </fieldset>

      <PreviewBadge
        preview={preview}
        loading={previewLoading}
        error={previewError}
        cap={meta.caps.studio}
      />

      <div className="actions">
        <button type="button" className="btn" onClick={onBack}>
          Back
        </button>
        <button type="button" className="btn primary" onClick={onNext}>
          Next: review
        </button>
      </div>
    </div>
  )
}