-- PR-10 extension: per-state voter file layout profiles (multi-state ingest routing).
-- States deliver registration + history in incompatible shapes; ingest must branch by profile.

BEGIN;

ALTER TABLE rinx_states
  ADD COLUMN IF NOT EXISTS layout_class TEXT
    CHECK (layout_class IN ('split_reg_history', 'merged_reg_history', 'special_case')),
  ADD COLUMN IF NOT EXISTS ingest_handler TEXT,
  ADD COLUMN IF NOT EXISTS layout_notes TEXT;

COMMENT ON COLUMN rinx_states.layout_class IS
  'NULL until state files inspected. Then: merged_reg_history (pre-merged single file), '
  'split_reg_history (separate files — requires merge/join), or special_case (dedicated ETL)';

COMMENT ON COLUMN rinx_states.ingest_handler IS
  'Code module name for PR-15+ ingest router, e.g. nc_split_tab, merged_csv, tx_special';

UPDATE rinx_states
SET
  layout_class = 'split_reg_history',
  ingest_handler = 'nc_split_tab',
  layout_notes = (
    'NCSBE layout_ncvoter + layout_ncvhis. Tab-delimited, double-quoted fields. '
    'Two statewide files: ncvoter_Statewide.txt (registration), ncvhis_Statewide.txt (history). '
    'Not merged — history is one row per voter per election.'
  ),
  updated_at = now()
WHERE state_code = 'NC';

-- Future states: INSERT row when on roadmap; leave layout_class / ingest_handler NULL
-- until SoS files are acquired and inspected (see FUTURE-ARCHITECTURE.md §4.3.1).

COMMIT;