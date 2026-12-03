# tesseract-finance
Expense tracking API with receipt OCR (FastAPI, PostgreSQL, Tesseract). Backend learning project.

## Development

See [docs/spec.md](docs/spec.md) section 12. Tests need the Compose Postgres on `localhost:5434`:

```bash
uv sync
uv run pytest                       # uses DATABASE_URL, default .../tesseract_finance_test
uv run ruff check . && uv run ruff format --check .
```

The suite creates its databases if missing. The test database is the name in `DATABASE_URL`.
The migration roundtrip uses that name with `_test` replaced by `_migrate`, so a downgrade to
base never runs against the test schema.

### Migrations

There are two Alembic heads: ours, and the branch that builds procrastinate's job queue tables.

```bash
uv run alembic upgrade heads        # not `head`
# New revision: name our head. 8c32209ca5db is our first revision.
uv run alembic revision --autogenerate -m "..." --head 8c32209ca5db@head
# Downgrade our tables only; procrastinate's revisions are irreversible.
uv run alembic downgrade 8c32209ca5db@base
```
