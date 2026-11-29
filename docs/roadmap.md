# Roadmap

This file is the source of truth for milestone order and goals. The target system is described in [spec.md](spec.md). Each milestone gets its own spec in [specs/](specs/) when it is in progress or next. Ticket status lives only in GitHub Issues and Milestones.

## How we work

- A milestone spec (`specs/mN-<slug>.md`) has these sections: Goal, Scope / Out of scope, References, Decisions, Acceptance criteria, Tickets, Open questions.
- Specs are written for the milestone in progress and the next one only.
- If a milestone spec changes a decision in `spec.md`, the same PR updates `spec.md`.
- Tickets are vertical slices (migration, API and tests together, verifiable on their own), drafted with `/to-tickets`. Blocking edges use GitHub's native "blocked by" relationship.
- Once a milestone spec is merged, its ticket list becomes GitHub Issues labelled `ready-for-agent` in a GitHub Milestone of the same name. Each issue links to its spec section. Specs carry no checkboxes.

## v1

| Milestone | Goal | Learning topic | Spec | Status |
|-----------|------|----------------|------|--------|
| M1 Expenses | Per-user expense CRUD with pagination | Async FastAPI, SQLAlchemy 2.0, Alembic, pytest on real Postgres | (in `spec.md`) | Done (#1, #2) |
| M2 CI | Every push and PR runs lint, tests and a Docker build | GitHub Actions, service containers | [m2-ci.md](specs/m2-ci.md) | Next |
| M3 Categories & tags | Classify and label expenses, filter the expense list | Relations, partial unique indexes, data migrations, query building | [m3-categories-tags.md](specs/m3-categories-tags.md) | Planned |
| M4 Receipts & OCR | Upload a receipt photo, get a proposed expense, confirm it | Background jobs (procrastinate), file storage, Tesseract | Not written yet | Planned |
| M5 Auth | Register, log in, JWT on every endpoint | Password hashing, JWT, dependency swapping | Not written yet | Planned |
| M6 MCP (optional) | Manage expenses from an MCP client | TypeScript MCP server over a REST API | Not written yet | Planned |

## Later (not v1, no specs)

- **Cloud storage:** `S3Storage` and `AzureBlobStorage` behind the `Storage` protocol. Teaches cloud SDKs and credentials handling.
- **LLM extraction:** vendor and line items from `raw_text`. Teaches LLM APIs and structured output.
- **Better OCR preprocessing:** deskew and thresholding with OpenCV. Teaches image processing.
- **Budgets and reports:** monthly limits and per-category summaries in the API. Teaches aggregation queries.
- **Recurring expenses:** scheduled creation of expenses. Teaches periodic jobs.
- **Hand-rolled job queue:** replace procrastinate as an exercise. Teaches `SKIP LOCKED`, retries and stale-job recovery.
