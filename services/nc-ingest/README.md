# PR-15 — NC voter ingest (S3 → Aurora)

## Multi-state note

NC was **inspected and classified** as **requires merge** (`split_reg_history`, handler `nc_split_tab`). Other states stay **unclassified** until we obtain and open their SoS files — then assign pre-merged, requires merge, or special case. See `infra/FUTURE-ARCHITECTURE.md` §4.3.

## Does it pull from NC SoS automatically?

**No (v1).** NCSBE does not push files to your bucket. The flow is:

1. **You** (or PAC staff) download updated statewide files from NCSBE and upload to S3:
   - `s3://rinx-s3-nc-vote-data-bucket-1/nc/ncvoter_Statewide.txt`
   - `s3://rinx-s3-nc-vote-data-bucket-1/nc/ncvhis_Statewide.txt`
2. **Run this ingest** (manually, via scheduled Task/EventBridge later, or when S3 etag changes).

Automatic SoS polling can be added later (Lambda + scheduled check of NCSBE portal).

## How it loads

Uses Aurora `aws_s3.table_import_from_s3` (cluster IAM role `rinx-voter-data-s3-read-role`).

- Staging table swap (`voter_*_staging` → rename) so `api.rinx.win` stays up during load.
- Logs each run in `rinx_ingest_runs` (etag, bytes, row counts, status).

## Commands

```powershell
# Dry-run (no DB changes)
pwsh C:\dev\rinx\scripts\run-nc-ingest.ps1 -DryRun

# Record S3 etag for already-loaded DB (no reload)
pwsh C:\dev\rinx\scripts\run-nc-ingest.ps1 -BackfillMetadata

# Default: skip if S3 etag unchanged or DB already loaded without etag
pwsh C:\dev\rinx\scripts\run-nc-ingest.ps1

# After uploading new NCSBE files to S3
pwsh C:\dev\rinx\scripts\run-nc-ingest.ps1 -Force

# Registration only
pwsh C:\dev\rinx\scripts\run-nc-ingest.ps1 -FileType registration -Force
```

## Requirements

- AWS CLI credentials for account `100002491542`
- `pip install -r requirements.txt` (boto3 only)
- RDS Data API access to cluster `rinx-voter-data-1`