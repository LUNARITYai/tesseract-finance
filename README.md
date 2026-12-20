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

### Mobile app

The mobile client in [mobile/](mobile) is built with Lynx (ReactLynx) and runs in Lynx Explorer,
loaded from its dev server. It needs Node 24.15+ or 26+ and, for data, the Rust API. How to run it,
and how coding agents run and see it, is in [mobile/README.md](mobile/README.md).

```bash
cd mobile
npm ci
npm run dev                  # dev server on :3000
npm run lint && npm run typecheck && npm test && npm run build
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

### Rust API (R1)

The Rust rewrite lives in [api/](api) ([ADR 0002](docs/adr/0002-rewrite-api-in-rust.md)). The Python API stays the app in use. The Rust one has its own Postgres and database (`tesseract_finance_rs`), so the two never share data.

```bash
docker compose --profile rust up --build   # adds db-rs and api-rs on localhost:8001, docs at /docs
cd web && npm run start:rs                 # the test UI against port 8001
```

The test UI works unchanged against it for Expenses, Categories and Tags. Receipt screens answer `404`, since Receipts come in R2. The default `docker compose up` is unchanged. For development on the host you need Rust (the toolchain is pinned in `api/rust-toolchain.toml`, rustup installs it) and `sqlx-cli`:

```bash
cargo install sqlx-cli --locked --no-default-features --features postgres,rustls
cd api
cp -n .env.example .env                            # postgres:// URL to the db-rs port, 5435
docker compose --profile rust up -d db-rs
sqlx migrate run                                   # query! checks SQL against this database
cargo run                                          # migrates on start, listens on :8001
cargo run --bin openapi > openapi.json            # prints the OpenAPI document; no database, no server
cargo test                                         # #[sqlx::test] makes a database per test
cargo fmt --check && cargo clippy --all-targets -- -D warnings
cargo sqlx prepare --check -- --all-targets        # the committed query metadata is current
```

Tests need `DATABASE_URL` to reach a running Postgres (`api/.env` does that, see above); each test creates and drops its own database there. If port 5435 is taken, change the host port of `db-rs` in `compose.yaml` and in `api/.env`.

`DATABASE_URL` for the Rust API is a `postgres://` URL. `api/.env` wins over the root `.env`
(whose `postgresql+psycopg://` URL is for Python). SQL is checked at compile time and the query
metadata is committed in `api/.sqlx`. After adding or changing a `query!`, run `cargo sqlx prepare -- --all-targets` and commit it, or CI fails. The build and CI need no database for that: `SQLX_OFFLINE=true`.

The `api` CI job also proves the Rust baseline equals the Alembic schema; run it locally with `uv run python scripts/check_schema.py` ([scripts/README.md](scripts/README.md)).

### Migrations

There are two Alembic heads: ours, and the branch that builds procrastinate's job queue tables.

```bash
uv run alembic upgrade heads        # not `head`
# New revision: name our head. 8c32209ca5db is our first revision.
uv run alembic revision --autogenerate -m "..." --head 8c32209ca5db@head
# Downgrade our tables only; procrastinate's revisions are irreversible.
uv run alembic downgrade 8c32209ca5db@base
```
