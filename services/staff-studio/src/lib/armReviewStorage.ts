const REVIEWER_KEY = 'rinxArmReviewer'
const REJECTOR_KEY = 'rinxArmRejector'
const REJECT_REASON_KEY = 'rinxArmRejectReason'
const DISMISSED_JOBS_KEY = 'rinxArmDismissedJobs'

export const NUCLEAR_CLEAR_PHRASE = 'Delete All Public Input'

export function loadArmReviewer(fallback = ''): string {
  try {
    return localStorage.getItem(REVIEWER_KEY) || fallback
  } catch {
    return fallback
  }
}

export function saveArmReviewer(name: string): void {
  try {
    localStorage.setItem(REVIEWER_KEY, name.trim())
  } catch {
    /* ignore quota */
  }
}

export function loadArmRejector(fallback = ''): string {
  try {
    return localStorage.getItem(REJECTOR_KEY) || fallback
  } catch {
    return fallback
  }
}

export function saveArmRejector(name: string): void {
  try {
    localStorage.setItem(REJECTOR_KEY, name.trim())
  } catch {
    /* ignore */
  }
}

export function loadArmRejectReason(): string {
  try {
    return localStorage.getItem(REJECT_REASON_KEY) || ''
  } catch {
    return ''
  }
}

export function saveArmRejectReason(reason: string): void {
  try {
    localStorage.setItem(REJECT_REASON_KEY, reason.trim())
  } catch {
    /* ignore */
  }
}

export function loadDismissedJobIds(): Set<string> {
  try {
    const raw = localStorage.getItem(DISMISSED_JOBS_KEY)
    if (!raw) return new Set()
    const parsed = JSON.parse(raw) as string[]
    return new Set(Array.isArray(parsed) ? parsed : [])
  } catch {
    return new Set()
  }
}

export function dismissArmJobs(jobIds: string[]): void {
  if (!jobIds.length) return
  try {
    const existing = loadDismissedJobIds()
    jobIds.forEach((id) => existing.add(id))
    localStorage.setItem(DISMISSED_JOBS_KEY, JSON.stringify([...existing]))
  } catch {
    /* ignore */
  }
}

export function clearDismissedArmJobs(): void {
  try {
    localStorage.removeItem(DISMISSED_JOBS_KEY)
  } catch {
    /* ignore */
  }
}