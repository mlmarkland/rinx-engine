-- PR-14: nocoDB metadata user — DDL on public schema for xc_knex_* tables only.
-- Apply with rinxvoteradmin. Password + Secrets Manager handled by provision-nocodb-app.ps1.

BEGIN;

-- Role created by provision script; grants are idempotent.
GRANT CONNECT ON DATABASE postgres TO nocodb_app;
GRANT USAGE, CREATE ON SCHEMA public TO nocodb_app;
GRANT ALL PRIVILEGES ON ALL TABLES IN SCHEMA public TO nocodb_app;
GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO nocodb_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO nocodb_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO nocodb_app;

COMMIT;