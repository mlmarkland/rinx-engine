-- PR-14.1 hardening: staff_ops objects owned by nocodb_readonly so nocoDB meta ops
-- (hide column, view filters) do not hit "must be owner" on external PG source.
-- Re-run after admin migrations that CREATE/ALTER staff_ops objects.

DO $$
DECLARE
  obj record;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'nocodb_readonly') THEN
    RAISE NOTICE 'nocodb_readonly role missing — skip ownership transfer';
    RETURN;
  END IF;

  ALTER SCHEMA staff_ops OWNER TO nocodb_readonly;

  FOR obj IN
    SELECT c.relname
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'staff_ops'
      AND c.relkind IN ('r', 'v', 'm', 'S')
      AND c.relname NOT LIKE 'pg_%'
  LOOP
    EXECUTE format('ALTER TABLE staff_ops.%I OWNER TO nocodb_readonly', obj.relname);
  END LOOP;
END
$$;