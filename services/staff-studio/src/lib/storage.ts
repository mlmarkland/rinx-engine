import {
  createSegmentDefinition,
  deleteSegmentDefinition,
  listRecentExports,
  listSegmentDefinitions,
  updateSegmentDefinition,
} from '../api/client'
import { normalizeFilter } from './filter'
import type { RecentExport, SavedSegment, SegmentMeta } from '../types'

const SAVED_KEY = 'rinx-studio-segments'
const RECENT_KEY = 'rinx-studio-exports'
const MIGRATED_KEY = 'rinx-studio-definitions-migrated'

function loadLocalSavedOnly(): SavedSegment[] {
  try {
    const raw = localStorage.getItem(SAVED_KEY)
    return raw ? (JSON.parse(raw) as SavedSegment[]) : []
  } catch {
    return []
  }
}

function mapDefinitionToSaved(
  definition: {
    definitionId: string
    name: string
    filter: SavedSegment['filter']
    lastCount?: number | null
    updatedAt?: string
    exportIds?: string[]
  },
  meta?: SegmentMeta | null,
): SavedSegment {
  return {
    id: definition.definitionId,
    name: definition.name,
    filter: meta ? normalizeFilter(definition.filter, meta) : definition.filter,
    lastCount: definition.lastCount ?? undefined,
    updatedAt: definition.updatedAt || new Date().toISOString(),
    exportIds: definition.exportIds?.length ? definition.exportIds : undefined,
  }
}

export async function migrateLocalStorageIfNeeded(
  meta: SegmentMeta,
  createdBy: string,
): Promise<void> {
  if (localStorage.getItem(MIGRATED_KEY) === '1') return
  const local = loadLocalSavedOnly()
  if (!local.length) {
    localStorage.setItem(MIGRATED_KEY, '1')
    return
  }
  for (const segment of local) {
    await createSegmentDefinition({
      name: segment.name,
      filter: normalizeFilter(segment.filter, meta),
      createdBy,
      lastCount: segment.lastCount,
    })
  }
  localStorage.removeItem(SAVED_KEY)
  localStorage.removeItem(RECENT_KEY)
  localStorage.setItem(MIGRATED_KEY, '1')
}

export async function fetchSavedSegments(
  meta?: SegmentMeta | null,
  createdBy?: string,
): Promise<SavedSegment[]> {
  if (meta && createdBy) {
    await migrateLocalStorageIfNeeded(meta, createdBy)
  }
  const res = await listSegmentDefinitions(createdBy)
  return res.definitions.map((d) => mapDefinitionToSaved(d, meta))
}

export async function persistSavedSegment(
  segment: SavedSegment,
  createdBy: string,
  existingDefinitionId?: string | null,
  exportId?: string,
): Promise<SavedSegment> {
  const payload = {
    name: segment.name,
    filter: segment.filter,
    createdBy,
    lastCount: segment.lastCount,
    exportId,
  }
  if (existingDefinitionId) {
    const res = await updateSegmentDefinition(existingDefinitionId, payload)
    return mapDefinitionToSaved(res.definition)
  }
  const res = await createSegmentDefinition(payload)
  return mapDefinitionToSaved(res.definition)
}

export async function removeSavedSegment(segmentId: string): Promise<void> {
  await deleteSegmentDefinition(segmentId)
}

export async function fetchRecentExports(requestedBy?: string): Promise<RecentExport[]> {
  const res = await listRecentExports(requestedBy)
  return res.exports.map((e) => ({
    exportId: e.exportId,
    label: e.label,
    status: e.status,
    rowCount: e.rowCount ?? undefined,
    createdAt: e.createdAt || new Date().toISOString(),
  }))
}