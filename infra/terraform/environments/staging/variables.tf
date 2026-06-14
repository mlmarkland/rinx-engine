variable "region" {
  type    = string
  default = "us-east-1"
}

variable "project" {
  type    = string
  default = "rinx"
}

variable "environment" {
  type    = string
  default = "staging"
}

variable "api_hostname" {
  type    = string
  default = "api.rinx.win"
}

variable "vpc_id" {
  type    = string
  default = "vpc-01b805264c9b61dc5"
}

variable "public_subnet_ids" {
  type = list(string)
  default = [
    "subnet-0e408741364cfc0b8", # rinx-voter-subnet-public1-us-east-1a
    "subnet-03e514e42122eb5b9", # rinx-voter-subnet-public2-us-east-1b
  ]
}

variable "db_cluster_arn" {
  type    = string
  default = "arn:aws:rds:us-east-1:100002491542:cluster:rinx-voter-data-1"
}

variable "db_secret_arn" {
  type    = string
  default = "arn:aws:secretsmanager:us-east-1:100002491542:secret:rds-db-credentials/cluster-64T2ZW3FI4QNS6TYPEBPIV42EY/rinxvoteradmin/1780809719016-gkuyl0"
}

variable "staff_api_key_secret_id" {
  type        = string
  default     = "rinx/staff-api-key"
  description = "Secrets Manager secret (JSON apiKey) for RINX_STAFF_API_KEY on targeting-api"
}

variable "anedot_webhook_secret_id" {
  type        = string
  default     = "rinx-anedot-webhook"
  description = "Secrets Manager secret for Anedot webhook signing key (JSON key rinx-anedot-webhook)"
}

variable "db_name" {
  type    = string
  default = "postgres"
}

variable "source_state" {
  type    = string
  default = "NC"
}

variable "ecr_repository_name" {
  type    = string
  default = "rinx-targeting-api"
}

variable "image_tag" {
  type    = string
  default = "latest"
}

variable "task_cpu" {
  type    = number
  default = 512
}

variable "task_memory" {
  type    = number
  default = 1024
}

variable "desired_count" {
  type    = number
  default = 1
}

variable "tags" {
  type = map(string)
  default = {
    Project     = "rinx-win"
    ManagedBy   = "terraform"
    Application = "rinx-targeting-api"
    Environment = "staging"
  }
}

# --- PR-14 nocoDB staff plane ---

variable "enable_nocodb" {
  type        = bool
  description = "Deploy staff.rinx.win nocoDB ECS service"
  default     = false
}

variable "staff_hostname" {
  type    = string
  default = "staff.rinx.win"
}

variable "staff_allowed_cidrs" {
  type        = list(string)
  description = "CIDRs allowed to reach staff ALB (your office/VPN/home IP)"
  default     = []
}

variable "aurora_security_group_id" {
  type    = string
  default = "sg-0c60ebe5b512b68de"
}

variable "nocodb_secret_name" {
  type        = string
  description = "Aurora creds for nocoDB NC_DB metadata (DDL on public); staff bases use rinx/nocodb-readonly separately"
  default     = "rinx/nocodb-app"
}

variable "nocodb_image_tag" {
  type    = string
  default = "0.263.8"
}

variable "nocodb_jwt_secret" {
  type        = string
  description = "NC_AUTH_JWT_SECRET for nocoDB sessions"
  sensitive   = true
  default     = ""
}

variable "nocodb_task_cpu" {
  type    = number
  default = 512
}

variable "nocodb_task_memory" {
  type    = number
  default = 1024
}

variable "nocodb_desired_count" {
  type    = number
  default = 1
}