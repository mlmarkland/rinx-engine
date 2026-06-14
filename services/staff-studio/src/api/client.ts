import type {
  ArmJobDetail,
  ArmJobSummary,
  CoiSuggestion,
  ExportStatus,
  GeoPreset,
  PreviewResult,
  PullResult,
  RecentExport,
  SavedSegment,
  SegmentFilter,
  SegmentMeta,
} from '../types'

const API_BASE = (import.meta.env.VITE_API_BASE as string | undefined) || '/api'

const PREVIEW_POLL_MS = 2000
const PREVIEW_MAX_WAIT_MS = 300_000
const PREVIEW_START_RETRIES = 3

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'))
      return
    }
    const timer = setTimeout(resolve, ms)
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(timer)
        reject(new DOMException('Aborted', 'AbortError'))
      },
      { once: true },
    )
  })
}

function parseApiError(text: string, status: number, statusText: string): string {
  const trimmed = text.trimStart()
  if (
    trimmed.startsWith('<!DOCTYPE') ||
    trimmed.startsWith('<html') ||
    text.includes('Gateway time-out') ||
    status === 504
  ) {
    return 'Preview gateway timed out — retrying automatically. Large filters are supported; please wait.'
  }
  try {
    const body = text ? JSON.parse(text) : null
    return (
      (body as { detail?: string; message?: string })?.detail ||
      (body as { message?: string })?.message ||
      statusText
    )
  } catch {
    return text.slice(0, 200) || statusText
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
  })
  const text = await res.text()
  if (!res.ok) {
    throw new Error(parseApiError(text, res.status, res.statusText))
  }
  if (!text) return null as T
  try {
    return JSON.parse(text) as T
  } catch {
    throw new Error(parseApiError(text, res.status, res.statusText))
  }
}

export async function fetchStaffEmail(): Promise<string | null> {
  try {
    const res = await fetch(`${API_BASE}/me`)
    if (!res.ok) return null
    const data = (await res.json()) as { email?: string | null }
    return data.email || null
  } catch {
    return null
  }
}

export function fetchMeta(): Promise<SegmentMeta> {
  return request<SegmentMeta>('/v1/staff/segments/meta')
}

type PreviewStart = { ok: boolean; previewId: string; status: string }

type PreviewStatus = PreviewResult & { previewId?: string; status?: string; error?: string }

async function pollPreview(previewId: string, signal?: AbortSignal): Promise<PreviewResult> {
  const started = Date.now()
  while (Date.now() - started < PREVIEW_MAX_WAIT_MS) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
    const status = await request<PreviewStatus>(
      `/v1/staff/segments/preview/status/${encodeURIComponent(previewId)}`,
    )
    if (status.status === 'complete') {
      const { previewId: _id, status: _st, ...result } = status
      return result as PreviewResult
    }
    if (status.status === 'failed') {
      throw new Error(status.error || 'Preview failed')
    }
    await sleep(PREVIEW_POLL_MS, signal)
  }
  throw new Error('Preview still running — wait a moment and criteria will update when complete.')
}

async function startPreviewAsync(filter: SegmentFilter, signal?: AbortSignal): Promise<PreviewStart> {
  let lastError: Error | null = null
  for (let attempt = 0; attempt < PREVIEW_START_RETRIES; attempt += 1) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
    try {
      return await request<PreviewStart>('/v1/staff/segments/preview/async', {
        method: 'POST',
        body: JSON.stringify({ filter, role: 'studio' }),
        signal,
      })
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err))
      const retryable =
        lastError.message.includes('gateway') ||
        lastError.message.includes('504') ||
        lastError.message.includes('503')
      if (!retryable || attempt + 1 >= PREVIEW_START_RETRIES) throw lastError
      await sleep(1500 * (attempt + 1), signal)
    }
  }
  throw lastError || new Error('Preview failed to start')
}

export async function previewSegment(filter: SegmentFilter, signal?: AbortSignal): Promise<PreviewResult> {
  const start = await startPreviewAsync(filter, signal)
  return pollPreview(start.previewId, signal)
}

export function deleteSegmentExport(exportId: string): Promise<{ ok: boolean; deleted: boolean }> {
  return request<{ ok: boolean; deleted: boolean }>(
    `/v1/staff/segments/exports/${encodeURIComponent(exportId)}`,
    { method: 'DELETE' },
  )
}

export function pullSegment(
  filter: SegmentFilter,
  requestedBy: string,
  label?: string,
  definitionId?: string,
): Promise<PullResult> {
  return request<PullResult>('/v1/staff/segments/pull', {
    method: 'POST',
    body: JSON.stringify({ filter, requestedBy, role: 'studio', label, definitionId }),
  })
}

export type SegmentDefinitionApi = SavedSegment & { definitionId: string; createdBy?: string }

export function listSegmentDefinitions(createdBy?: string): Promise<{
  ok: boolean
  definitions: Array<{
    definitionId: string
    name: string
    filter: SegmentFilter
    lastCount?: number | null
    updatedAt?: string
    exportIds?: string[]
    createdBy?: string
  }>
}> {
  const qs = createdBy ? `?createdBy=${encodeURIComponent(createdBy)}` : ''
  return request(`/v1/staff/segments/definitions${qs}`)
}

export function createSegmentDefinition(body: {
  name: string
  filter: SegmentFilter
  createdBy: string
  lastCount?: number
  description?: string
  exportId?: string
}): Promise<{ ok: boolean; definition: SegmentDefinitionApi }> {
  return request('/v1/staff/segments/definitions', {
    method: 'POST',
    body: JSON.stringify({
      name: body.name,
      filter: body.filter,
      createdBy: body.createdBy,
      lastCount: body.lastCount,
      description: body.description,
      exportId: body.exportId,
    }),
  })
}

export function updateSegmentDefinition(
  definitionId: string,
  body: {
    name?: string
    filter?: SegmentFilter
    lastCount?: number
    description?: string
    exportId?: string
  },
): Promise<{ ok: boolean; definition: SegmentDefinitionApi }> {
  return request(`/v1/staff/segments/definitions/${encodeURIComponent(definitionId)}`, {
    method: 'PUT',
    body: JSON.stringify(body),
  })
}

export function deleteSegmentDefinition(
  definitionId: string,
): Promise<{ ok: boolean; deleted: boolean; exportsPurged?: number }> {
  return request(`/v1/staff/segments/definitions/${encodeURIComponent(definitionId)}`, {
    method: 'DELETE',
  })
}

export function listRecentExports(requestedBy?: string): Promise<{
  ok: boolean
  exports: RecentExport[]
}> {
  const qs = requestedBy ? `?requestedBy=${encodeURIComponent(requestedBy)}` : ''
  return request(`/v1/staff/segments/exports/recent${qs}`)
}

export function getExport(exportId: string): Promise<ExportStatus> {
  return request<ExportStatus>(`/v1/staff/segments/${exportId}`)
}

export type RowPage = {
  ok: boolean
  rows: Record<string, string>[]
  limit: number
  offset: number
  total: number
}

export function getExportRows(exportId: string, limit = 200, offset = 0): Promise<RowPage> {
  return request<RowPage>(`/v1/staff/segments/${exportId}/rows?limit=${limit}&offset=${offset}`)
}

export function fetchArmJobs(params?: {
  status?: string
  reviewStatus?: string
  limit?: number
}): Promise<{ ok: boolean; jobs: ArmJobSummary[] }> {
  const qs = new URLSearchParams()
  if (params?.status) qs.set('status', params.status)
  if (params?.reviewStatus) qs.set('reviewStatus', params.reviewStatus)
  qs.set('limit', String(params?.limit ?? 200))
  const q = qs.toString()
  return request<{ ok: boolean; jobs: ArmJobSummary[] }>(
    `/v1/staff/jobs?${q}`,
  )
}

export function fetchArmJobsAwaitingCount(): Promise<{ ok: boolean; awaitingReview: number }> {
  return request<{ ok: boolean; awaitingReview: number }>(
    `/v1/staff/jobs/queue-summary?_=${Date.now()}`,
  )
}

export function fetchArmJobDetail(jobId: string): Promise<{ ok: boolean; job: ArmJobDetail }> {
  return request<{ ok: boolean; job: ArmJobDetail }>(
    `/v1/staff/jobs/${encodeURIComponent(jobId)}`,
  )
}

export function reviewArmJob(
  jobId: string,
  body: { reviewedBy: string; reviewStatus: 'reviewed' | 'rejected'; reviewNote?: string },
): Promise<{ ok: boolean; jobId: string; reviewStatus: string }> {
  return request(`/v1/staff/jobs/${encodeURIComponent(jobId)}/review`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  })
}

export function commitArmJob(
  jobId: string,
  actor: string,
): Promise<{ ok: boolean; jobId: string; status: string; districtCount: number }> {
  return request(`/v1/staff/jobs/${encodeURIComponent(jobId)}/commit`, {
    method: 'POST',
    body: JSON.stringify({ actor }),
  })
}

export type BulkReviewDecision = {
  jobId: string
  reviewStatus: 'reviewed' | 'rejected'
  reviewNote?: string
}

export function bulkReviewArmJobs(
  reviewedBy: string,
  decisions: BulkReviewDecision[],
): Promise<{
  ok: boolean
  applied: BulkReviewDecision[]
  errors: Array<{ jobId: string | null; error: string }>
  appliedCount: number
}> {
  return request('/v1/staff/jobs/bulk-review', {
    method: 'POST',
    body: JSON.stringify({ reviewedBy, decisions }),
  })
}

export function bulkCommitArmJobs(
  actor: string,
  jobIds: string[],
): Promise<{
  ok: boolean
  jobIds: string[]
  status: string
  districtCount: number
  merged: boolean
}> {
  return request('/v1/staff/jobs/bulk-commit', {
    method: 'POST',
    body: JSON.stringify({ actor, jobIds }),
  })
}

export function clearMapOverlay(actor: string): Promise<{ ok: boolean; cleared: boolean }> {
  return request(`/v1/staff/map-overlay?actor=${encodeURIComponent(actor)}`, {
    method: 'DELETE',
  })
}

export type PublicInputStatus = {
  ok: boolean
  hasActiveOverlay: boolean
  hasBackup: boolean
  backedUpAt: string | null
  backedUpBy: string | null
  backupJobCount: number
  confirmPhrase: string
}

export function fetchPublicInputStatus(): Promise<PublicInputStatus> {
  return request<PublicInputStatus>('/v1/staff/public-input/status')
}

export function clearAllPublicSegments(
  actor: string,
  confirmPhrase: string,
): Promise<{ ok: boolean; cleared: boolean; backedUp: boolean }> {
  return request('/v1/staff/public-input/clear-all', {
    method: 'POST',
    body: JSON.stringify({ actor, confirmPhrase }),
  })
}

export function restorePublicInput(
  actor: string,
): Promise<{ ok: boolean; restored: boolean; jobCount: number; mergedJobIds: string[] }> {
  return request('/v1/staff/public-input/restore', {
    method: 'POST',
    body: JSON.stringify({ actor }),
  })
}

export function fetchCoiSuggestions(
  state = 'NC',
  status = 'pending',
): Promise<{ ok: boolean; stateCode: string; status: string; suggestions: CoiSuggestion[] }> {
  const qs = new URLSearchParams({ state, status })
  return request(`/v1/staff/coi/suggestions?${qs}`)
}

export function runCoiTierB(
  stateCode = 'NC',
  persist = true,
): Promise<{
  ok: boolean
  stateCode: string
  runId: string
  edgeCount: number
  suggestionCount: number
  suggestions: CoiSuggestion[]
}> {
  return request('/v1/staff/coi/run-tier-b', {
    method: 'POST',
    body: JSON.stringify({ stateCode, persist }),
  })
}

export function promoteCoiSuggestion(
  suggestionId: string,
  actor: string,
  name?: string,
): Promise<{ ok: boolean; preset: GeoPreset; suggestionId: string }> {
  return request(`/v1/staff/coi/suggestions/${encodeURIComponent(suggestionId)}/promote`, {
    method: 'POST',
    body: JSON.stringify({ actor, name }),
  })
}

export function dismissCoiSuggestion(
  suggestionId: string,
  actor: string,
): Promise<{ ok: boolean; suggestionId: string; status: string }> {
  return request(`/v1/staff/coi/suggestions/${encodeURIComponent(suggestionId)}/dismiss`, {
    method: 'POST',
    body: JSON.stringify({ actor }),
  })
}

export function fetchGeoPresets(
  state = 'NC',
): Promise<{ ok: boolean; stateCode: string; presets: GeoPreset[] }> {
  const qs = new URLSearchParams({ state })
  return request(`/v1/staff/geo-presets?${qs}`)
}

export async function fetchAllRows(exportId: string, total: number): Promise<Record<string, string>[]> {
  const pageSize = 200
  const rows: Record<string, string>[] = []
  for (let offset = 0; offset < total; offset += pageSize) {
    const page = await getExportRows(exportId, pageSize, offset)
    rows.push(...page.rows)
  }
  return rows
}