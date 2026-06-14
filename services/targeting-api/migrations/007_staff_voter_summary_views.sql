-- Staff-facing summaries for nocoDB (not full 9M/35M voter tables).

CREATE OR REPLACE VIEW staff_ops.v_ingest_latest AS
SELECT DISTINCT ON (file_type)
  run_id,
  state_code,
  file_type,
  status,
  row_count,
  source_bucket,
  source_key,
  started_at,
  completed_at,
  error_message
FROM public.rinx_ingest_runs
ORDER BY file_type, completed_at DESC NULLS LAST;

CREATE OR REPLACE VIEW staff_ops.v_nc_registration_by_cd AS
SELECT
  cong_dist_abbrv AS district,
  COUNT(*)::bigint AS registered_voters
FROM public.voter_registration
WHERE cong_dist_abbrv IS NOT NULL AND btrim(cong_dist_abbrv) <> ''
GROUP BY cong_dist_abbrv;

CREATE OR REPLACE VIEW staff_ops.v_nc_history_stats AS
SELECT
  election_desc,
  election_lbl,
  COUNT(*)::bigint AS ballot_rows,
  COUNT(DISTINCT ncid)::bigint AS distinct_voters
FROM public.voter_history
GROUP BY election_desc, election_lbl;