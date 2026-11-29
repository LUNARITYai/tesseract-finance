# M2 CI

## Goal

Every push and pull request is checked automatically: lint, formatting, migrations, tests and a Docker build. Learning topic: GitHub Actions and Postgres service containers.

## Scope

- One workflow, `.github/workflows/ci.yml`, on `push` to `main` and on `pull_request`.
- `uv sync --frozen`, `ruff check`, `ruff format --check`.
- Postgres 16 service container, `pytest` against it.
- `docker build --target api` (no push).

## Out of scope

- Tesseract in CI and the `worker` build target. M4 adds both, when there is code that uses them.
- Publishing images, deployments, coverage reports, caching beyond what `astral-sh/setup-uv` provides.

## References

- `spec.md` section 13 (testing strategy) and section 14 (CI).

## Decisions

- **CI grows with the system.** Section 14 lists Tesseract and two build targets. M2 only checks what exists today; M4 adds a ticket for the rest. `spec.md` section 14 is updated to say so.
- **No separate migration step.** `tests/integration/test_migrations.py` already runs upgrade, downgrade, upgrade and `alembic check` against its own `_migrate` database, so `pytest` covers section 13's migration check.
- **Same database URL shape as local.** CI sets `DATABASE_URL=postgresql+asyncpg://tf:tf@localhost:5432/tesseract_finance_test`; the suite creates the test and migrate databases itself.

## Acceptance criteria

- A pull request with a Ruff violation fails the lint job.
- A pull request with a failing test fails the test job.
- A model change without a migration fails `test_migrations_roundtrip_and_match_models` in CI.
- A broken `Dockerfile` fails the build job.
- A clean `main` passes all jobs.
- The workflow uses no repository secrets.

## Tickets

1. **CI workflow: lint and tests.** Add `ci.yml` with uv setup, Ruff, a Postgres 16 service and pytest. Depends on nothing.
2. **CI: Docker build.** Add a job that builds the `api` target. Depends on 1.

## Open questions

None.
