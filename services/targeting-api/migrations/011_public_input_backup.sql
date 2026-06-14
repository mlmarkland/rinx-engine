-- PR-16 polish: public input backup row + restore audit action.

BEGIN;

ALTER TABLE staff_ops.rinx_commit_audit
  DROP CONSTRAINT IF EXISTS rinx_commit_audit_action_check;

ALTER TABLE staff_ops.rinx_commit_audit
  ADD CONSTRAINT rinx_commit_audit_action_check
  CHECK (action IN ('commit', 'clear', 'reject', 'restore'));

INSERT INTO staff_ops.rinx_map_overlay_state (overlay_key)
VALUES ('public_backup')
ON CONFLICT (overlay_key) DO NOTHING;

COMMENT ON TABLE staff_ops.rinx_map_overlay_state IS
  'Singleton public overlay (overlay_key=public) + latest backup snapshot (overlay_key=public_backup).';

COMMIT;