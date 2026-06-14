import type { BandPreset, FeatureFieldMeta, FeatureRule, FeaturesBlock, SegmentFilter } from '../types'

const PRIMARY_FIGHTER_THRESHOLD = 4 / 6

export const BAND_PRESETS: BandPreset[] = [
  {
    id: 'primaryFighter',
    label: 'Primary fighter',
    note: '≥ 4 of 6 modeled even-year GOP primaries',
    rules: [{ field: 'primaryFighter', op: 'eq', value: 1 }],
  },
  {
    id: 'highPropensity',
    label: 'High propensity',
    note: 'Primary propensity ≥ 67% (4/6 primaries)',
    rules: [{ field: 'primaryPropensityRaw', op: 'gte', value: PRIMARY_FIGHTER_THRESHOLD }],
  },
  {
    id: 'mediumPropensity',
    label: 'Medium propensity',
    note: 'Primary propensity ≥ 33% (2/6 primaries)',
    rules: [{ field: 'primaryPropensityRaw', op: 'gte', value: 2 / 6 }],
  },
  {
    id: 'highLoyalty',
    label: 'High GOP loyalty',
    note: 'Composite loyalty ≥ 0.7',
    rules: [{ field: 'gopLoyaltyComposite', op: 'gte', value: 0.7 }],
  },
  {
    id: 'trumpLoyal',
    label: 'Trump-cycle loyal',
    note: 'REP general participation ≥ 0.7',
    rules: [{ field: 'trumpGeneralLoyalty', op: 'gte', value: 0.7 }],
  },
  {
    id: 'trump2024Rep',
    label: 'Trump 2024 REP ballot',
    note: 'Voted REP in 11/05/2024 GENERAL',
    rules: [{ field: 'trump2024BallotRepShare', op: 'gte', value: 1 }],
  },
]

export const ADVANCED_FLOAT_FIELDS = [
  'primaryPropensityRaw',
  'gopLoyaltyComposite',
  'trumpGeneralLoyalty',
  'trump2024BallotRepShare',
  'effectivePropensity',
] as const

export function emptyFeatures(): FeaturesBlock {
  return { all: [], any: [], none: [] }
}

export function ruleKey(rule: FeatureRule): string {
  return `${rule.field}:${rule.op}:${String(rule.value)}`
}

export function rulesMatch(a: FeatureRule, b: FeatureRule): boolean {
  return a.field === b.field && a.op === b.op && a.value === b.value
}

export function presetById(id: string): BandPreset | undefined {
  return BAND_PRESETS.find((p) => p.id === id)
}

export function isPresetActive(filter: SegmentFilter, presetId: string): boolean {
  const preset = presetById(presetId)
  if (!preset) return false
  const all = filter.features.all
  return preset.rules.every((need) => all.some((r) => rulesMatch(r, need)))
}

export function toggleBandPreset(filter: SegmentFilter, presetId: string): SegmentFilter {
  const preset = presetById(presetId)
  if (!preset) return filter
  const active = isPresetActive(filter, presetId)
  let all = [...filter.features.all]
  if (active) {
    for (const need of preset.rules) {
      all = all.filter((r) => !rulesMatch(r, need))
    }
  } else {
    for (const need of preset.rules) {
      if (!all.some((r) => rulesMatch(r, need))) all.push({ ...need })
    }
  }
  const next = { ...filter, features: { ...filter.features, all } }
  // Lazy import avoided — adjudication applied in EngagementFlags via parent onChange
  return next
}

export function getThresholdRule(filter: SegmentFilter, field: string): FeatureRule | undefined {
  return filter.features.all.find((r) => r.field === field && (r.op === 'gte' || r.op === 'lte'))
}

export function setThresholdRule(
  filter: SegmentFilter,
  field: string,
  op: 'gte' | 'lte',
  value: number | null,
): SegmentFilter {
  let all = filter.features.all.filter((r) => r.field !== field)
  if (value !== null && !Number.isNaN(value)) {
    all.push({ field, op, value })
  }
  return { ...filter, features: { ...filter.features, all } }
}

export function hasFeatureConstraints(filter: SegmentFilter): boolean {
  const f = filter.features
  return Boolean(f.all.length || f.any.length || f.none.length)
}

export function summarizeFeatures(filter: SegmentFilter): string[] {
  const labels: string[] = []
  for (const preset of BAND_PRESETS) {
    if (isPresetActive(filter, preset.id)) labels.push(preset.label)
  }
  for (const rule of filter.features.all) {
    if (BAND_PRESETS.some((p) => p.rules.some((r) => rulesMatch(r, rule)))) continue
    const metaLabel = rule.field
    if (rule.op === 'gte') labels.push(`${metaLabel} ≥ ${rule.value}`)
    else if (rule.op === 'lte') labels.push(`${metaLabel} ≤ ${rule.value}`)
    else labels.push(`${metaLabel} = ${String(rule.value)}`)
  }
  return labels
}

export function fieldMetaFor(
  fields: FeatureFieldMeta[] | undefined,
  field: string,
): FeatureFieldMeta | undefined {
  return fields?.find((f) => f.field === field)
}

export function filterSchemaMatchesMeta(filter: SegmentFilter, meta: {
  featureSet: string
  bandSchemaVersion: number
}): boolean {
  return (
    (filter.featureSet || meta.featureSet) === meta.featureSet &&
    (filter.bandSchemaVersion ?? meta.bandSchemaVersion) === meta.bandSchemaVersion
  )
}