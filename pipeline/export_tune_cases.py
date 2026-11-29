"""Cases for tuning the engine's weights from BGG user ratings (scripts/tune-weights.ts).

Three disjoint user groups:
  * CF users:   build the CF neighbors (no tuning or test user is in them, so no leakage);
  * tune users: the weight search optimizes on these;
  * test users: used once, to check the chosen weights on people the search never saw.
Each case: input = the user's 5 highest-rated games (rank order, all rated >= 8), as if typed into the site;
targets = the user's OTHER games rated >= 8 that the site can recommend; every other game the user
rated is excluded (hidden without penalty). Survey answers do not exist in this data, so the survey
weight is NOT tuned here.

Writes data/processed/tune_fixture.json (gitignored).
Run from the repo root:  pipeline/.venv/bin/python pipeline/export_tune_cases.py [--cases 600]
"""

from __future__ import annotations

import argparse
import json

import numpy as np
import pandas as pd

from cf_lib import NEIGHBOR_MIN_RATINGS, PROCESSED, TOP_K, load_ratings, similarity, subset_users, top_k

INPUT_SIZE = 5
LIKED = 8.0
MIN_TARGETS = 3


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--cases", type=int, default=600, help="cases per group (tune and test)")
    ap.add_argument("--seed", type=int, default=23)
    args = ap.parse_args()
    rng = np.random.default_rng(args.seed)

    games = pd.read_parquet(PROCESSED / "games.parquet", columns=["id", "num_ratings"])
    ids = games["id"].to_numpy()
    eligible = games["num_ratings"].to_numpy() >= NEIGHBOR_MIN_RATINGS
    r = load_ratings(ids)

    # Users who can form a case: >= 5 liked games for the input plus >= 3 liked, recommendable targets.
    liked = r.rating >= LIKED
    n_liked = np.bincount(r.user_idx[liked], minlength=r.n_users)
    n_liked_elig = np.bincount(r.user_idx[liked & eligible[r.game_idx]], minlength=r.n_users)
    usable = np.flatnonzero((n_liked >= INPUT_SIZE + MIN_TARGETS) & (n_liked_elig >= MIN_TARGETS))
    held_out = rng.choice(usable, size=min(len(usable) // 10, args.cases * 4), replace=False)
    is_held = np.zeros(r.n_users, dtype=bool)
    is_held[held_out] = True

    sim, common = similarity(subset_users(r, ~is_held), "B")
    nb = top_k(sim, common, TOP_K, eligible)
    del sim, common
    nb = nb[nb["sim"].round(5) > 0]
    edges = [[int(ids[a]), int(ids[b]), round(float(s), 5)] for a, b, s in zip(nb["game_idx"], nb["neighbor_idx"], nb["sim"])]

    df = pd.DataFrame({"u": r.user_idx, "g": r.game_idx, "x": r.rating})
    df = df[is_held[df["u"].to_numpy()]]
    df["tie"] = rng.random(len(df))
    df = df.sort_values(["u", "x", "tie"], ascending=[True, False, True])
    cases = []
    for _, grp in df.groupby("u", sort=False):
        g = grp["g"].to_numpy()
        x = grp["x"].to_numpy()
        inp = g[:INPUT_SIZE]
        if (x[:INPUT_SIZE] < LIKED).any():
            continue
        rest_g, rest_x = g[INPUT_SIZE:], x[INPUT_SIZE:]
        targets = rest_g[(rest_x >= LIKED) & eligible[rest_g]]
        if len(targets) < MIN_TARGETS:
            continue
        others = set(rest_g.tolist()) - set(targets.tolist())
        cases.append({
            "likes": [int(ids[i]) for i in inp],
            "targets": sorted(int(ids[i]) for i in targets),
            "exclude": sorted(int(ids[i]) for i in others),
        })
        if len(cases) >= 2 * args.cases:
            break
    rng.shuffle(cases)
    tune, test = cases[: len(cases) // 2], cases[len(cases) // 2 :]

    out = PROCESSED / "tune_fixture.json"
    out.write_text(json.dumps({"edges": edges, "tune": tune, "test": test}))
    t = [len(c["targets"]) for c in cases]
    print(f"usable users: {len(usable):,}; cases: tune {len(tune)}, test {len(test)}; "
          f"targets per case: median {int(np.median(t))}; {len(edges):,} CF edges from other users -> {out}")


if __name__ == "__main__":
    main()
