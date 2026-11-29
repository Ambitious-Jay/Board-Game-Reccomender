"""Load data/processed/{games,cf_neighbors}.parquet into Neon, keeping all user data.

Uses DATABASE_URL_UNPOOLED from .env.local (the pooled URL is for the running app).
One transaction:
  1. apply db/schema.sql (idempotent),
  2. upsert games from a temp table (existing ids are updated in place),
  3. delete games that left the catalog, EXCEPT ones still referenced by profile_games/profile_dismissals,
  4. replace cf_neighbors,
then VACUUM FULL the two catalog tables (outside the transaction) to keep the database small.
Never TRUNCATE games: account tables reference games(id) (ON DELETE RESTRICT).

Run from the repo root:
  pipeline/.venv/bin/python pipeline/seed.py               # schema + data
  pipeline/.venv/bin/python pipeline/seed.py --schema-only # only apply db/schema.sql
"""

from __future__ import annotations

import argparse
import time
from pathlib import Path

import pandas as pd
import psycopg
from dotenv import dotenv_values

ROOT = Path(__file__).resolve().parent.parent
PROCESSED = ROOT / "data" / "processed"

GAME_COLS = [
    "id", "name", "year", "min_players", "max_players", "min_playtime", "max_playtime",
    "weight", "avg_rating", "bayes_rating", "num_ratings", "rank",
    "mechanics", "categories", "domains", "image_url", "family",
    "trait_coop", "trait_luck", "trait_social",
]
META = {
    "source": "Kaggle: Board Game Database from BoardGameGeek (threnjen), data from BoardGameGeek",
    "license": "CC BY-SA 3.0",
    "snapshot_date": "2022-01-17",
    "cf_method": "B (adjusted cosine, shrinkage 50, min 20 co-raters, top 50)",
}


def clean(v):
    """pandas NA/NaN -> None; numpy arrays -> lists."""
    if hasattr(v, "tolist") and not hasattr(v, "is_integer"):
        return v.tolist()
    if v is None or (not isinstance(v, (list, str)) and pd.isna(v)):
        return None
    return v


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--schema-only", action="store_true")
    args = ap.parse_args()

    env = dotenv_values(ROOT / ".env.local")
    url = env.get("DATABASE_URL_UNPOOLED")
    if not url:
        raise SystemExit("DATABASE_URL_UNPOOLED is missing from .env.local (run `vercel env pull`).")

    t0 = time.time()
    with psycopg.connect(url, connect_timeout=30) as conn:
        with conn.cursor() as cur:
            cur.execute((ROOT / "db" / "schema.sql").read_text())
        if args.schema_only:
            conn.commit()
            print(f"applied db/schema.sql in {time.time()-t0:.1f}s")
            return

        games = pd.read_parquet(PROCESSED / "games.parquet")[GAME_COLS]
        for c in ["year", "min_players", "max_players", "min_playtime", "max_playtime", "num_ratings", "rank"]:
            games[c] = games[c].astype("Int64")  # nullable ints; parquet may store them as float
        nb = pd.read_parquet(PROCESSED / "cf_neighbors.parquet")
        cols = ", ".join(GAME_COLS)
        updates = ", ".join(f"{c} = EXCLUDED.{c}" for c in GAME_COLS if c != "id")

        with conn.cursor() as cur:
            cur.execute("CREATE TEMP TABLE games_new (LIKE games INCLUDING DEFAULTS) ON COMMIT DROP")
            with cur.copy(f"COPY games_new ({cols}) FROM STDIN") as cp:
                for row in games.itertuples(index=False):
                    cp.write_row([clean(v) for v in row])
            cur.execute("DELETE FROM cf_neighbors")
            cur.execute(f"INSERT INTO games ({cols}) SELECT {cols} FROM games_new "
                        f"ON CONFLICT (id) DO UPDATE SET {updates}")
            cur.execute("""
                DELETE FROM games g
                WHERE NOT EXISTS (SELECT 1 FROM games_new n WHERE n.id = g.id)
                  AND NOT EXISTS (SELECT 1 FROM profile_games s WHERE s.game_id = g.id)
                  AND NOT EXISTS (SELECT 1 FROM profile_dismissals d WHERE d.game_id = g.id)""")
            removed = cur.rowcount
            cur.execute("SELECT count(*) FROM games g WHERE NOT EXISTS (SELECT 1 FROM games_new n WHERE n.id = g.id)")
            kept_old = cur.fetchone()[0]
            with cur.copy("COPY cf_neighbors (game_id, neighbor_id, sim, n_common) FROM STDIN") as cp:
                for row in nb.itertuples(index=False):
                    cp.write_row((int(row.game_id), int(row.neighbor_id), float(row.sim), int(row.n_common)))
            for k, v in META.items():
                cur.execute(
                    "INSERT INTO dataset_meta (key, value) VALUES (%s, %s) "
                    "ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value", (k, v))
            cur.execute("ANALYZE games; ANALYZE cf_neighbors;")
        conn.commit()

        # Updating every row and replacing cf_neighbors leaves dead row versions (~60 MB). Reclaim them
        # so the database stays small on the free tier. VACUUM cannot run inside a transaction.
        conn.autocommit = True
        with conn.cursor() as cur:
            cur.execute("VACUUM FULL ANALYZE games")
            cur.execute("VACUUM FULL ANALYZE cf_neighbors")
        with conn.cursor() as cur:
            cur.execute("SELECT count(*) FROM games"); n_games = cur.fetchone()[0]
            cur.execute("SELECT count(*) FROM cf_neighbors"); n_nb = cur.fetchone()[0]
            cur.execute("SELECT pg_size_pretty(pg_database_size(current_database()))"); size = cur.fetchone()[0]
    print(f"seeded games={n_games:,} cf_neighbors={n_nb:,} db_size={size} in {time.time()-t0:.0f}s")
    print(f"games no longer in the catalog: removed {removed}, kept {kept_old} (still saved by users)")


if __name__ == "__main__":
    main()
