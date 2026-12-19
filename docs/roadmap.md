# Roadmap

This file is the source of truth for milestone order and goals. The target system is described in [spec.md](spec.md). Each milestone gets its own spec as a GitHub issue when it is in progress or next. Ticket status lives only in GitHub Issues and Milestones.

## How we work

We follow the mattpocock-skills flow:

1. `/grill-with-docs`: settle decisions in rounds; resolved terms go to `GLOSSARY.md`, hard-to-reverse trade-offs to `docs/adr/`.
2. `/to-spec`: the milestone spec is published as a GitHub issue titled `Spec: <milestone>` (Problem Statement, Solution, User Stories, Implementation Decisions, Testing Decisions, Out of Scope, Further Notes).
3. `/to-tickets`: the spec is split into vertical-slice tickets, published as sub-issues of the spec issue, with GitHub's native "blocked by" edges.
4. `/tdd`: each ticket is built test-first.

- Spec and ticket issues carry the `ready-for-agent` label and belong to the GitHub Milestone of the same name.
- Specs are written for the milestone in progress and the next one only.
- If a spec changes a decision in `spec.md`, the PR that implements it updates `spec.md`.

## v1

The API is being rewritten in Rust in R1 and R2 ([ADR 0002](adr/0002-rewrite-api-in-rust.md)). The Python code gets bug fixes only until R2 removes it.

| Milestone | Goal | Learning topic | Spec | Status |
|-----------|------|----------------|------|--------|
| M1 Expenses | Per-user expense CRUD with pagination | Async FastAPI, SQLAlchemy 2.0, Alembic, pytest on real Postgres | (in `spec.md`) | Done (#1, #2) |
| M2 CI | Every push and PR runs lint, tests and a Docker build | GitHub Actions, service containers | [#20](https://github.com/LUNARITYai/tesseract-finance/issues/20) | Done (#24) |
| M3 Categories & tags | Classify and label expenses, filter the expense list | Relations, partial unique indexes, data migrations, query building | [#21](https://github.com/LUNARITYai/tesseract-finance/issues/21) | Done (#25) |
| M4 Receipts & OCR | Upload a Receipt photo, get an Extraction, confirm it into an Expense | Background jobs (procrastinate), file storage, Tesseract | [#27](https://github.com/LUNARITYai/tesseract-finance/issues/27) | Done |
| M4.5 Test UI | Try Receipts and Expenses in a small Angular app, to judge OCR on real receipts | Angular: standalone components, signals, HttpClient, forms, Vitest | [#40](https://github.com/LUNARITYai/tesseract-finance/issues/40) | Closed as is (ADR 0002) |
| M4.6 Receipt photos | Upload WebP Receipts, and see a Receipt's photo in the test UI | Serving stored files over HTTP, safe response headers | [#51](https://github.com/LUNARITYai/tesseract-finance/issues/51) | Closed as is (ADR 0002) |
| R1 Rust: Expenses | Expenses, Categories and Tags served by the Rust API in `api/`, same HTTP contract, with CI and a baseline migration of the current schema | Rust, axum, sqlx, tokio, utoipa | [#57](https://github.com/LUNARITYai/tesseract-finance/issues/57) | Next |
| R2 Rust: Receipts | Receipts, photos, OCR and Confirm in Rust, on our own `SKIP LOCKED` job queue; switch the database over and remove the Python code | Hand-rolled job queue, processes, image handling in Rust | Not written yet | Planned |
| M5 Auth | Register, log in, JWT on every endpoint (in Rust) | Password hashing, JWT, axum extractors | Not written yet | Planned |
| M7 Mobile: Expenses | List, add, edit and delete Expenses in a Lynx app in `mobile/`, against the Rust API, verified by agents on the Android emulator ([ADR 0003](adr/0003-lynx-for-mobile.md)) | Lynx, ReactLynx, React Router, TanStack Query, lynx-ui, agent-lynx | [#69](https://github.com/LUNARITYai/tesseract-finance/issues/69) | Next (R1 is done) |
| M8 Mobile: Receipts | Take or pick a Receipt photo, see its Extraction and Confirm it, in the Lynx app | Native host apps (Sparkling or a native module), multipart upload | Not written yet | Planned (after R2) |
| M6 MCP (optional) | Manage expenses from an MCP client | TypeScript MCP server over a REST API | Not written yet | Planned |

## Later (not v1, no specs)

Paper-receipt OCR is expected to matter less over time, because shops increasingly issue e-receipts and purchase confirmations. Prefer the other sources below to polishing OCR further. Whatever the source, an Expense should say where it came from.

- **Expense provenance:** record where each Expense came from (typed by hand, Receipt photo, email, bank import) and keep a reference to the original item. Important, and needed before a second source exists, because deduplicating across sources depends on it.
- **Cloud storage:** `S3Storage` and `AzureBlobStorage` behind the `Storage` protocol. Teaches cloud SDKs and credentials handling.
- **LLM extraction:** vendor and line items from `raw_text`. Teaches LLM APIs and structured output. To decide: keep line items in `receipts.ocr_metadata` (JSONB, spec 8.5), or move them to their own table once reports need to query them. JSONB holds only document-shaped OCR output; everything else stays relational.
- **LLM categorisation:** an LLM suggests a Category and Tags for an Expense; the user accepts or changes them. Teaches LLM classification and evaluating its answers.
- **PDF uploads:** read PDF invoices and receipts, using the text layer and OCR only for scans. Teaches PDF text extraction.
- **Email intake:** forward order confirmations and invoices to a dedicated address and Confirm what was found. Needs M5. Teaches inbound email and handling untrusted content.
- **Bank import:** create Expenses from a bank's CSV export without duplicating ones already recorded. Teaches file parsing and deduplication.
- **Better OCR preprocessing:** deskew and thresholding with OpenCV. Teaches image processing.
- **Budgets and reports:** monthly limits and per-category summaries in the API. Teaches aggregation queries.
- **Recurring expenses:** scheduled creation of expenses. Teaches periodic jobs.
- **Receipt extras:** accept HEIC uploads, link a Receipt to an existing (Planned) Expense.
