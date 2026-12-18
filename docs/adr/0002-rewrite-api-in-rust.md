# Rewrite the API in Rust, in this repo, in two stages

We rewrite the API from Python (FastAPI, SQLAlchemy, Alembic, procrastinate) to Rust (axum, sqlx), mainly to learn Rust. The Python code is small and has no production users. From now on Python gets bug fixes only: M5 Auth and everything after it are built in Rust.

The rewrite has two milestones before M5:

- **R1:** Expenses, Categories and Tags.
- **R2:** Receipts, including OCR, the job queue and photos. R2 ends with removing the Python code.

Until R2 is done, Python stays the app in use. The Rust API runs only in tests and dev, on its own database, and the two never serve one database side by side.

The Rust API keeps the HTTP contract one to one, so the Angular test UI in `web/` works unchanged and acts as a parity check. Its OpenAPI is generated from the Rust code (utoipa). From R2, when the Rust API covers the whole surface, the UI's types are generated from it, and the regenerated `web/src/app/api/schema.d.ts` must show only deliberate differences. In R1 they still come from Python. Rust takes over the existing Postgres schema: its first sqlx migration recreates today's schema, without procrastinate's tables, so existing data carries over without conversion.

## Considered Options

- **A new repository `tesseract-finance-rust`.** Rejected. The glossary, spec, roadmap, ADRs, issues and the Angular UI all live here and do not depend on the language. Splitting them would mean copying them or linking across repos, and the Python version has no reason to live on independently. The Rust code lives in `api/` next to `src/` until R2 removes Python in one PR.
- **Rewriting everything in one milestone.** Rejected. R1 has no background jobs or OCR, so it can reach parity, with CI, before the harder half starts.
- **Running Python and Rust on one database behind a proxy during R1** (strangler). Rejected. It is a lot of extra work for a project with no production to keep running.

## Consequences

- procrastinate has no Rust counterpart. R2 replaces it with our own queue on `SKIP LOCKED`, still enqueued in the same transaction as the Receipt. That decision will supersede ADR 0001.
- The Python test suite serves as a parity checklist: its scenarios are ported one to one as Rust integration tests.
