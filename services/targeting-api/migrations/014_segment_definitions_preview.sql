-- PR-20d: last preview count on saved segment definitions.
ALTER TABLE staff_ops.rinx_segment_definitions
  ADD COLUMN IF NOT EXISTS last_preview_count BIGINT;