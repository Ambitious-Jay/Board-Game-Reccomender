"""Prepare the offline hold-out test for the FULL engine (PLAN.md section 12).

Same protocol as eval_cf.py, but the scoring is done later by the real TypeScript engine
(scripts/eval-offline.ts), so content-only, CF-only, hybrid and the category variants can be compared.

  * Test users: a random share of users with >= 20 catalog ratings. CF neighbors are computed from
    the OTHER users only (no leakage) and written with the cases.
  * Each case: the user's 10 highest-rated games in order; one of them (rated >= 8 and recommendable)
    is hidden; the other 9 are the ranked list; every other game the user rated is excluded.

Writes data/processed/eval_fixture.json (gitignored).
Run from the repo root:  pipeline/.venv/bin/python pipeline/export_eval_cases.py [--cases 600]
"""

from __future__ import annotations

import argparse
import json

import numpy as np
import pandas as pd

from cf_lib import NEIGHBOR_MIN_RATINGS, PROCESSED, TOP_K, load_ratings, similarity, subset_users, top_k

LIST_SIZE = 10
HELD_MIN_RATING = 8.0


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--cases", type=int, default=600)
    ap.add_argument("--seed", type=int, default=11)
    args = ap.parse_args()
    rng = np.random.default_rng(args.seed)

    games = pd.read_parquet(PROCESSED / "games.parquet", columns=["id", "num_ratings"])
    ids = games["id"].to_numpy()
    eligible = games["num_ratings"].to_numpy() >= NEIGHBOR_MIN_RATINGS
    r = load_ratings(ids)

    per_user = np.bincount(r.user_idx, minlength=r.n_users)
    candidates = np.flatnonzero(per_user >= 20)
    test_users = rng.choice(candidates, size=min(len(candidates) // 20, args.cases * 2), replace=False)
    is_test = np.zeros(r.n_users, dtype=bool)
    is_test[test_users] = True

    sim, common = similarity(subset_users(r, ~is_test), "B")
    nb = top_k(sim, common, TOP_K, eligible)
    del sim, common
    nb = nb[nb["sim"].round(5) > 0]
    edges = [[int(ids[a]), int(ids[b]), round(float(s), 5)] for a, b, s in zip(nb["game_idx"], nb["neighbor_idx"], nb["sim"])]

    df = pd.DataFrame({"u": r.user_idx, "g": r.game_idx, "x": r.rating})
    df = df[is_test[df["u"].to_numpy()]]
    df["tie"] = rng.random(len(df))
    df = df.sort_values(["u", "x", "tie"], ascending=[True, False, True])
    cases = []
    for _, grp in df.groupby("u", sort=False):
        top = grp.head(LIST_SIZE)
        g = top["g"].to_numpy()
        can_hide = np.flatnonzero((top["x"].to_numpy() >= HELD_MIN_RATING) & eligible[g])
        if can_hide.size == 0:
            continue
        h = rng.choice(can_hide)
        likes = [int(ids[x]) for x in np.delete(g, h)]
        held = int(ids[g[h]])
        rated = set(int(ids[x]) for x in grp["g"].to_numpy())
        cases.append({"likes": likes, "held": held, "exclude": sorted(rated - set(likes) - {held})})
        if len(cases) >= args.cases:
            break

    out = PROCESSED / "eval_fixture.json"
    out.write_text(json.dumps({"edges": edges, "cases": cases}))
    print(f"wrote {len(cases)} cases and {len(edges):,} train-only edges to {out}")


if __name__ == "__main__":
    main()
