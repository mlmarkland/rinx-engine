import type { SegmentMeta } from '../types'

/** Mirrors nc_history_config.STUDIO_* when API meta is stale. */
export const FALLBACK_PRIMARY_ELECTIONS = [
  '03/03/2026 PRIMARY',
  '03/05/2024 PRIMARY',
  '05/17/2022 PRIMARY',
  '03/03/2020 PRIMARY',
  '05/08/2018 PRIMARY',
  '06/07/2016 CONGRESSIONAL PRIMARY',
]

export const FALLBACK_GENERAL_ELECTIONS = [
  '11/05/2024 GENERAL',
  '11/08/2022 GENERAL',
  '11/03/2020 GENERAL',
  '11/06/2018 GENERAL',
  '11/08/2016 GENERAL',
]

const EXCLUDED_PATTERNS =
  /MUNICIPAL|RUNOFF|SPECIAL|SECOND\s+PRIMARY|FIRE|SCHOOL|BOND|REFERENDUM/i

export function isStudioElection(desc: string): boolean {
  if (EXCLUDED_PATTERNS.test(desc)) return false
  return /\bPRIMARY\b/i.test(desc) || /\bGENERAL\b/i.test(desc)
}

export function electionGroupsFromMeta(meta: SegmentMeta): {
  primaries: string[]
  generals: string[]
} {
  if (meta.electionGroups?.primaries?.length || meta.electionGroups?.generals?.length) {
    return {
      primaries: meta.electionGroups.primaries || [],
      generals: meta.electionGroups.generals || [],
    }
  }
  const fromList = (meta.elections || []).filter(isStudioElection)
  if (fromList.length) {
    return {
      primaries: fromList.filter((d) => /\bPRIMARY\b/i.test(d)),
      generals: fromList.filter((d) => /\bGENERAL\b/i.test(d)),
    }
  }
  return {
    primaries: FALLBACK_PRIMARY_ELECTIONS,
    generals: FALLBACK_GENERAL_ELECTIONS,
  }
}