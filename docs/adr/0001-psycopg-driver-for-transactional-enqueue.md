# Use psycopg 3, not asyncpg, as the database driver

Uploading a Receipt must write the Receipt row and its OCR job in one transaction, so there is never a job without a Receipt or a Receipt without a job. procrastinate can defer a job on an existing transaction only through a psycopg connection: it has no asyncpg connector and its maintainer has declined to add one. We therefore switch SQLAlchemy from `postgresql+asyncpg://` to its async psycopg 3 dialect (`postgresql+psycopg://`), and the upload hands the session's own driver connection to procrastinate.

## Considered Options

- **Keep asyncpg and call procrastinate's SQL function directly** (`procrastinate_defer_jobs_v2`) through the session. Rejected: it is an internal, versioned function that changed in procrastinate 3.12 itself, and the previous version was dropped, so every procrastinate upgrade could break uploads.
- **Keep asyncpg and give procrastinate its own psycopg pool.** Rejected: the row and the job commit separately, so we would need an outbox or a reconciliation job to restore the guarantee.
