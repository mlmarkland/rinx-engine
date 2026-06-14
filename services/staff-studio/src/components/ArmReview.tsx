import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  bulkCommitArmJobs,
  bulkReviewArmJobs,
  clearAllPublicSegments,
  fetchArmJobDetail,
  fetchArmJobs,
  fetchPublicInputStatus,
  restorePublicInput,
  type PublicInputStatus,
} from '../api/client'
import {
  dismissArmJobs,
  loadArmRejectReason,
  loadArmRejector,
  loadArmReviewer,
  loadDismissedJobIds,
  NUCLEAR_CLEAR_PHRASE,
  saveArmRejectReason,
  saveArmRejector,
  saveArmReviewer,
} from '../lib/armReviewStorage'
import type { ArmJobSummary, ArmJobTopSegment } from '../types'

type Props = {
  staffEmail: string
  onBack: () => void
  onQueueChange?: () => void
}

type PendingDecision = 'approve' | 'reject'

function hitClass(rating?: string) {
  if (rating === 'HOT') return 'hit-hot'
  if (rating === 'WARM') return 'hit-warm'
  if (rating === 'COLD') return 'hit-cold'
  return ''
}

export function ArmReview({ staffEmail, onBack, onQueueChange }: Props) {
  const [jobs, setJobs] = useState<ArmJobSummary[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [pending, setPending] = useState<Record<string, PendingDecision>>({})
  const [applyOpen, setApplyOpen] = useState(false)
  const [reviewer, setReviewer] = useState('')
  const [rejector, setRejector] = useState('')
  const [rejectReason, setRejectReason] = useState('')
  const [previewJobId, setPreviewJobId] = useState<string | null>(null)
  const [previewSegments, setPreviewSegments] = useState<ArmJobTopSegment[]>([])
  const [previewLoading, setPreviewLoading] = useState(false)
  const [dismissedIds, setDismissedIds] = useState(() => loadDismissedJobIds())
  const [publicStatus, setPublicStatus] = useState<PublicInputStatus | null>(null)
  const [nuclearStep, setNuclearStep] = useState(0)
  const [nuclearActor, setNuclearActor] = useState('')
  const [nuclearPhrase, setNuclearPhrase] = useState('')

  const reload = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await fetchArmJobs({ limit: 200 })
      setJobs(res.jobs)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load ARM jobs')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    reload()
  }, [reload])

  useEffect(() => () => onQueueChange?.(), [onQueueChange])

  const refreshPublicStatus = useCallback(async () => {
    try {
      setPublicStatus(await fetchPublicInputStatus())
    } catch {
      setPublicStatus(null)
    }
  }, [])

  useEffect(() => {
    refreshPublicStatus()
  }, [refreshPublicStatus, jobs, busy])

  const visibleJobs = useMemo(
    () => jobs.filter((j) => !dismissedIds.has(j.jobId)),
    [jobs, dismissedIds],
  )

  const awaitingInList = useMemo(
    () =>
      visibleJobs.filter(
        (j) => j.reviewStatus === 'unreviewed' && j.status === 'pending_review',
      ).length,
    [visibleJobs],
  )

  const commitCandidates = useMemo(
    () =>
      jobs.filter(
        (j) =>
          j.reviewStatus === 'reviewed' &&
          j.status !== 'committed' &&
          j.status !== 'rejected',
      ),
    [jobs],
  )

  const pendingEntries = useMemo(
    () => Object.entries(pending).filter(([, v]) => v === 'approve' || v === 'reject'),
    [pending],
  )

  const hasRejectPending = pendingEntries.some(([, v]) => v === 'reject')
  const showApply = pendingEntries.length > 0
  const showCommit = !showApply && commitCandidates.length > 0
  const hasActionable =
    jobs.some((j) => j.reviewStatus === 'unreviewed') || commitCandidates.length > 0
  const showClearList =
    visibleJobs.length > 0 &&
    !hasActionable &&
    visibleJobs.every(
      (j) =>
        j.status === 'committed' ||
        j.status === 'rejected' ||
        j.reviewStatus === 'rejected',
    )
  const phraseMatches = nuclearPhrase.trim() === NUCLEAR_CLEAR_PHRASE

  function setDecision(jobId: string, decision: PendingDecision | null) {
    setPending((prev) => {
      const next = { ...prev }
      if (!decision) delete next[jobId]
      else next[jobId] = decision
      return next
    })
  }

  function openApplyModal() {
    setReviewer(loadArmReviewer(staffEmail))
    setRejector(loadArmRejector(staffEmail))
    setRejectReason(loadArmRejectReason())
    setApplyOpen(true)
  }

  async function handleApply() {
    const reviewedBy = reviewer.trim()
    if (!reviewedBy) {
      setError('Reviewer name is required')
      return
    }
    if (hasRejectPending && !rejector.trim()) {
      setError('Rejector name is required when rejecting jobs')
      return
    }

    const decisions = pendingEntries.map(([jobId, decision]) => ({
      jobId,
      reviewStatus: (decision === 'approve' ? 'reviewed' : 'rejected') as 'reviewed' | 'rejected',
      reviewNote:
        decision === 'reject' ? rejectReason.trim() || undefined : undefined,
    }))

    setBusy(true)
    setError(null)
    try {
      const res = await bulkReviewArmJobs(reviewedBy, decisions)
      saveArmReviewer(reviewedBy)
      if (hasRejectPending) {
        saveArmRejector(rejector.trim())
        saveArmRejectReason(rejectReason)
      }
      if (res.errors?.length) {
        setError(
          `Applied ${res.appliedCount}; ${res.errors.length} failed: ${res.errors.map((e) => e.error).join('; ')}`,
        )
      }
      setPending({})
      setApplyOpen(false)
      await reload()
      onQueueChange?.()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Apply failed')
    } finally {
      setBusy(false)
    }
  }

  async function handleCommit() {
    const actor = loadArmReviewer(staffEmail)
    const name = window.prompt('Commit actor name (required)', actor)
    if (!name?.trim()) return

    setBusy(true)
    setError(null)
    try {
      const committedIds = commitCandidates.map((j) => j.jobId)
      await bulkCommitArmJobs(name.trim(), committedIds)
      saveArmReviewer(name.trim())
      dismissArmJobs(committedIds)
      setDismissedIds(loadDismissedJobIds())
      await reload()
      await refreshPublicStatus()
      onQueueChange?.()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Commit failed')
    } finally {
      setBusy(false)
    }
  }

  async function openPreview(jobId: string) {
    setPreviewJobId(jobId)
    setPreviewLoading(true)
    setPreviewSegments([])
    try {
      const res = await fetchArmJobDetail(jobId)
      setPreviewSegments(res.job.topSegments || [])
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Preview failed')
      setPreviewJobId(null)
    } finally {
      setPreviewLoading(false)
    }
  }

  function handleClearCompletedList() {
    dismissArmJobs(visibleJobs.map((j) => j.jobId))
    setDismissedIds(loadDismissedJobIds())
  }

  async function handleNuclearClear() {
    const actor = nuclearActor.trim()
    if (!actor) {
      setError('Actor name is required')
      return
    }
    if (!phraseMatches) {
      setError(`Type exactly: ${NUCLEAR_CLEAR_PHRASE}`)
      return
    }
    setBusy(true)
    setError(null)
    try {
      await clearAllPublicSegments(actor, NUCLEAR_CLEAR_PHRASE)
      saveArmReviewer(actor)
      setNuclearStep(0)
      setNuclearPhrase('')
      await refreshPublicStatus()
      onQueueChange?.()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Clear all failed')
    } finally {
      setBusy(false)
    }
  }

  async function handleRestorePublicInput() {
    const actor = loadArmReviewer(staffEmail)
    const name = window.prompt('Restore actor name (required)', actor)
    if (!name?.trim()) return
    if (
      !window.confirm(
        'Restore the last backed-up public segment overlay to www? This replaces the current public overlay.',
      )
    ) {
      return
    }
    setBusy(true)
    setError(null)
    try {
      await restorePublicInput(name.trim())
      saveArmReviewer(name.trim())
      await refreshPublicStatus()
      onQueueChange?.()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Restore failed')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="panel wide arm-review">
      <div className="results-header">
        <div>
          <h2>ARM Review</h2>
          <p className="muted">
            Donor ARM runs → check approve/reject → apply in one pass → commit merged overlay to
            www.
            {awaitingInList > 0 && (
              <>
                {' '}
                · <strong>{awaitingInList}</strong> awaiting review
              </>
            )}
          </p>
        </div>
        <div className="results-actions">
          <button type="button" className="btn" onClick={reload} disabled={loading || busy}>
            Refresh
          </button>
          <button type="button" className="btn" onClick={onBack}>
            Home
          </button>
        </div>
      </div>

      {error && <div className="alert error">{error}</div>}
      {loading && <p className="muted">Loading ARM queue…</p>}

      {!loading && visibleJobs.length === 0 && jobs.length === 0 && (
        <p className="muted">
          No ARM jobs in queue. Donor runs appear here within ~2 minutes of completion.
        </p>
      )}

      {!loading && visibleJobs.length === 0 && jobs.length > 0 && (
        <p className="muted">
          Completed jobs cleared from this list. Refresh reloads the server queue.
        </p>
      )}

      {visibleJobs.length > 0 && (
        <div className="table-wrap arm-table-wrap">
          <table className="table arm-table">
            <thead>
              <tr>
                <th>Job</th>
                <th>Completed</th>
                <th>Districts</th>
                <th>Segments</th>
                <th>Voters</th>
                <th>Preset</th>
                <th>Review</th>
                <th>Map</th>
                <th>Approve</th>
                <th>Reject</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {visibleJobs.map((job) => {
                const isUnreviewed = job.reviewStatus === 'unreviewed'
                const decision = pending[job.jobId]
                return (
                  <tr key={job.jobId}>
                    <td className="mono">{job.jobId}</td>
                    <td>{job.completedAt ? new Date(job.completedAt).toLocaleString() : '—'}</td>
                    <td>{job.districts?.length ?? 0}</td>
                    <td>{job.segmentCount ?? '—'}</td>
                    <td>{job.voterCount?.toLocaleString() ?? '—'}</td>
                    <td>{job.preset || '—'}</td>
                    <td>
                      <span className={`chip ${job.reviewStatus || 'unreviewed'}`}>
                        {job.reviewStatus || 'unreviewed'}
                      </span>
                    </td>
                    <td>
                      <span className={`chip ${job.status || 'pending'}`}>{job.status}</span>
                    </td>
                    <td>
                      {isUnreviewed ? (
                        <input
                          type="checkbox"
                          aria-label={`Approve ${job.jobId}`}
                          checked={decision === 'approve'}
                          disabled={busy}
                          onChange={(e) =>
                            setDecision(job.jobId, e.target.checked ? 'approve' : null)
                          }
                        />
                      ) : (
                        '—'
                      )}
                    </td>
                    <td>
                      {isUnreviewed ? (
                        <input
                          type="checkbox"
                          aria-label={`Reject ${job.jobId}`}
                          checked={decision === 'reject'}
                          disabled={busy}
                          onChange={(e) =>
                            setDecision(job.jobId, e.target.checked ? 'reject' : null)
                          }
                        />
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="table-actions">
                      <button type="button" className="btn link" onClick={() => openPreview(job.jobId)}>
                        Preview
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      <div className="arm-review-footer">
        <div className="arm-list-actions">
          {showClearList && (
            <button
              type="button"
              className="btn subtle"
              disabled={busy}
              onClick={handleClearCompletedList}
            >
              Clear completed list
            </button>
          )}
        </div>

        <div className="arm-nuclear-actions">
          {nuclearStep === 0 && (
            <>
              <button
                type="button"
                className="btn danger"
                disabled={busy}
                onClick={() => {
                  setNuclearActor(loadArmReviewer(staffEmail))
                  setNuclearPhrase('')
                  setNuclearStep(1)
                }}
              >
                Clear All Public Segments
              </button>
              {publicStatus?.hasBackup && (
                <button
                  type="button"
                  className="btn"
                  disabled={busy}
                  onClick={handleRestorePublicInput}
                >
                  Restore Public Input
                </button>
              )}
            </>
          )}
          {nuclearStep === 1 && (
            <div className="arm-clear-steps">
              <p className="muted small">
                Step 1 of 3 — Nuclear clear removes all public segment overlay from www. A backup
                is saved automatically before deletion. Job audit history stays in Aurora.
              </p>
              <button type="button" className="btn" onClick={() => setNuclearStep(2)}>
                I understand — continue
              </button>
              <button
                type="button"
                className="btn link"
                onClick={() => setNuclearStep(0)}
              >
                Cancel
              </button>
            </div>
          )}
          {nuclearStep === 2 && (
            <div className="arm-clear-steps">
              <p className="muted small">Step 2 of 3 — Actor for audit trail.</p>
              <label className="field inline">
                <span>Actor</span>
                <input
                  type="text"
                  value={nuclearActor}
                  onChange={(e) => setNuclearActor(e.target.value)}
                  placeholder="Staff name"
                />
              </label>
              <button
                type="button"
                className="btn danger"
                disabled={!nuclearActor.trim()}
                onClick={() => setNuclearStep(3)}
              >
                Continue to typed confirm
              </button>
              <button
                type="button"
                className="btn link"
                onClick={() => setNuclearStep(0)}
              >
                Cancel
              </button>
            </div>
          )}
          {nuclearStep === 3 && (
            <div className="arm-clear-steps arm-nuclear-confirm">
              <p className="muted small">
                Step 3 of 3 — Type <strong>{NUCLEAR_CLEAR_PHRASE}</strong> to confirm.
              </p>
              <label className="field">
                <span>Confirmation phrase</span>
                <input
                  type="text"
                  value={nuclearPhrase}
                  onChange={(e) => setNuclearPhrase(e.target.value)}
                  placeholder={NUCLEAR_CLEAR_PHRASE}
                  autoComplete="off"
                  spellCheck={false}
                />
              </label>
              <button
                type="button"
                className="btn danger"
                disabled={busy || !phraseMatches}
                onClick={handleNuclearClear}
              >
                {busy ? 'Clearing…' : 'Delete all public input'}
              </button>
              <button
                type="button"
                className="btn link"
                onClick={() => {
                  setNuclearStep(0)
                  setNuclearPhrase('')
                }}
              >
                Cancel
              </button>
            </div>
          )}
          {publicStatus?.hasBackup && nuclearStep === 0 && publicStatus.backedUpAt && (
            <p className="muted small arm-backup-hint">
              Backup: {new Date(publicStatus.backedUpAt).toLocaleString()}
              {publicStatus.backupJobCount ? ` · ${publicStatus.backupJobCount} job(s)` : ''}
            </p>
          )}
        </div>

        <div className="arm-primary-action">
          {showApply && (
            <button
              type="button"
              className="btn primary"
              disabled={busy}
              onClick={openApplyModal}
            >
              Apply decisions ({pendingEntries.length})
            </button>
          )}
          {showCommit && (
            <button type="button" className="btn commit" disabled={busy} onClick={handleCommit}>
              Commit ({commitCandidates.length})
            </button>
          )}
        </div>
      </div>

      {applyOpen && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal">
            <div className="results-header">
              <h3>Apply decisions</h3>
              <button type="button" className="btn" onClick={() => setApplyOpen(false)}>
                Close
              </button>
            </div>
            <p className="muted small">
              Applies {pendingEntries.length} approval/rejection(s) in one pass. Commit is the next
              step.
            </p>
            <label className="field">
              <span>Reviewer name (required)</span>
              <input
                type="text"
                value={reviewer}
                onChange={(e) => setReviewer(e.target.value)}
                autoFocus
              />
            </label>
            {hasRejectPending && (
              <>
                <label className="field">
                  <span>Rejector name (required for rejects)</span>
                  <input
                    type="text"
                    value={rejector}
                    onChange={(e) => setRejector(e.target.value)}
                  />
                </label>
                <label className="field">
                  <span>Rejection note (optional)</span>
                  <textarea
                    rows={3}
                    value={rejectReason}
                    onChange={(e) => setRejectReason(e.target.value)}
                  />
                </label>
              </>
            )}
            <div className="actions">
              <button
                type="button"
                className="btn primary"
                disabled={busy}
                onClick={handleApply}
              >
                {busy ? 'Applying…' : 'Apply'}
              </button>
              <button type="button" className="btn" onClick={() => setApplyOpen(false)}>
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {previewJobId && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal">
            <div className="results-header">
              <h3>Preview — {previewJobId}</h3>
              <button type="button" className="btn" onClick={() => setPreviewJobId(null)}>
                Close
              </button>
            </div>
            {previewLoading && <p className="muted">Loading segments…</p>}
            {!previewLoading && previewSegments.length === 0 && (
              <p className="muted">No segments in this job.</p>
            )}
            {!previewLoading && previewSegments.length > 0 && (
              <table className="table dense">
                <thead>
                  <tr>
                    <th>CD</th>
                    <th>Label</th>
                    <th>Voters</th>
                    <th>Hit</th>
                    <th>Faction</th>
                  </tr>
                </thead>
                <tbody>
                  {previewSegments.map((seg) => (
                    <tr key={seg.id || `${seg.cdId}-${seg.label}`}>
                      <td>{seg.cdId}</td>
                      <td>{seg.label}</td>
                      <td>{seg.voterCount?.toLocaleString() ?? '—'}</td>
                      <td>
                        <span className={`hit-badge ${hitClass(seg.hitRating)}`}>
                          {seg.hitRating || '—'}
                        </span>
                      </td>
                      <td>{(seg.linkedCandidates?.length ?? 0) > 0 ? 'Incumbent' : 'Challenger'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}
    </div>
  )
}