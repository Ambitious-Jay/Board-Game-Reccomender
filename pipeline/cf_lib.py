"""Item-item collaborative filtering helpers shared by build_cf.py and eval_cf.py.

Two similarity methods (owner chose B as the default on 2026-11-28):
  A: "liked" = rating >= LIKE_THRESHOLD, cosine on the binary user-by-game matrix.
  B: adjusted cosine: subtract each user's mean rating, cosine on the centered matrix.
Both apply shrinkage  sim * n / (n + SHRINK)  where n = number of users who rated both games
(for A: who liked both), require n >= MIN_COMMON, keep only positive similarities,
and keep the top TOP_K neighbors for each game.
"""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

import numpy as np
import pandas as pd
import scipy.sparse as sp

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw"
PROCESSED = ROOT / "data" / "processed"

# ASSUMPTION: starting values, tune with eval_cf.py.
MIN_USER_RATINGS = 10   # users with fewer catalog ratings are dropped (noisy mean)
LIKE_THRESHOLD = 7.0    # method A only
SHRINK = 50.0
MIN_COMMON = 20
TOP_K = 50
# Only games with at least this many ratings can be NEIGHBORS (i.e. can be recommended via CF).
# Every catalog game still gets a neighbor list, so a niche favorite still adds CF signal.
# Keep this equal to WEIGHTS.minRatingsToRecommend in lib/recommend/weights.ts (check.py verifies it).
NEIGHBOR_MIN_RATINGS = 100


@dataclass
class Ratings:
    game_ids: np.ndarray      # catalog BGG ids, index = matrix row
    user_idx: np.ndarray      # per rating
    game_idx: np.ndarray      # per rating
    rating: np.ndarray        # per rating (float32)
    n_users: int


def load_ratings(catalog_ids: np.ndarray) -> Ratings:
    """Load user_ratings.csv, keep catalog games, drop null users and duplicate pairs."""
    df = pd.read_csv(
        RAW / "user_ratings.csv",
        dtype={"BGGId": "int32", "Rating": "float32", "Username": "string"},
        engine="pyarrow",
    )
    df = df[df["Username"].notna() & df["BGGId"].isin(catalog_ids)]
    # 32,687 (user, game) pairs occur twice in the raw file: average them.
    df = df.groupby(["Username", "BGGId"], as_index=False, sort=False)["Rating"].mean()
    counts = df.groupby("Username")["BGGId"].transform("size")
    df = df[counts >= MIN_USER_RATINGS]

    game_pos = pd.Series(np.arange(len(catalog_ids)), index=catalog_ids)
    user_idx, _ = pd.factorize(df["Username"])
    return Ratings(
        game_ids=catalog_ids,
        user_idx=user_idx.astype(np.int32),
        game_idx=game_pos.reindex(df["BGGId"].to_numpy()).to_numpy().astype(np.int32),
        rating=df["Rating"].to_numpy(np.float32),
        n_users=int(user_idx.max()) + 1,
    )


def subset_users(r: Ratings, keep_user: np.ndarray) -> Ratings:
    """Keep only ratings from users where keep_user[user] is True (user ids are not renumbered)."""
    m = keep_user[r.user_idx]
    return Ratings(r.game_ids, r.user_idx[m], r.game_idx[m], r.rating[m], r.n_users)


def similarity(r: Ratings, method: str, chunk: int = 500) -> tuple[np.ndarray, np.ndarray]:
    """Return dense (n_games x n_games) shrunk similarity and co-rater counts. Diagonal is 0."""
    n_games = len(r.game_ids)
    if method == "A":
        liked = r.rating >= LIKE_THRESHOLD
        rows, cols = r.game_idx[liked], r.user_idx[liked]
        vals = np.ones(rows.size, dtype=np.float32)
        bin_rows, bin_cols = rows, cols
    elif method == "B":
        user_sum = np.bincount(r.user_idx, weights=r.rating, minlength=r.n_users)
        user_cnt = np.bincount(r.user_idx, minlength=r.n_users)
        user_mean = (user_sum / np.maximum(user_cnt, 1)).astype(np.float32)
        rows, cols = r.game_idx, r.user_idx
        vals = r.rating - user_mean[r.user_idx]
        bin_rows, bin_cols = r.game_idx, r.user_idx
    else:
        raise ValueError(method)

    X = sp.csr_matrix((vals, (rows, cols)), shape=(n_games, r.n_users), dtype=np.float32)
    norms = np.sqrt(np.asarray(X.multiply(X).sum(axis=1)).ravel())
    Xn = sp.diags(1.0 / np.maximum(norms, 1e-9)).astype(np.float32) @ X
    B = sp.csr_matrix(
        (np.ones(bin_rows.size, dtype=np.float32), (bin_rows, bin_cols)),
        shape=(n_games, r.n_users),
    )
    XnT, BT = Xn.T.tocsc(), B.T.tocsc()

    sim = np.zeros((n_games, n_games), dtype=np.float32)
    common = np.zeros((n_games, n_games), dtype=np.int32)
    for start in range(0, n_games, chunk):
        stop = min(start + chunk, n_games)
        sim[start:stop] = (Xn[start:stop] @ XnT).toarray()
        common[start:stop] = (B[start:stop] @ BT).toarray().astype(np.int32)

    sim *= common / (common + SHRINK)
    sim[common < MIN_COMMON] = 0.0
    sim[sim < 0] = 0.0
    np.fill_diagonal(sim, 0.0)
    return sim, common


def top_k(sim: np.ndarray, common: np.ndarray, k: int = TOP_K, eligible: np.ndarray | None = None) -> pd.DataFrame:
    """Top-k positive neighbors for each row as a long table (row index space).
    eligible: optional bool mask over columns; only those games can be neighbors."""
    if eligible is not None:
        sim = np.where(eligible[None, :], sim, 0.0).astype(np.float32)
    idx = np.argpartition(-sim, kth=k, axis=1)[:, :k]
    rows = np.repeat(np.arange(sim.shape[0]), k)
    cols = idx.ravel()
    s = sim[rows, cols]
    keep = s > 0
    return pd.DataFrame(
        {"game_idx": rows[keep], "neighbor_idx": cols[keep], "sim": s[keep],
         "n_common": common[rows[keep], cols[keep]]}
    )


def dense_from_topk(nb: pd.DataFrame, n_games: int) -> np.ndarray:
    """Rebuild a dense matrix that holds only the stored top-k values (what the app will see)."""
    m = np.zeros((n_games, n_games), dtype=np.float32)
    m[nb["game_idx"].to_numpy(), nb["neighbor_idx"].to_numpy()] = nb["sim"].to_numpy()
    return m
