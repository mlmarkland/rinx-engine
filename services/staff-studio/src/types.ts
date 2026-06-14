export type ElectionRule = {
  electionDesc: string
  voted: boolean
  votedParty?: string[]
}

export type FeatureOp = 'eq' | 'gte' | 'lte'

export type FeatureRule = {
  field: string
  op: FeatureOp
  value: number | boolean
}

export type FeaturesBlock = {
  all: FeatureRule[]
  any: FeatureRule[]
  none: FeatureRule[]
}

export type CoiSuggestion = {
  suggestionId: string
  stateCode: string
  counties: string[]
  countyFips: string[]
  label: string
  signals: {
    primaryCorr?: number | null
    trumpFileCorr?: number | null
    resultsSim?: number | null
    topSignal?: string
    topScore?: number
  }
  status: string
  reviewedBy?: string | null
  reviewedAt?: string | null
  createdAt?: string | null
  runId?: string | null
}

export type GeoPreset = {
  presetId: string
  stateCode: string
  name: string
  counties: string[]
  notes?: string | null
  curatedBy: string
  source: string
  sourceSuggestionId?: string | null
  promotedAt?: string | null
  updatedAt?: string | null
}

export type SegmentFilter = {
  version: number
  state: string
  featureSet?: string
  bandSchemaVersion?: number
  geography: {
    congressionalDistricts: string[]
    counties: string[]
    vtds: string[]
    precincts: Array<{ county: string; precinct: string }>
  }
  registration: {
    status: string[] | null
    party: string[] | null
    gender?: string[] | null
    ageMin?: number | null
    ageMax?: number | null
  }
  elections: {
    all: ElectionRule[]
    any: ElectionRule[]
    none: ElectionRule[]
  }
  features: FeaturesBlock
  output: {
    columnSet: string
    maxRows: number
    orderBy?: string[]
  }
}

export type FeatureFieldMeta = {
  field: string
  label: string
  type: 'float' | 'boolean'
  range?: [number, number]
  preset?: { op: FeatureOp; value: number | boolean }
  note?: string
}

export type BandPreset = {
  id: string
  label: string
  rules: FeatureRule[]
  note?: string
}

export type SegmentMeta = {
  ok?: boolean
  filterVersion: number
  featureSet: string
  bandSchemaVersion: number
  state: string
  congressionalDistricts: string[]
  counties: string[]
  countiesByCd?: Record<string, string[]>
  elections: string[]
  electionGroups?: {
    primaries: string[]
    generals: string[]
  }
  partyCodes: string[]
  statusCodes: Array<{ code: string; label: string }>
  featureFields?: FeatureFieldMeta[]
  bandPresets?: BandPreset[]
  defaultElections: SegmentFilter['elections']
  caps: { studio: number; api: number }
}

export type PreviewResult = {
  ok: boolean
  count: number
  maxRows: number
  warnings: string[]
  adjudicationNotes?: string[]
  byCounty?: Array<{ county: string; count: number }>
}

export type PullResult = {
  ok: boolean
  exportId: string
  status: string
  rowCount?: number
}

export type ExportStatus = {
  ok: boolean
  exportId: string
  status: string
  previewCount?: number
  rowCount?: number
  maxRows?: number
  errorMessage?: string
}

export type SavedSegment = {
  id: string
  name: string
  filter: SegmentFilter
  lastCount?: number
  updatedAt: string
  /** Walk-list pulls tied to this saved segment (S3 CSV + staff_ops export row). */
  exportIds?: string[]
}

export type RecentExport = {
  exportId: string
  label?: string
  status: string
  rowCount?: number
  createdAt: string
}

export type ArmJobSummary = {
  jobId: string
  status: string
  reviewStatus: string
  reviewedBy?: string
  reviewedAt?: string
  reviewNote?: string
  preset?: string
  featureSource?: string
  strikeList?: number[]
  districts?: string[]
  segmentCount?: number
  voterCount?: number
  summary?: Record<string, unknown>
  error?: string
  createdAt?: string
  completedAt?: string
}

export type ArmJobTopSegment = {
  id?: string
  label?: string
  cdId?: string
  voterCount?: number
  hitRating?: string
  priorityScore?: number
  linkedCandidates?: Array<{ name?: string }>
}

export type ArmJobDetail = ArmJobSummary & {
  featureSet?: string
  topSegments?: ArmJobTopSegment[]
}

export const WALK_LIST_LABELS: Record<string, string> = {
  ncid: 'Voter ID',
  last_name: 'Last name',
  first_name: 'First name',
  res_street_address: 'Street',
  res_city_desc: 'City',
  zip_code: 'ZIP',
  county_desc: 'County',
  precinct_abbrv: 'Precinct',
  precinct_desc: 'Precinct name',
  vtd_abbrv: 'VTD',
  cong_dist_abbrv: 'CD',
  party_cd: 'Party',
  voter_status_desc: 'Status',
  full_phone_number: 'Phone',
  registr_dt: 'Reg date',
}