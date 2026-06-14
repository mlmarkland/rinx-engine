variable "region" {
  type    = string
  default = "us-east-1"
}

variable "state_bucket_name" {
  type    = string
  default = "rinx-terraform-state-100002491542"
}

variable "lock_table_name" {
  type    = string
  default = "rinx-terraform-lock"
}

variable "tags" {
  type = map(string)
  default = {
    Project     = "rinx-win"
    ManagedBy   = "terraform"
    Application = "rinx-pac"
  }
}