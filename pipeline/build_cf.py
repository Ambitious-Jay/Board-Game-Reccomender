"""Compute item-item CF neighbors for the catalog and write data/processed/cf_neighbors.parquet.

Run from the repo root (after build_catalog.py):
    pipeline/.venv/bin/python pipeline/build_cf.py            # method B (default)
    pipeline/.venv/bin/python pipeline/build_cf.py --method A
"""

from __future__ import annotations

import argparse
import time

import pandas as pd

from cf_lib import NEIGHBOR_MIN_RATINGS, PROCESSED, TOP_K, load_ratings, similarity, top_k


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--method", choices=["A", "B"], default="B")
    args = ap.parse_args()

    t0 = time.time()
    games = pd.read_parquet(PROCESSED / "games.parquet", columns=["id", "name", "num_ratings"])
    r = load_ratings(games["id"].to_numpy())
    print(f"loaded {r.rating.size:,} ratings from {len(set(r.user_idx)):,} users in {time.time()-t0:.0f}s")

    t1 = time.time()
    sim, common = similarity(r, args.method)
    eligible = games["num_ratings"].to_numpy() >= NEIGHBOR_MIN_RATINGS
    print(f"games that can be neighbors (>= {NEIGHBOR_MIN_RATINGS} ratings): {int(eligible.sum()):,} of {len(games):,}")
    nb = top_k(sim, common, TOP_K, eligible)
    print(f"similarity ({args.method}) in {time.time()-t1:.0f}s")

    ids = games["id"].to_numpy()
    out = pd.DataFrame(
        {
            "game_id": ids[nb["game_idx"]],
            "neighbor_id": ids[nb["neighbor_idx"]],
            "sim": nb["sim"].round(5),
            "n_common": nb["n_common"],
        }
    )
    out = out[out["sim"] > 0]  # values below 5e-6 round to 0 and carry no signal
    out.to_parquet(PROCESSED / "cf_neighbors.parquet", index=False)
    per_game = out.groupby("game_id").size()
    print(f"wrote {len(out):,} neighbor rows; games with <{TOP_K} neighbors: "
          f"{int((per_game < TOP_K).sum()) + len(ids) - per_game.size}")


if __name__ == "__main__":
    main()
