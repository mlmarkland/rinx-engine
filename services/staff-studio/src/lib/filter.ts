import { emptyFeatures, summarizeFeatures } from './bands'
import type { ElectionRule, SegmentFilter, SegmentMeta } from '../types'

export function defaultFilter(meta: SegmentMeta): SegmentFilter {
  return {
    version: meta.filterVersion,
    state: meta.state,
    featureSet: meta.featureSet,
    bandSchemaVersion: meta.bandSchemaVersion,
    geography: {
      congressionalDistricts: [],
      counties: [],
      vtds: [],
      precincts: [],
    },
    registration: {
      status: ['A'],
      party: ['REP', 'UNA'],
    },
    elections: structuredClone(meta.defaultElections),
    features: emptyFeatures(),
    output: {
      columnSet: 'walk_list',
      maxRows: meta.caps.studio,
    },
  }
}

/** Migrate v0.1 saved segments and API payloads missing features block. */
export function normalizeFilter(filter: SegmentFilter, meta: SegmentMeta): SegmentFilter {
  const raw = filter as SegmentFilter & { features?: SegmentFilter['features'] }
  const features = raw.features
  const hasFeatures =
    features &&
    (Array.isArray(features.all) || Array.isArray(features.any) || Array.isArray(features.none))

  return {
    ...filter,
    version: meta.filterVersion,
    featureSet: filter.featureSet || meta.featureSet,
    bandSchemaVersion: filter.bandSchemaVersion ?? meta.bandSchemaVersion,
    geography: {
      congressionalDistricts: filter.geography.congressionalDistricts || [],
      counties: filter.geography.counties || [],
      vtds: filter.geography.vtds || [],
      precincts: filter.geography.precincts || [],
    },
    features: hasFeatures
      ? {
          all: [...(features.all || [])],
          any: [...(features.any || [])],
          none: [...(features.none || [])],
        }
      : emptyFeatures(),
    output: {
      columnSet: filter.output?.columnSet || 'walk_list',
      maxRows: filter.output?.maxRows || meta.caps.studio,
      orderBy: filter.output?.orderBy,
    },
  }
}

export function parseVtdList(raw: string): string[] {
  return raw
    .split(/[\n,;]+/)
    .map((s) => s.trim())
    .filter(Boolean)
}

export function parsePrecinctPaste(
  raw: string,
  counties: string[],
): Array<{ county: string; precinct: string }> {
  const lines = raw
    .split(/[\n,;]+/)
    .map((s) => s.trim())
    .filter(Boolean)
  const out: Array<{ county: string; precinct: string }> = []
  for (const line of lines) {
    if (line.includes('|') || line.includes(':')) {
      const sep = line.includes('|') ? '|' : ':'
      const [county, precinct] = line.split(sep).map((s) => s.trim())
      if (county && precinct) out.push({ county: county.toUpperCase(), precinct })
    } else if (counties.length === 1) {
      out.push({ county: counties[0].toUpperCase(), precinct: line })
    }
  }
  return out
}

export function hasGeoConstraint(filter: SegmentFilter): boolean {
  const g = filter.geography
  return Boolean(
    g.congressionalDistricts.length ||
      g.counties.length ||
      g.vtds.length ||
      g.precincts.length,
  )
}

export function summarizeFilter(filter: SegmentFilter): string {
  const parts: string[] = []
  const g = filter.geography
  if (g.counties.length) {
    parts.push(g.counties.slice(0, 2).join(', ') + (g.counties.length > 2 ? '…' : ''))
  }
  if (g.congressionalDistricts.length) {
    parts.push('CD-' + g.congressionalDistricts.map((d) => d.padStart(2, '0')).join(', '))
  }
  if (g.precincts.length) parts.push(`${g.precincts.length} precinct(s)`)
  const parties = filter.registration.party
  if (parties?.length) parts.push(parties.join('/'))
  const active = filter.registration.status?.includes('A')
  if (active) parts.push('Active')
  const elec = filter.elections.all[0]
  if (elec?.voted) {
    const yr = elec.electionDesc.slice(-4) || elec.electionDesc
    const ballot = elec.votedParty?.length ? ` ${elec.votedParty.join('/')}` : ''
    parts.push(`voted ${yr}${ballot}`)
  }
  const bands = summarizeFeatures(filter)
  if (bands.length) parts.push(bands.join(' + '))
  return parts.join(' · ') || 'No criteria selected'
}

export function toggleArray<T>(arr: T[], value: T): T[] {
  return arr.includes(value) ? arr.filter((x) => x !== value) : [...arr, value]
}

export function electionLabel(desc: string): string {
  const m = desc.match(/^(\d{2})\/(\d{2})\/(\d{4})\s+(.+)$/)
  if (!m) return desc
  return `${m[3]} ${m[4]}`
}

export function upsertElectionRule(rules: ElectionRule[], rule: ElectionRule): ElectionRule[] {
  const idx = rules.findIndex((r) => r.electionDesc === rule.electionDesc)
  if (idx < 0) return [...rules, rule]
  const next = [...rules]
  next[idx] = rule
  return next
}

export function removeElectionRule(rules: ElectionRule[], electionDesc: string): ElectionRule[] {
  return rules.filter((r) => r.electionDesc !== electionDesc)
}