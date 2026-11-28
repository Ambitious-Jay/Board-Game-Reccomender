"""Offline hold-out test: compare CF method A vs B (and popularity baselines).

Protocol (section 12 of PLAN.md, CF part only):
  * Split users: a random TEST_FRAC of users with >= 20 catalog ratings are test users.
    Similarities are computed from the other (train) users only, so no leakage.
  * For each test user, take their 10 highest-rated games as the "favorites list", in rating order.
    Hide one favorite rated >= 8 at random. The other 9 form the ranked list, weight 1/sqrt(rank).
  * Score every catalog game as sum_i w_i * sim(fav_i, game), using only the stored top-50 neighbors
    (exactly what the app will have). Exclude every other game the user rated.
  * Hit@10 / Hit@30 = share of users whose hidden game is in the top 10 / 30.
  * Hit@10_niche = Hit@10 only for cases where the hidden game is not in the 10% most-rated games.
Also reports popularity bias: median num_ratings of recommended games, and catalog coverage.

Run from the repo root:  pipeline/.venv/bin/python pipeline/eval_cf.py
"""

from __future__ import annotations

import argparse

import numpy as np
import pandas as pd

from cf_lib import NEIGHBOR_MIN_RATINGS, PROCESSED, TOP_K, dense_from_topk, load_ratings, similarity, subset_users, top_k

LIST_SIZE = 10
HELD_MIN_RATING = 8.0


def build_cases(r, test_users: np.ndarray, rng: np.random.Generator, eligible: np.ndarray):
    df = pd.DataFrame({"u": r.user_idx, "g": r.game_idx, "x": r.rating})
    df = df[np.isin(df["u"], test_users)]
    df["tie"] = rng.random(len(df))
    df = df.sort_values(["u", "x", "tie"], ascending=[True, False, True])
    cases = []
    for u, grp in df.groupby("u", sort=False):
        top = grp.head(LIST_SIZE)
        games = top["g"].to_numpy()
        # The hidden game must be one the site can recommend.
        can_hide = np.flatnonzero((top["x"].to_numpy() >= HELD_MIN_RATING) & eligible[games])
        if can_hide.size == 0:
            continue
        h = rng.choice(can_hide)
        cases.append((games[h], np.delete(games, h), grp["g"].to_numpy()))
    return cases


def evaluate(score_fn, cases, n_games, popularity, eligible):
    hits10 = hits30 = 0
    niche_cut = np.quantile(popularity, 0.9)  # "niche" = hidden game not in the 10% most-rated
    niche_n = niche_hits = 0
    rec_pop, seen = [], np.zeros(n_games, dtype=bool)
    for held, profile, rated in cases:
        s = score_fn(profile).astype(np.float64)
        hidden_score = s[held]
        s[~eligible] = -np.inf  # the site only recommends eligible games
        s[rated] = -np.inf
        s[held] = hidden_score  # the hidden game stays a candidate
        top30 = np.argpartition(-s, 30)[:30]
        top30 = top30[np.argsort(-s[top30])]
        hits10 += held in top30[:10]
        hits30 += held in top30
        if popularity[held] < niche_cut:
            niche_n += 1
            niche_hits += held in top30[:10]
        rec_pop.extend(popularity[top30[:10]])
        seen[top30[:10]] = True
    n = len(cases)
    return {
        "hit@10": round(hits10 / n, 4),
        "hit@30": round(hits30 / n, 4),
        "hit@10_niche": round(niche_hits / max(niche_n, 1), 4),
        "niche_cases": niche_n,
        "median_num_ratings_of_recs": int(np.median(rec_pop)),
        "catalog_coverage_top10": round(seen[eligible].mean(), 4),
    }


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--test-frac", type=float, default=0.02)
    ap.add_argument("--max-test-users", type=int, default=3000)
    ap.add_argument("--seed", type=int, default=7)
    args = ap.parse_args()
    rng = np.random.default_rng(args.seed)

    games = pd.read_parquet(PROCESSED / "games.parquet", columns=["id", "num_ratings", "bayes_rating"])
    r = load_ratings(games["id"].to_numpy())
    n_games = len(games)

    per_user = np.bincount(r.user_idx, minlength=r.n_users)
    candidates = np.flatnonzero(per_user >= 20)
    n_test = min(args.max_test_users, int(len(candidates) * args.test_frac))
    test_users = rng.choice(candidates, size=n_test, replace=False)
    is_test = np.zeros(r.n_users, dtype=bool)
    is_test[test_users] = True
    train = subset_users(r, ~is_test)
    eligible = games["num_ratings"].to_numpy() >= NEIGHBOR_MIN_RATINGS
    cases = build_cases(r, test_users, rng, eligible)
    print(f"test users: {n_test}, usable cases: {len(cases)}")

    w = 1.0 / np.sqrt(np.arange(1, LIST_SIZE))  # ranks 1..9
    popularity = games["num_ratings"].to_numpy()
    results = {}
    for method in ("A", "B"):
        sim, common = similarity(train, method)
        S = dense_from_topk(top_k(sim, common, TOP_K, eligible), n_games)
        del sim, common
        results[f"CF method {method}"] = evaluate(
            lambda p, S=S: w[: len(p)] @ S[p], cases, n_games, popularity, eligible
        )
    pop_score = np.log(popularity.astype(float))
    results["baseline: most rated"] = evaluate(lambda p: pop_score, cases, n_games, popularity, eligible)
    bayes = games["bayes_rating"].to_numpy()
    results["baseline: best bayes rating"] = evaluate(lambda p: bayes, cases, n_games, popularity, eligible)

    out = pd.DataFrame(results).T
    print(out.to_string())
    out.to_csv(PROCESSED / "eval_cf.csv")


if __name__ == "__main__":
    main()
