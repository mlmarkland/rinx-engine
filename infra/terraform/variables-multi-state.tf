# Multi-state voter data layout (S3 + ingest). NC is first active state.

variable "rinx_data_bucket_name" {
  type        = string
  description = "Private bucket for raw statewide voter files"
  default     = "rinx-s3-nc-vote-data-bucket-1"
}

variable "rinx_state_s3_prefixes" {
  type = map(object({
    registration_key = string
    history_key      = string
    active           = bool
  }))
  description = "Per-state S3 object keys under rinx_data_bucket_name"
  default = {
    NC = {
      registration_key = "nc/ncvoter_Statewide.txt"
      history_key      = "nc/ncvhis_Statewide.txt"
      active           = true
    }
  }
}

# Future states add entries here, e.g.:
# SC = { registration_key = "sc/scvoter_Statewide.txt", history_key = "sc/scvhis_Statewide.txt", active = false }