# tesseract-finance
Expense tracking API with receipt OCR (FastAPI, PostgreSQL, Tesseract). Backend learning project.

## Development

Settings come from environment variables or `.env`; see [.env.example](.env.example). The system
is described in [docs/spec.md](docs/spec.md).

If you have a `.env` from before M4, change two settings: `DATABASE_URL` from
`postgresql+asyncpg://` to `postgresql+psycopg://`, and `STORAGE_DIR` from `/data/receipts` to
`./data/receipts`. With the old `STORAGE_DIR`, uploads to an API on the host fail.

### Run

Everything in Docker (API on `localhost:8000`, docs at `/docs`):

```bash
docker compose up --build
```

This starts `db`, `api` and `worker`. The worker reads uploaded Receipts with Tesseract (English
and Polish) and shares the `receipts` volume with the API. It does not reload on code changes, so
run `docker compose restart worker` after one.

On the host (macOS), with only Postgres in Docker:

```bash
brew install tesseract tesseract-lang   # tesseract-lang has the Polish data
cp -n .env.example .env                 # keeps an existing one
uv sync
docker compose up -d db
uv run alembic upgrade heads
uv run fastapi dev src/tesseract_finance/main.py
# in a second terminal
uv run procrastinate --app=tesseract_finance.worker.app worker --concurrency=1 --delete-jobs=successful
```

Run the API and the worker on the same side, both on the host or both in Compose, because they
must see the same stored files. Start both from the repo root: the default `STORAGE_DIR`
(`./data/receipts`) is relative. Without a worker, uploaded Receipts stay `pending`.
`--delete-jobs=successful` keeps the every-minute periodic task from filling the job table; the
Compose worker runs with it too.

### Test UI

A small Angular app in [web/](web) for trying the API by hand: Receipts can be uploaded and
Confirmed, and Expenses can be edited, deleted and also added by hand, without a Receipt. It needs
Node 24.15+ or 26+ and an API on `localhost:8000`, started either way above:

```bash
cd web
npm ci
npm start   # http://localhost:4200
```

The dev server forwards `/api/*` to `localhost:8000` ([web/proxy.conf.json](web/proxy.conf.json)).

The API's TypeScript types are generated. After changing a route or a schema, run this in `web/`
and commit both files it writes (`openapi.json` and `src/app/api/schema.d.ts`), or CI fails:

```bash
npm run api:types   # needs uv; no server or database
```

To check the test UI the way CI does, also in `web/`:

```bash
npm run lint
npm test -- --watch=false
npm run build
```

### Test and lint

Tests need the Compose Postgres on `localhost:5434`:

```bash
uv sync
uv run pytest                       # uses DATABASE_URL, default .../tesseract_finance_test
uv run ruff check . && uv run ruff format --check .
```

Tests marked `ocr` run real Tesseract. They are skipped without the `tesseract` binary (the Polish
ones also without Polish data). With `REQUIRE_TESSERACT=1`, as in CI, they fail instead:

```bash
REQUIRE_TESSERACT=1 uv run pytest -m ocr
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
