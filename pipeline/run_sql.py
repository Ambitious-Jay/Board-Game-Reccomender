"""Run one SQL file against Neon (DATABASE_URL_UNPOOLED from .env.local) in a transaction, printing NOTICEs.

Run from the repo root:  pipeline/.venv/bin/python pipeline/run_sql.py db/drop_tier2_account_tables.sql
"""

import sys
from pathlib import Path

import psycopg
from dotenv import dotenv_values

ROOT = Path(__file__).resolve().parent.parent

if len(sys.argv) != 2:
    raise SystemExit("usage: run_sql.py <file.sql>")
with psycopg.connect(dotenv_values(ROOT / ".env.local")["DATABASE_URL_UNPOOLED"]) as conn:
    conn.add_notice_handler(lambda d: print("NOTICE:", d.message_primary))
    conn.execute(Path(sys.argv[1]).read_text())
print("done:", sys.argv[1])
