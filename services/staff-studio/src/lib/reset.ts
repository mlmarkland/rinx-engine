import { emptyFeatures } from './bands'
import type { SegmentFilter, SegmentMeta } from '../types'

/** Clear geography only (step 1). */
export function resetGeography(filter: SegmentFilter): SegmentFilter {
  return {
    ...filter,
    geography: {
      congressionalDistricts: [],
      counties: [],
      vtds: [],
      precincts: [],
    },
  }
}

/** Reset voter criteria & engagement (step 2). */
export function resetCriteria(filter: SegmentFilter, meta: SegmentMeta): SegmentFilter {
  return {
    ...filter,
    registration: {
      status: ['A'],
      party: ['REP', 'UNA'],
    },
    elections: structuredClone(meta.defaultElections),
    features: emptyFeatures(),
  }
}