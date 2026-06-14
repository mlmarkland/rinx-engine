import type { SegmentFilter, SegmentMeta } from '../types'

export function countiesForCds(meta: SegmentMeta, cds: string[]): string[] {
  if (!cds.length) return meta.counties || []
  const map = meta.countiesByCd
  if (!map || !Object.keys(map).length) return meta.counties || []
  const out = new Set<string>()
  for (const cd of cds) {
    const key = cd.padStart(2, '0')
    for (const county of map[key] || []) out.add(county)
  }
  return [...out].sort()
}

export function pruneCountiesForCds(filter: SegmentFilter, meta: SegmentMeta): SegmentFilter {
  const cds = filter.geography.congressionalDistricts
  if (!cds.length) return filter
  const allowed = new Set(countiesForCds(meta, cds))
  const counties = filter.geography.counties.filter((c) => allowed.has(c))
  if (counties.length === filter.geography.counties.length) return filter
  return {
    ...filter,
    geography: { ...filter.geography, counties },
  }
}