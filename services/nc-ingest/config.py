"""Defaults for PR-15 NC voter ingest (S3 → Aurora)."""

from __future__ import annotations

DEFAULT_REGION = "us-east-1"
DEFAULT_STATE = "NC"
DEFAULT_BUCKET = "rinx-s3-nc-vote-data-bucket-1"

DEFAULT_CLUSTER_ARN = "arn:aws:rds:us-east-1:100002491542:cluster:rinx-voter-data-1"
DEFAULT_SECRET_ARN = (
    "arn:aws:secretsmanager:us-east-1:100002491542:secret:"
    "rds-db-credentials/cluster-64T2ZW3FI4QNS6TYPEBPIV42EY/rinxvoteradmin/1780809719016-gkuyl0"
)
DEFAULT_DATABASE = "postgres"

FILE_TYPES = {
    "registration": {
        "table": "voter_registration",
        "s3_key": "nc/ncvoter_Statewide.txt",
        "min_rows": 8_000_000,
    },
    "history": {
        "table": "voter_history",
        "s3_key": "nc/ncvhis_Statewide.txt",
        "min_rows": 30_000_000,
    },
}

# NCSBE statewide files: tab-delimited, double-quoted fields, header row.
COPY_OPTIONS = "(FORMAT csv, DELIMITER E'\\t', QUOTE '\"', HEADER true, NULL '')"