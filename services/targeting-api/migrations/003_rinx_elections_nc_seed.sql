-- PR-12: Seed NC modeled elections for loyalty / propensity scoring.
-- Elections absent from voter_history mirror are not inserted.

BEGIN;

INSERT INTO rinx_elections (
  election_id, state_code, election_date, election_lbl, election_desc,
  scope, include_in_model, cycle_year
) VALUES
  ('NC-2016-06-07-CONG-PRI', 'NC', '2016-06-07', '06/07/2016', '06/07/2016 CONGRESSIONAL PRIMARY',
   'federal', TRUE, 2016),
  ('NC-2018-05-08-PRI', 'NC', '2018-05-08', '05/08/2018', '05/08/2018 PRIMARY',
   'state', TRUE, 2018),
  ('NC-2020-03-03-PRI', 'NC', '2020-03-03', '03/03/2020', '03/03/2020 PRIMARY',
   'federal', TRUE, 2020),
  ('NC-2022-05-17-PRI', 'NC', '2022-05-17', '05/17/2022', '05/17/2022 PRIMARY',
   'state', TRUE, 2022),
  ('NC-2024-03-05-PRI', 'NC', '2024-03-05', '03/05/2024', '03/05/2024 PRIMARY',
   'federal', TRUE, 2024),
  ('NC-2026-03-03-PRI', 'NC', '2026-03-03', '03/03/2026', '03/03/2026 PRIMARY',
   'federal', TRUE, 2026),
  ('NC-2016-11-08-GEN', 'NC', '2016-11-08', '11/08/2016', '11/08/2016 GENERAL',
   'federal', TRUE, 2016),
  ('NC-2018-11-06-GEN', 'NC', '2018-11-06', '11/06/2018', '11/06/2018 GENERAL',
   'federal', TRUE, 2018),
  ('NC-2020-11-03-GEN', 'NC', '2020-11-03', '11/03/2020', '11/03/2020 GENERAL',
   'federal', TRUE, 2020),
  ('NC-2022-11-08-GEN', 'NC', '2022-11-08', '11/08/2022', '11/08/2022 GENERAL',
   'federal', TRUE, 2022),
  ('NC-2024-11-05-GEN', 'NC', '2024-11-05', '11/05/2024', '11/05/2024 GENERAL',
   'federal', TRUE, 2024)
ON CONFLICT (election_id) DO UPDATE SET
  include_in_model = EXCLUDED.include_in_model,
  election_desc = EXCLUDED.election_desc;

COMMIT;