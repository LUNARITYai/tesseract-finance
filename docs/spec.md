# TesseractFinance: Spec v1

Status: accepted (v1 target). Milestone order and progress: [roadmap.md](roadmap.md). Terms: [GLOSSARY.md](../GLOSSARY.md).
Owner: Krzysztof Oszczapiński (LUNARITY)

## 1. Purpose

TesseractFinance is a personal expense-tracking REST API. Users record expenses by hand or upload a photo of a receipt. A background worker runs Tesseract OCR on the photo and produces an Extraction (amount, date, currency), which the user checks, corrects and Confirms into an expense.

It is also a backend learning project. Each milestone exercises one backend topic: async FastAPI, SQLAlchemy 2.0, Alembic migrations, background jobs, auth, CI, and later cloud storage and MCP.

## 2. Goals

- CRUD for expenses, scoped per user.
- Per-user categories (plus global defaults) and tags, with filtering and pagination.
- Receipt upload, background OCR, and a Confirm step that turns a receipt into an expense.
- JWT auth.
- Reproducible local dev with Docker Compose and CI on GitHub Actions.
- Test-first development with pytest against a real Postgres.

## 3. Non-goals (v1)

- No product frontend. The only UI is the test UI in `web/`, a small Angular app for trying Receipts and Expenses by hand against this API (Expenses can also be added by hand, without a Receipt). A Receipt's page shows its stored photo in every status, scaled to fit and linked to full size, or says that the photo is not available. It is run locally through its dev server and is not deployed. The OpenAPI docs (`/docs`), curl and HTTPie cover the rest.
- No multi-currency conversion. `currency` is stored as given and totals are never summed across currencies.
- No budgets, reports, recurring expenses, or bank imports.
- No line-item or vendor extraction in v1 (see section 8.5).
- No cloud storage in v1. Receipts go to a local volume.
- No OAuth, password reset, email verification, or refresh tokens.
- No horizontal scaling concerns beyond "one API + one worker".

## 4. Architecture

```
            +-----------+        +----------------+
client ---> |   api     | -----> |   postgres     |
 (HTTP)     |  FastAPI  |        | app tables +   |
            +-----------+        | job queue      |
                 |               +----------------+
                 | writes file          ^
                 v                      |
          [receipts volume] <----- +-----------+
                                   |  worker   |
                                   | Tesseract |
                                   +-----------+
```

Docker Compose services:

| Service    | Image / build              | Role                                           |
|------------|----------------------------|------------------------------------------------|
| `db`       | `postgres:16`              | Application data and the job queue            |
| `api`      | `Dockerfile` (target `api`)    | FastAPI app served by uvicorn               |
| `worker`   | `Dockerfile` (target `worker`) | Procrastinate worker running OCR jobs; has `tesseract-ocr` + `tesseract-ocr-pol` installed |

`api` and `worker` share one Python package and one image base. Only the worker image needs Tesseract. Both mount the `receipts` volume.

The Rust rewrite ([ADR 0002](adr/0002-rewrite-api-in-rust.md)) adds, in the `rust` Compose profile, `api-rs` (port 8001, `api/Dockerfile`) and its own `db-rs` Postgres (`tesseract_finance_rs`). It never shares a database with the Python API. In R1 it serves health, Expenses, Categories and Tags with the HTTP contract of section 7 and the same schema (one baseline sqlx migration); Receipts, the job queue and OCR stay in Python until R2. The test UI runs against it with `npm run start:rs`. The full rewrite of this section happens in R2.

## 5. Tech stack

- Python 3.12 (3.11+ supported), dependency management with `uv` (`pyproject.toml` + `uv.lock`).
- FastAPI (async), Pydantic v2, `pydantic-settings` for config.
- PostgreSQL 16, SQLAlchemy 2.0 (async, psycopg 3 driver: [ADR-0001](adr/0001-psycopg-driver-for-transactional-enqueue.md)), Alembic.
- Job queue: `procrastinate` (Postgres-backed), see section 8.3.
- OCR: Tesseract via `pytesseract`, image preprocessing with Pillow.
- Auth: JWT (`pyjwt`), password hashing with `argon2-cffi` (or `pwdlib`).
- Tooling: Ruff (lint + format), pytest, `pytest-asyncio`, `httpx` `AsyncClient`.
- CI: GitHub Actions.
- The Rust API in `api/` (R1: health, Expenses, Categories, Tags): axum, sqlx (compile-time checked SQL, offline metadata in `api/.sqlx`), utoipa, `rust_decimal`, `tracing`. Toolchain pinned in `api/rust-toolchain.toml`. The Python stack above stays the app in use. This section is rewritten in R2.

## 6. Data model

Conventions:

- Primary keys are UUIDs (`uuid4`, generated in the app) unless noted.
- `created_at` / `updated_at` are `timestamptz`, set by the database (`now()`), `updated_at` refreshed on update.
- Money is `NUMERIC(12,2)` in the database, `Decimal` in Python, and a string in JSON (`"25.00"`), so no float rounding.
- `currency` is an ISO 4217 code, `CHAR(3)`, uppercase, default `PLN`.
- Every user-owned row has `user_id`, and every query filters by it. The one exception is the worker: a job names only a Receipt and acts for no user, so reading it goes by `id` alone.

### 6.1 users

| Column          | Type          | Notes                     |
|-----------------|---------------|---------------------------|
| id              | uuid PK       |                           |
| email           | varchar(320)  | unique, stored lowercase  |
| password_hash   | varchar       | nullable until M5         |
| created_at      | timestamptz   |                           |
| updated_at      | timestamptz   |                           |

### 6.2 categories

| Column     | Type         | Notes                                   |
|------------|--------------|-----------------------------------------|
| id         | uuid PK      |                                         |
| user_id    | uuid FK null | `NULL` = global category (seeded)       |
| name       | varchar(100) |                                         |
| created_at | timestamptz  |                                         |
| updated_at | timestamptz  |                                         |

- Names are unique ignoring case: unique `(user_id, lower(name))` for user categories, and a partial unique index on `lower(name) WHERE user_id IS NULL` for globals. A user category may not take a global category's name either (checked in the service, `409`).
- `is_global` from the draft is dropped. It is derived from `user_id IS NULL`, so storing it would allow contradictions.
- Global categories are seeded by a migration (e.g. Groceries, Transport, Housing, Health, Entertainment, Music gear, Other) and are read-only through the API.

### 6.3 tags

| Column     | Type        | Notes                       |
|------------|-------------|-----------------------------|
| id         | uuid PK     |                             |
| user_id    | uuid FK     | not null                    |
| name       | varchar(50) | unique per `(user_id, lower(name))` |
| created_at | timestamptz |                             |

### 6.4 expenses

| Column      | Type          | Notes                                        |
|-------------|---------------|----------------------------------------------|
| id          | uuid PK       |                                              |
| user_id     | uuid FK       | not null                                     |
| category_id | uuid FK null  | must be global or owned by the same user    |
| amount      | numeric(12,2) | not null, `> 0`                              |
| currency    | char(3)       | not null, default `PLN`                      |
| date        | date          | not null; calendar date of the purchase, no timezone |
| description | varchar(500)  | nullable                                     |
| source_url  | text          | nullable (e.g. link to an online order)      |
| is_planned  | boolean       | not null, default `false`                    |
| created_at  | timestamptz   |                                              |
| updated_at  | timestamptz   |                                              |

- Index on `(user_id, date DESC)`.
- `receipt_image_url` and `ocr_metadata` from the draft move to `receipts`. An expense links back via `receipts.expense_id`.

### 6.5 expense_tags

| Column     | Type    | Notes                                  |
|------------|---------|----------------------------------------|
| expense_id | uuid FK | `ON DELETE CASCADE`                    |
| tag_id     | uuid FK | `ON DELETE CASCADE`                    |

Primary key `(expense_id, tag_id)`. A tag attached to an expense must belong to the same user.

### 6.6 receipts

| Column        | Type         | Notes                                                   |
|---------------|--------------|---------------------------------------------------------|
| id            | uuid PK      |                                                         |
| user_id       | uuid FK      | not null                                                |
| file_path     | text         | storage key `{user_id}/{receipt_id}.{ext}`, `ext` is `png`, `jpg` or `webp` |
| content_type  | varchar(50)  | `image/png`, `image/jpeg` or `image/webp`, from the detected format |
| status        | varchar(20)  | `pending`, `processing`, `done` or `failed` (`CHECK` constraint) |
| raw_text      | text         | nullable, Tesseract output                              |
| ocr_metadata  | jsonb        | nullable, see section 8.4                               |
| error         | text         | nullable, last failure reason                           |
| expense_id    | uuid FK null | **unique**, set on Confirm, `ON DELETE SET NULL`        |
| created_at    | timestamptz  |                                                         |
| updated_at    | timestamptz  |                                                         |

- Index on `(user_id, created_at DESC)`.
- `status` tracks only the reading: `pending → processing → done | failed`, and back to `pending` while a retry is scheduled.
- There is no `confirmed` status. A receipt is confirmed while `expense_id` is set. It backs at most one expense, and if that expense is deleted the link clears and the receipt can be Confirmed again.

## 7. REST API

Base path: `/api/v1`. JSON in and out. OpenAPI at `/docs`.

### 7.1 Common rules

- **Auth:** every endpoint except `/auth/*` and `/health` requires a user. Before M5 the user comes from a `get_current_user` dependency that returns a fixed dev user. M5 swaps its implementation for JWT `Authorization: Bearer <token>` without changing the routes.
- **Ownership:** a resource that belongs to another user returns `404` (not `403`), so the API does not reveal that it exists. Global categories are readable by everyone but return `403` on write.
- **Status codes:** `200` OK, `201` Created, `202` Accepted, `204` No Content, `400` bad request (e.g. invalid file), `401` missing or invalid token, `403` forbidden, `404` not found, `409` conflict (duplicate name, receipt not read yet or already confirmed), `413` file too large, `415` unsupported media type, `422` validation error.
- **Errors** use one shape:
  ```json
  { "detail": "Expense not found", "code": "not_found" }
  ```
  `code` is derived from the status, except where it says more (`image_too_large`). A `422` from request validation keeps FastAPI's default `detail` list. A `422` found later (unknown `category_id` or `tag_ids`, amount or date unknown on Confirm) uses the shape above.
- **Deliberate differences of the Rust API (R1) from FastAPI**, all in `422` validation errors and edge cases:
  - `null` for a required PATCH field (`amount`, `currency`, `date`, `is_planned`) gives `loc` `["body", "<field>"]`.
  - Only the first deserialization error is reported, not one entry per wrong field.
  - Invalid JSON gives `loc` `["body"]`.
  - `msg` and `type` wording is the Rust API's own; `loc` and the status are what clients rely on.
  - The `is_planned` query parameter accepts only `true` and `false`.
  - An `amount` in exponent notation (`1e2`) is rejected.
- **Pagination:** `limit` (default 20, max 100) and `offset` (default 0). List responses:
  ```json
  { "items": [ ... ], "total": 57, "limit": 20, "offset": 0 }
  ```
- **Updates** use `PATCH` with partial bodies. Only fields present in the body change.

### 7.2 Health

- `GET /health` → `200 {"status": "ok", "db": "ok"}`.

### 7.3 Expenses

Expense object:

```json
{
  "id": "6f1c...",
  "amount": "25.00",
  "currency": "PLN",
  "date": "2026-11-23",
  "category_id": "a2b3...",
  "description": "Plectrums",
  "source_url": null,
  "is_planned": false,
  "tags": [{ "id": "9e8d...", "name": "music" }],
  "receipt_id": null,
  "created_at": "2026-11-23T18:30:00Z",
  "updated_at": "2026-11-23T18:30:00Z"
}
```

- `POST /api/v1/expenses` → `201` expense.
  Body: `amount` (string or number, `> 0`, max 2 decimals), `currency` (optional, default `PLN`), `date` (required), `category_id`, `description`, `source_url`, `is_planned`, `tag_ids` (all optional).
  Unknown or foreign `category_id` / `tag_ids` → `422`.
- `GET /api/v1/expenses` → `200` paginated list, newest `date` first.
  Filters: `category_id`, `tag_id`, `is_planned`, `start_date`, `end_date` (inclusive), `currency`.
- `GET /api/v1/expenses/{id}` → `200` or `404`.
- `PATCH /api/v1/expenses/{id}` → `200` or `404`. `tag_ids`, when present, replaces the whole tag set.
- `DELETE /api/v1/expenses/{id}` → `204` or `404`. A receipt that backed the expense becomes confirmable again.

`receipt_id` is the receipt backing the expense, or `null`. It is read-only and present on create, get, list and patch responses.

### 7.4 Categories

- `GET /api/v1/categories` → global plus the user's own, each with `"is_global": true|false` (computed).
- `POST /api/v1/categories` → `201`, `409` if the name equals, ignoring case, a global category or another of the user's categories.
- `PATCH /api/v1/categories/{id}` → `200`, `403` for global, `404` for missing or foreign.
- `DELETE /api/v1/categories/{id}` → `204`. Expenses keep existing with `category_id = NULL`.

### 7.5 Tags

- `GET /api/v1/tags`, `POST /api/v1/tags` (`409` on a duplicate name, ignoring case), `PATCH /api/v1/tags/{id}`, `DELETE /api/v1/tags/{id}` (removes it from expenses).

### 7.6 Receipts

A receipt of another user is `404` on every endpoint.

- `POST /api/v1/receipts` (multipart, field `file`) → `202`
  ```json
  { "id": "c0ff...", "status": "pending" }
  ```
  - A file larger than `MAX_UPLOAD_MB` (default 10) → `413`. The request body is cut off while it arrives, once it passes the limit plus 64 KiB for the multipart envelope.
  - Only PNG, JPEG and WebP pass, as detected by Pillow; the client's file name and content type are ignored. Anything else, including HEIC, → `415`. Multi-frame JPEG (MPO, written by some phones) counts as JPEG, and an animated WebP is accepted: only its first frame is read. A WebP is also decoded here, because a broken one can have a sound header. The bytes are stored as uploaded.
  - More pixels than Pillow's decompression-bomb limit (about 89 MP) → `400`, code `image_too_large`.
  - The file is saved first. Then one transaction inserts the receipt and enqueues the reading job. If that fails, the file is deleted (best effort).
  - (The draft's `POST /expenses/upload-receipt` is renamed, because the upload creates a receipt, not an expense.)
- `GET /api/v1/receipts/{id}` → `200` receipt object or `404`, used for polling:
  ```json
  {
    "id": "c0ff...",
    "status": "done",
    "content_type": "image/jpeg",
    "raw_text": "THOMANN ... SUMA PLN 25,00 ...",
    "ocr_metadata": { ... },
    "error": null,
    "confirmed": false,
    "expense_id": null,
    "created_at": "...",
    "updated_at": "..."
  }
  ```
  `ocr_metadata` is `null` until the receipt is `done`. `confirmed` is computed from `expense_id`.
- `GET /api/v1/receipts` → paginated list of receipt objects, newest `created_at` first. Filters: `status`, `confirmed` (`true|false`).
- `GET /api/v1/receipts/{id}/image` → `200` with the stored photo, in any status, or `404`.
  - The body is the uploaded bytes and `Content-Type` is the receipt's `content_type`. The receipt object carries no URL: the client builds it from the id.
  - EXIF orientation is left to the browser, since the stored bytes are served unchanged. Known limitation: Chrome applies the tag of a JPEG, but not of a WebP, so a WebP stored sideways is shown sideways on the Receipt page. It is still read upright (section 8.3).
  - `Content-Disposition: inline` and `X-Content-Type-Options: nosniff`, so a browser never treats the upload as anything but that image. `Cache-Control: private`.
  - A missing stored file is a `404` too, and is logged.
- `POST /api/v1/receipts/{id}/confirm` → `201` expense.
  - The body is the expense create payload with every field optional; it may be omitted.
  - `amount`, `date` and `currency`: the body value, else the Extraction, else the default (`PLN` for currency, none for the others). An explicit `null` counts as missing. If `amount` or `date` is still unknown → `422`. The date never falls back to the upload day.
  - `category_id`, `tag_ids`, `description` and `source_url` come from the body only, with the usual create validation.
  - `is_planned: true` → `422`. The expense is always an ordinary one.
  - Allowed from `done` and from `failed` (the user types the amount and date). `pending` or `processing` → `409`. Already confirmed → `409`.
  - Creates the expense and links the receipt in one transaction. The receipt row is locked, so simultaneous Confirms create one expense. The status does not change.
- `DELETE /api/v1/receipts/{id}` → `204` in any status, or `404`. The row is deleted and committed first, then the file; a failed file deletion is logged and ignored. A linked expense stays, with `receipt_id: null`.

### 7.7 Auth (M5)

- `POST /auth/register` `{ "email", "password" }` → `201 { "id", "email" }`, `409` if email exists. Password min 8 chars.
- `POST /auth/login` `{ "email", "password" }` → `200 { "access_token", "token_type": "bearer", "expires_in": 3600 }`, `401` on bad credentials (same message for unknown email and wrong password).
- `GET /api/v1/me` → current user.
- Access token: HS256, `sub` = user id, `exp` = 60 min. Secret from `JWT_SECRET` env var. No refresh tokens in v1.

## 8. Receipt processing

### 8.1 Flow

1. `api` validates and saves the file, inserts `receipts` (`pending`), and defers job `process_receipt(receipt_id)` in the same transaction.
2. `worker` picks the job, sets `processing` and commits, so that polling sees it.
3. It loads the image and preprocesses it: apply the EXIF orientation, put a transparent image on white, convert to grayscale, upscale small images (shorter side towards 1000 px, at most 4x and 20 MP), autocontrast. It runs Tesseract with `lang="pol+eng"` and a 60 s timeout.
4. It stores `raw_text`, runs the extractor, stores `ocr_metadata` (8.4), clears `error`, sets `done`. A photo with no readable text is also `done`, with empty Extraction fields.
5. The client polls `GET /receipts/{id}` until `done` or `failed`, shows the Extraction, and calls `/confirm`.

The worker runs with concurrency 1 and deletes successful jobs (`--delete-jobs=successful`), because the every-minute periodic task (8.2) would otherwise add about 1440 rows a day to `procrastinate_jobs`. Failed jobs are kept.

### 8.2 Failures, retries and stalled jobs

- **Receipt deleted** before or during the reading: the job succeeds and does nothing.
- **Stored file missing or image undecodable:** `failed` with `error` at once, without retries. The job itself succeeds.
- **Anything else** (Tesseract crash or timeout, database error, worker shutdown cancelling the job) is transient. While a retry is coming the receipt goes back to `pending` with `error`; after the last attempt it is `failed` with `error`. If even that write fails (database down), the status is left as it was, for the sweep below.
- **Retry:** `RetryStrategy(max_attempts=3, exponential_wait=5)`: the first run and 3 retries, about 5 s, 25 s and 125 s apart.
- **Stalled jobs:** a periodic task runs every minute and queues again the jobs whose worker has sent no heartbeat for 30 s. It runs inside the worker, so a worker has to be up: Compose restarts a dead one (`restart: unless-stopped`).
- **Orphaned receipts:** if the job ends without having recorded the outcome (for example, the database was down on the last attempt), the receipt would stay `pending` or `processing`. The same periodic task therefore marks as `failed` ("Reading this Receipt ended without a result") every unfinished receipt that has no `todo` or `doing` job.
- **Attempt cap:** retrying a stalled job counts an attempt but ignores `max_attempts`. A job that has already used more than 3 attempts is therefore not read again: its receipt is marked `failed` ("Reading this Receipt repeatedly stopped the worker").
- A `done` or `failed` receipt is final: it is never read again, even if its job is run again.

### 8.3 Queue choice: procrastinate

We use [`procrastinate`](https://procrastinate.readthedocs.io/), a Postgres-backed task queue.

- **No extra infrastructure.** Jobs live in the same Postgres. No Redis or RabbitMQ in Compose.
- **Transactional enqueue.** The receipt row and its job are written in one transaction, so there is never a job without a receipt or a receipt without a job. The upload defers on the session's own psycopg connection ([ADR-0001](adr/0001-psycopg-driver-for-transactional-enqueue.md)). The queue's libpq DSN is `DATABASE_URL` without the `+psycopg` suffix.
- **Async-native,** fits FastAPI, and gives retries, a CLI and a job table to inspect for free.
- Internally it uses `SELECT ... FOR UPDATE SKIP LOCKED` plus `LISTEN/NOTIFY`, so the learning value of the hand-rolled option is still visible by reading its schema.

A hand-rolled jobs table was considered. It teaches the locking pattern directly, but means writing retries, backoff, stale-job recovery and a worker loop ourselves, which is a project of its own. It can be a later optional exercise.

Procrastinate's tables are built by its own Alembic branch (`procrastinate.contrib.alembic:versions` in `version_locations`), so there are two heads and `alembic upgrade heads` is the single way to build the database. A new revision of ours names our head (`--head 8c32209ca5db@head`). Procrastinate's revisions are irreversible, and `migrations/env.py` hides `procrastinate_*` tables from autogenerate.

### 8.4 `ocr_metadata` (v1)

Tesseract returns text and per-word confidences only. v1 extracts amount, date and currency with regex heuristics and does not attempt vendor or line items.

```json
{
  "engine": "tesseract",
  "engine_version": "5.3.4",
  "languages": "pol+eng",
  "mean_word_confidence": 87.4,
  "extraction": {
    "amount": "25.00",
    "currency": "PLN",
    "date": "2026-11-23"
  },
  "extractor_version": 1
}
```

- `engine_version` comes from Tesseract at run time.
- `mean_word_confidence` is the mean of Tesseract's word confidences (0–100), ignoring `-1` entries, or `null` if no words were found. It is OCR quality, not confidence that the Extraction is right.
- Any `extraction` field may be `null`.
- Amount: only lines with `SUMA`, `RAZEM`, `TOTAL` or `DO ZAPŁATY` (whole words, any case) followed by an amount with two decimals, `25,00` or `25.00`. A line with the word `PTU`, `TAX` or `VAT` is a tax line and is ignored, unless it says the tax is included (`INCL. VAT`, `INCLUDING TAX`, `WITH TAX`, `Z VAT`, `VAT INCLUDED`). The last such line wins, and its rightmost amount. If a later one has a digit or a currency after the keyword but no readable amount (`SUMA PLN 3O,75`), the amount is `null` rather than that of an earlier line. The same goes for a number glued to a digit, or to letters other than a currency code, which is only the tail of a misread one (`3O5,75`). There is no "largest amount" fallback: without such a line the amount is `null`. It is also `null` if that amount is not a valid expense amount, which includes zero, negative values and thousands separators (`1 234,56`).
- Date: `DD-MM-YYYY`, `DD.MM.YYYY`, `YYYY-MM-DD`. The first valid date in the text that is not later than the upload day (UTC) plus one day.
- Currency: `PLN`/`zł` → `PLN`, `EUR`/`€` → `EUR`, `USD`/`$` → `USD`, else `null`. If several appear, that is also the order of priority.
- The extractor is a pure function `extract(raw_text, uploaded_on) -> Extraction`, unit-tested with fixture texts, no Tesseract needed.
- `extractor_version` is bumped whenever the rules change. Old receipts are never re-extracted automatically.

### 8.5 Later (optional, not v1)

- An LLM step that turns `raw_text` into `vendor_name` and `line_items`, stored under `ocr_metadata.llm` with the model name.
- Better preprocessing (deskew, thresholding with OpenCV).

## 9. File storage

- A `Storage` protocol with async `save(key, data)`, `open(key)`, `delete(key)`. The API gets it as a FastAPI dependency.
- v1: `LocalStorage` writing under `STORAGE_DIR` (file I/O runs in a thread). The default is `./data/receipts` (git-ignored); Compose sets `/data/receipts`, a named volume shared by `api` and `worker`. Keys are `{user_id}/{receipt_id}.{ext}`; the original filename is never used in the path.
- Later, as a cloud learning exercise: `S3Storage` (AWS) and `AzureBlobStorage` (Azure), chosen by `STORAGE_BACKEND`. v1 has only `local` and does not read the variable yet. Credentials come from env vars, never from the repo.

## 10. Configuration

All settings come from environment variables via `pydantic-settings`. `.env.example` is committed; `.env` is git-ignored.

| Variable          | Example                                                   |
|-------------------|-----------------------------------------------------------|
| `DATABASE_URL`    | `postgresql+psycopg://tf:tf@db:5432/tesseract_finance`    |
| `STORAGE_BACKEND` | `local`                                                   |
| `STORAGE_DIR`     | `./data/receipts` (default); Compose: `/data/receipts`    |
| `MAX_UPLOAD_MB`   | `10`                                                      |
| `JWT_SECRET`      | (generated locally, never committed)                     |
| `JWT_TTL_MINUTES` | `60`                                                      |
| `DEV_USER_EMAIL`  | `dev@example.com` (pre-M5 fixed user)                     |

## 11. Project layout

```
tesseract-finance/
  pyproject.toml, uv.lock, .python-version
  Dockerfile, compose.yaml, .env.example
  alembic.ini, migrations/
  src/tesseract_finance/
    main.py            # app factory
    config.py
    db.py              # engine, session dependency
    deps.py            # get_current_user, storage, pagination
    models/            # SQLAlchemy models
    schemas/           # Pydantic models
    api/               # routers: expenses, categories, tags, receipts, auth
    services/          # business logic, ownership checks
    ocr/               # OCR engine, extractor, receipt processing
    storage/           # Storage protocol + LocalStorage
    worker.py          # procrastinate app + tasks
  scripts/             # renders the synthetic receipt fixtures
  tests/
    unit/
    integration/
    fixtures/receipts/
  docs/spec.md
```

## 12. Local development

```bash
cp .env.example .env
docker compose up -d db
uv sync
uv run alembic upgrade heads
uv run fastapi dev src/tesseract_finance/main.py   # or: docker compose up api worker
uv run pytest
uv run ruff check . && uv run ruff format --check .
```

- `docker compose up` starts `db`, `api` (port 8000) and `worker`. `api` runs `alembic upgrade heads` on start in dev, and `worker` starts once `api` is healthy.
- The worker can also run on the host with `uv run procrastinate --app=tesseract_finance.worker.app worker --concurrency=1 --delete-jobs=successful` if Tesseract is installed locally (`brew install tesseract tesseract-lang`).

## 13. Testing strategy

- **Test-first:** each ticket starts with a failing test that describes the behaviour, then the code.
- **Real Postgres, no SQLite and no DB mocks.** Tests use a dedicated `tesseract_finance_test` database on the Compose `db` service locally and a Postgres service container in CI. (Testcontainers is an alternative, but Compose keeps local and CI the same and avoids Docker-in-test.)
- The test session runs `alembic upgrade heads` once, so migrations are tested on every run. Each test runs inside a transaction that is rolled back.
- **API tests** use `httpx.AsyncClient` with `ASGITransport` against the app, override `get_current_user`, and cover the ownership rule: every endpoint has a test that user B gets `404` on user A's resource.
- **Unit tests** for pure logic: extractor, money parsing, pagination.
- **OCR tests:** the extractor is tested with text fixtures. Tests marked `@pytest.mark.ocr` run real Tesseract on synthetic images made by `scripts/make_receipt_fixtures.py` (no real receipt photos in the repo). They are skipped when the `tesseract` binary is missing (the Polish ones also without Polish data), and fail instead when `REQUIRE_TESSERACT=1`.
- **Receipt processing tests** call the processing function directly with the test session, a temporary storage and a fake OCR engine.
- **Worker tests** run the task through procrastinate's in-memory connector; no running worker process needed.
- **Rust API tests** (`api/tests`): each test is a `#[sqlx::test]` (a fresh database with `api/migrations` applied) that builds the app with the production `build_router` and sends requests with `tower::ServiceExt::oneshot`. Real Postgres, no mocks. Users A and B are two apps on one pool with different `dev_user_email`. The scenarios of the Python API tests are ported one by one, and the ownership rule is tested the same way. Validation errors are pinned by `loc` (as FastAPI reports it); `msg` and `type` are the Rust API's own wording.
- **Rust schema check:** `scripts/check_schema.py` builds one database with Alembic and one with the sqlx migrations and fails on any schema or Global category seed difference. Offline query metadata (`api/.sqlx`) is checked with `cargo sqlx prepare --check -- --all-targets`.
- **Rust parity by hand:** before R1 is signed off the test UI is walked through against the Rust API (`npm run start:rs`) on synthetic data: Expense list with each filter and paging, create and edit with a Category and Tags, and a `422` field error in the form. Receipt screens answer `404` there until R2.
- **Migration check** (Python, on a separate database): `alembic upgrade heads`, `alembic downgrade 8c32209ca5db@base` (our branch only), `alembic upgrade heads`, and `alembic check` (no model changes without a migration).

## 14. CI (GitHub Actions)

One workflow on pull requests and on pushes to `main`, with the jobs below.

`check`, with a Postgres 16 service container and `REQUIRE_TESSERACT=1`:

1. Install `tesseract-ocr` and `tesseract-ocr-pol` via apt.
2. `uv sync --locked`
3. `ruff check` and `ruff format --check`
4. `pytest`, which includes the migration check (section 13) and the `ocr` tests.

`docker`: build both targets, `api` and `worker` (no push).

`api` (the Rust API, with a Postgres 16 service container): `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`, `cargo test`, `cargo sqlx prepare --check -- --all-targets`, the schema check of section 13 (`uv run python scripts/check_schema.py`), and a build of `api/Dockerfile` (no push).

No secrets are needed in CI. From M5, `JWT_SECRET` is a throwaway value set in the workflow.

## 15. MCP server (optional, M6)

A TypeScript MCP server in `mcp/` that calls the REST API with a user's token. Tools: `list_expenses`, `add_expense`, `upload_receipt`, `get_receipt`, `confirm_receipt`, `spending_summary` (sum per category and currency over a date range, computed client-side from the list endpoint). Token and base URL come from env vars.

## 16. Milestones

Milestone order, goals and status live in [roadmap.md](roadmap.md), with one spec per milestone as a GitHub issue. Tickets are tracked as GitHub Issues, each sized for 30–90 minutes.

## 17. Changes from the first draft

- Added a `receipts` table and a confirm step; upload no longer creates an expense directly.
- Added a `worker` service and a Postgres-backed queue (procrastinate).
- `confidence_score`, `vendor_name` and `line_items` removed from v1 OCR output; `mean_word_confidence` comes from Tesseract.
- `DATE` has no timezone, so "stored UTC" is dropped; all timestamps are `timestamptz`.
- Tags are per user; categories use `user_id IS NULL` instead of `is_global`.
- Money serialized as string; IDs are UUIDs everywhere.
- `PUT` replaced by `PATCH`; `404` for missing or foreign resources; `409`, `413`, `415` added.
- Auth spelled out (register, login, JWT) as its own milestone.
- MCP server kept as optional M6.
