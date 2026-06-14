import type { FeatureRule, SegmentFilter } from '../types'

const PRIMARY_FIGHTER_THRESHOLD = 4 / 6
const PROPENSITY_FIELDS = new Set(['primaryFighter', 'primaryPropensityRaw'])

function ruleField(rule: FeatureRule): string {
  return String(rule.field || '').trim()
}

function ruleOp(rule: FeatureRule): string {
  return String(rule.op || '').trim().toLowerCase()
}

function effectivePropensityFloor(rules: FeatureRule[]): { floor: number | null; fighter: boolean } {
  let floor: number | null = null
  let fighter = false
  for (const rule of rules) {
    const field = ruleField(rule)
    const op = ruleOp(rule)
    if (field === 'primaryFighter' && op === 'eq' && Number(rule.value) === 1) {
      fighter = true
      floor = Math.max(floor ?? 0, PRIMARY_FIGHTER_THRESHOLD)
    } else if (field === 'primaryPropensityRaw' && (op === 'gte' || op === 'gt') && rule.value != null) {
      let threshold = Number(rule.value)
      if (op === 'gt') threshold += 1e-9
      floor = Math.max(floor ?? 0, threshold)
    }
  }
  return { floor, fighter }
}

function mergeThresholdRules(
  rules: FeatureRule[],
  field: string,
): { rules: FeatureRule[]; notes: string[] } {
  const notes: string[] = []
  const gteRules = rules.filter((r) => ruleField(r) === field && ['gte', 'gt'].includes(ruleOp(r)))
  const lteRules = rules.filter((r) => ruleField(r) === field && ['lte', 'lt'].includes(ruleOp(r)))
  const other = rules.filter((r) => ruleField(r) !== field)

  let mergedGte = gteRules
  if (gteRules.length > 1) {
    const best = Math.max(...gteRules.map((r) => Number(r.value) || 0))
    notes.push(`Merged ${gteRules.length} ${field} minimums → ≥ ${best.toFixed(3)}`)
    mergedGte = [{ field, op: 'gte', value: best }]
  }

  if (mergedGte.length && lteRules.length) {
    const minV = Number(mergedGte[0].value) || 0
    const maxV = Number(lteRules[0].value) || 0
    if (minV > maxV) {
      throw new Error(`Impossible ${field} range: minimum ${minV.toFixed(3)} exceeds maximum ${maxV.toFixed(3)}`)
    }
  }

  return { rules: [...other, ...mergedGte, ...lteRules], notes }
}

export function adjudicateFeatures(filter: SegmentFilter): { filter: SegmentFilter; notes: string[] } {
  const notes: string[] = []
  let all = [...filter.features.all]

  if (!all.length) {
    return { filter, notes }
  }

  const { floor, fighter } = effectivePropensityFloor(all)
  const propensityRules = all.filter((r) => PROPENSITY_FIELDS.has(ruleField(r)))
  let nonPropensity = all.filter((r) => !PROPENSITY_FIELDS.has(ruleField(r)))

  if (propensityRules.length > 1 && floor != null) {
    if (fighter && floor >= PRIMARY_FIGHTER_THRESHOLD - 1e-9) {
      all = nonPropensity.concat([{ field: 'primaryFighter', op: 'eq', value: 1 }])
      notes.push(
        `Propensity bands adjudicated: ${propensityRules.length} overlapping rules → Primary fighter (≥ ${Math.round(PRIMARY_FIGHTER_THRESHOLD * 6)}/6 primaries)`,
      )
    } else {
      all = nonPropensity.concat([{ field: 'primaryPropensityRaw', op: 'gte', value: Math.round(floor * 1e6) / 1e6 }])
      notes.push(
        `Propensity bands adjudicated: ${propensityRules.length} overlapping rules → primary propensity ≥ ${Math.round(floor * 100)}%`,
      )
    }
  }

  for (const field of ['gopLoyaltyComposite', 'trumpGeneralLoyalty', 'trump2024BallotRepShare', 'effectivePropensity']) {
    const merged = mergeThresholdRules(all, field)
    if (merged.notes.length) {
      all = merged.rules
      notes.push(...merged.notes)
    }
  }

  const elections = filter.elections.all
  const deduped: typeof elections = []
  const seen = new Set<string>()
  for (const rule of elections) {
    const key = rule.electionDesc?.trim()
    if (!key || seen.has(key)) {
      if (key && seen.has(key)) notes.push(`Duplicate election rule dropped: ${key}`)
      continue
    }
    seen.add(key)
    deduped.push(rule)
  }
  if (deduped.length > 1) {
    notes.push(`Election criteria: voter must match all ${deduped.length} selected elections (AND)`)
  }

  return {
    filter: {
      ...filter,
      features: { ...filter.features, all },
      elections: { ...filter.elections, all: deduped },
    },
    notes,
  }
}

export function hasOverlappingPropensity(filter: SegmentFilter): boolean {
  const propensity = filter.features.all.filter((r) => PROPENSITY_FIELDS.has(ruleField(r)))
  return propensity.length > 1
}