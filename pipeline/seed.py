"""Load data/processed/{games,cf_neighbors}.parquet into Neon.

Uses DATABASE_URL_UNPOOLED from .env.local (the pooled URL is for the running app).
Replaces all rows in games and cf_neighbors in one transaction.
WARNING for Tier 2: once account tables reference games(id), do not TRUNCATE ... CASCADE here;
switch this to an upsert so user data is kept.

Run from the repo root:  pipeline/.venv/bin/python pipeline/seed.py
"""

from __future__ import annotations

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
    env = dotenv_values(ROOT / ".env.local")
    url = env.get("DATABASE_URL_UNPOOLED")
    if not url:
        raise SystemExit("DATABASE_URL_UNPOOLED is missing from .env.local (run `vercel env pull`).")

    games = pd.read_parquet(PROCESSED / "games.parquet")[GAME_COLS]
    for c in ["year", "min_players", "max_players", "min_playtime", "max_playtime", "num_ratings", "rank"]:
        games[c] = games[c].astype("Int64")  # nullable ints; parquet may store them as float
    nb = pd.read_parquet(PROCESSED / "cf_neighbors.parquet")

    t0 = time.time()
    with psycopg.connect(url, connect_timeout=30) as conn:
        with conn.cursor() as cur:
            cur.execute((ROOT / "db" / "schema.sql").read_text())
            cur.execute("TRUNCATE cf_neighbors, games")
            with cur.copy(f"COPY games ({', '.join(GAME_COLS)}) FROM STDIN") as cp:
                for row in games.itertuples(index=False):
                    cp.write_row([clean(v) for v in row])
            with cur.copy("COPY cf_neighbors (game_id, neighbor_id, sim, n_common) FROM STDIN") as cp:
                for row in nb.itertuples(index=False):
                    cp.write_row((int(row.game_id), int(row.neighbor_id), float(row.sim), int(row.n_common)))
            for k, v in META.items():
                cur.execute(
                    "INSERT INTO dataset_meta (key, value) VALUES (%s, %s) "
                    "ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value", (k, v))
            cur.execute("ANALYZE games; ANALYZE cf_neighbors;")
        conn.commit()

        with conn.cursor() as cur:
            cur.execute("SELECT count(*) FROM games"); n_games = cur.fetchone()[0]
            cur.execute("SELECT count(*) FROM cf_neighbors"); n_nb = cur.fetchone()[0]
            cur.execute("SELECT pg_size_pretty(pg_database_size(current_database()))"); size = cur.fetchone()[0]
    print(f"seeded games={n_games:,} cf_neighbors={n_nb:,} db_size={size} in {time.time()-t0:.0f}s")


if __name__ == "__main__":
    main()
