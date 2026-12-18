# scripts

## check_schema.py: Alembic vs the Rust baseline

Proves that `api/migrations` (sqlx) recreates the schema `alembic upgrade heads` builds, so the
Rust API can take over an existing database in R2. It creates two scratch databases
(`schema_check_alembic`, `schema_check_sqlx`) on the same server, dumps both with
`pg_dump --schema-only`, drops `procrastinate_*`, `alembic_version` and `_sqlx_migrations`,
and compares the dumps and the Global category seed rows. Any difference prints a unified diff
and exits 1. CI runs it in the `api` job.

Locally, against the compose database (port 5434), with `uv` and `sqlx-cli` installed:

```bash
docker compose up -d db
uv run python scripts/check_schema.py              # the real baseline
uv run python scripts/check_schema.py --self-test  # breaks a copy of it 7 ways; each must be caught
```

`pg_dump` and `psql` are not needed on the host. Without them the script runs them with
`docker exec` in the compose `db` container (or any container that publishes `PGPORT`; set
`PG_CONTAINER` to name one). Alembic and sqlx always run on the host and connect over the port.

| Variable | Default |
| --- | --- |
| `PGHOST`, `PGPORT` | `localhost`, `5434` |
| `PGUSER`, `PGPASSWORD` | `tf`, `tf` |
| `PG_CONTAINER` | the compose `db` container |

CI uses `PGPORT=5432` against its service container. The scratch databases are recreated on every
run, so it never touches `tesseract_finance`. Fix a diff in the baseline migration, not in Alembic.
