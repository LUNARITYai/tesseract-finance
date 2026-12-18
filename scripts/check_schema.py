#!/usr/bin/env python3
"""Checks that the Rust baseline migration builds the schema the Alembic migrations build.

Builds two scratch databases, one with `alembic upgrade heads` and one with `sqlx migrate run`,
dumps both with `pg_dump --schema-only`, drops what the Rust API does not own (`procrastinate_*`,
`alembic_version`, `_sqlx_migrations`), compares the Global category seed rows, and exits 1 with
a unified diff if anything differs. See scripts/README.md.

    uv run python scripts/check_schema.py              # compare the real baseline
    uv run python scripts/check_schema.py --self-test  # prove each kind of difference is caught
"""

import argparse
import difflib
import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
from urllib.parse import quote

ROOT = Path(__file__).resolve().parent.parent
SQLX_SOURCE = ROOT / "api" / "migrations"
DB_PY, DB_RS = "schema_check_alembic", "schema_check_sqlx"
IGNORED = re.compile(r"procrastinate_|alembic_version|_sqlx_migrations")
SEED_SQL = "SELECT id, user_id, name FROM categories WHERE user_id IS NULL ORDER BY name, id"


class Pg:
    """Runs psql and pg_dump on the host, or inside a Postgres container when they are missing."""

    def __init__(self) -> None:
        self.host = os.environ.get("PGHOST", "localhost")
        self.port = os.environ.get("PGPORT", "5434")  # the compose `db` service
        self.user = os.environ.get("PGUSER", "tf")
        self.password = os.environ.get("PGPASSWORD", "tf")
        self.container = os.environ.get("PG_CONTAINER")
        if not self.container and not shutil.which("pg_dump"):
            out = self.find_container()
            if not out:
                sys.exit(
                    "pg_dump not found and no Postgres container found. "
                    "Run `docker compose up -d db` "
                    "(it publishes port 5434) or set PG_CONTAINER."
                )
            self.container = out

    def find_container(self) -> str:
        """The compose `db` service, else any container that publishes PGPORT."""
        for cmd in (
            ["docker", "compose", "ps", "-q", "db"],
            ["docker-compose", "ps", "-q", "db"],
            ["docker", "ps", "-q", "--filter", f"publish={self.port}"],
        ):
            try:
                out = subprocess.run(cmd, cwd=ROOT, capture_output=True, text=True).stdout.split()
            except FileNotFoundError:
                continue
            if out:
                return out[0]
        return ""

    def url(self, db: str, scheme: str = "postgres") -> str:
        auth = f"{quote(self.user)}:{quote(self.password)}"
        return f"{scheme}://{auth}@{self.host}:{self.port}/{db}"

    def run(self, tool: str, *args: str) -> str:
        env = {**os.environ, "PGPASSWORD": self.password}
        if self.container:
            # Inside the container the server is on its own socket.
            cmd = [
                "docker",
                "exec",
                "-e",
                f"PGPASSWORD={self.password}",
                self.container,
                tool,
                "-U",
                self.user,
                *args,
            ]
        else:
            cmd = [tool, "-h", self.host, "-p", self.port, "-U", self.user, *args]
        r = subprocess.run(cmd, capture_output=True, text=True, env=env)
        if r.returncode:
            sys.exit(f"{' '.join(cmd[:6])} ... failed:\n{r.stderr}")
        return r.stdout

    def recreate(self, db: str) -> None:
        for sql in (f'DROP DATABASE IF EXISTS "{db}" WITH (FORCE)', f'CREATE DATABASE "{db}"'):
            self.run("psql", "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-qAt", "-c", sql)


def sh(cmd: list[str], env: dict[str, str] | None = None) -> None:
    r = subprocess.run(
        cmd, cwd=ROOT, capture_output=True, text=True, env={**os.environ, **(env or {})}
    )
    if r.returncode:
        sys.exit(f"{' '.join(cmd)} failed:\n{r.stdout}{r.stderr}")


def normalize(dump: str) -> str:
    """Drops ignored objects and noise. A pg_dump object is a `-- Name: ...; Type: ...` block."""
    blocks = re.split(r"(?m)^--\n(?=-- (?:Name|Data for Name):)", dump)
    kept = []
    for block in blocks:
        header = next((ln for ln in block.splitlines() if ln.startswith("-- Name:")), "")
        if IGNORED.search(header):
            continue
        # \restrict / \unrestrict carry a random token in recent pg_dump versions.
        block = re.sub(r"(?m)^\\(un)?restrict .*\n", "", block)
        kept.append(block)
    text = "--\n".join(kept)
    # Session settings that trail a dropped block, and the closing banner, are not schema.
    text = re.sub(r"(?m)^SET default_(tablespace|table_access_method) = .*$", "", text)
    text = re.sub(r"(?m)^-- PostgreSQL database dump complete\n--\n", "", text)
    text = re.sub(r"\n{3,}", "\n\n", text).strip()
    return re.sub(r"\n--$", "", text).strip() + "\n"


def build(pg: Pg, sqlx_source: Path) -> tuple[str, str, str, str]:
    pg.recreate(DB_PY)
    sh(
        ["uv", "run", "alembic", "upgrade", "heads"],
        {"DATABASE_URL": pg.url(DB_PY, "postgresql+psycopg")},
    )
    pg.recreate(DB_RS)
    sh(["sqlx", "migrate", "run", "--source", str(sqlx_source), "--database-url", pg.url(DB_RS)])
    dumps, seeds = [], []
    for db in (DB_PY, DB_RS):
        dump = pg.run("pg_dump", "--schema-only", "--no-owner", "--no-privileges", "-d", db)
        dumps.append(normalize(dump))
        seeds.append(pg.run("psql", "-d", db, "-qAt", "-c", SEED_SQL))
    return dumps[0], dumps[1], seeds[0], seeds[1]


def compare(pg: Pg, sqlx_source: Path) -> str:
    """Returns a readable diff, empty when the schemas and seed rows are equal."""
    schema_py, schema_rs, seed_py, seed_rs = build(pg, sqlx_source)
    out = []
    for title, a, b in (
        ("schema", schema_py, schema_rs),
        ("Global category seed rows", seed_py, seed_rs),
    ):
        diff = list(
            difflib.unified_diff(
                a.splitlines(),
                b.splitlines(),
                "alembic upgrade heads",
                "sqlx migrations",
                lineterm="",
                n=2,
            )
        )
        if diff:
            out.append(f"{title} differs:\n" + "\n".join(diff))
    return "\n\n".join(out)


# Each breaks the baseline in one way the check must catch: (name, text to find, replacement).
MUTATIONS = [
    ("column type", "name varchar(50) NOT NULL", "name varchar(51) NOT NULL"),
    (
        "default",
        "currency char(3) NOT NULL DEFAULT 'PLN'",
        "currency char(3) NOT NULL DEFAULT 'EUR'",
    ),
    ("partial unique index", " WHERE user_id IS NULL;", ";"),
    ("ON DELETE", "REFERENCES categories (id) ON DELETE SET NULL", "REFERENCES categories (id)"),
    ("check constraint", "CHECK (amount > 0)", "CHECK (amount >= 0)"),
    ("index", "CREATE INDEX ix_expense_tags_tag_id ON expense_tags (tag_id);\n", ""),
    ("seed row", "'Other');", "'Other'), ('0b6f1a10-0000-4000-8000-0000000000ff', NULL, 'Extra');"),
]


def self_test(pg: Pg) -> int:
    failed = 0
    with tempfile.TemporaryDirectory() as tmp:
        for name, old, new in [("unchanged baseline", "", ""), *MUTATIONS]:
            src = Path(tmp) / name.replace(" ", "_")
            shutil.copytree(SQLX_SOURCE, src)
            for f in src.glob("*.sql"):
                text = f.read_text()
                if old:
                    assert old in text, f"mutation {name!r} no longer matches the baseline"
                    f.write_text(text.replace(old, new, 1))
            diff = compare(pg, src)
            expect_diff = bool(old)
            ok = bool(diff) == expect_diff
            failed += not ok
            print(
                f"{'ok  ' if ok else 'FAIL'} {name}: {'diff found' if diff else 'no diff'}"
                f" (expected {'a diff' if expect_diff else 'none'})"
            )
    return 1 if failed else 0


def main() -> int:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawTextHelpFormatter)
    p.add_argument(
        "--self-test",
        action="store_true",
        help="break a copy of the baseline in several ways; each must be caught",
    )
    args = p.parse_args()
    pg = Pg()
    if args.self_test:
        return self_test(pg)
    diff = compare(pg, SQLX_SOURCE)
    if diff:
        print(diff)
        print(
            "\nThe Rust baseline (api/migrations) does not recreate the Alembic schema.",
            file=sys.stderr,
        )
        return 1
    print(
        "ok: the sqlx baseline matches `alembic upgrade heads` "
        "(schema and Global category seed rows)"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
