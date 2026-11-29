"""Friend-testing report from the anonymous feedback tables (PLAN.md section 12).

Metrics, overall and per weight variant:
  * would_play share: answers that are "would play" / all answers
  * novelty: answers about games the tester did NOT know / all answers
  * known-and-loved share: "know and love" / answers about known games
  * top-5 diversity: 1 - mean pairwise Jaccard of mechanics among the first 5 shown (per results list)
  * genre over-reliance: share of the first 5 shown that have the list's most common category,
    and the would_play share for same-genre vs other recommendations
Small samples: treat every number as a direction, not a finding.

Run from the repo root:  pipeline/.venv/bin/python pipeline/analyze_feedback.py
Writes data/processed/feedback_report.csv.
"""

from __future__ import annotations

from collections import Counter
from itertools import combinations
from pathlib import Path

import pandas as pd
import psycopg
from dotenv import dotenv_values

ROOT = Path(__file__).resolve().parent.parent
PROCESSED = ROOT / "data" / "processed"


def main_category(likes: list[int], cats: dict[int, list[str]]) -> str | None:
    c = Counter(x for g in likes for x in cats.get(g, []))
    if not c:
        return None
    best, n = sorted(c.items(), key=lambda kv: (-kv[1], kv[0]))[0]
    return best if n >= 2 else None


def jaccard(a: list[str], b: list[str]) -> float:
    A, B = set(a), set(b)
    return len(A & B) / len(A | B) if A | B else 0.0


def main() -> None:
    url = dotenv_values(ROOT / ".env.local")["DATABASE_URL_UNPOOLED"]
    with psycopg.connect(url) as conn, conn.cursor() as cur:
        cur.execute("SELECT session_id, variant, likes, shown FROM feedback_sessions")
        sessions = pd.DataFrame(cur.fetchall(), columns=["session_id", "variant", "likes", "shown"])
        cur.execute("SELECT session_id, recommended_game_id, position, response FROM feedback")
        fb = pd.DataFrame(cur.fetchall(), columns=["session_id", "game_id", "position", "response"])
    if fb.empty:
        print("No feedback yet. Ask testers to use the buttons on the results page.")
        return

    games = pd.read_parquet(PROCESSED / "games.parquet", columns=["id", "mechanics", "categories"])
    mechs = dict(zip(games["id"], games["mechanics"].map(list)))
    cats = dict(zip(games["id"], games["categories"].map(list)))

    sessions["main_cat"] = sessions["likes"].map(lambda l: main_category(list(l), cats))
    sessions["top5"] = sessions["shown"].map(lambda s: list(s)[:5])
    sessions["diversity"] = sessions["top5"].map(
        lambda t: 1 - sum(jaccard(mechs.get(a, []), mechs.get(b, [])) for a, b in combinations(t, 2)) / max(len(t) * (len(t) - 1) / 2, 1)
    )
    sessions["same_genre_top5"] = sessions.apply(
        lambda r: (sum(r.main_cat in cats.get(g, []) for g in r.top5) / len(r.top5)) if r.main_cat and r.top5 else None, axis=1
    )

    df = fb.merge(sessions[["session_id", "variant", "main_cat"]], on="session_id")
    df["known"] = df["response"].isin(["know_and_love", "know_and_dislike"])
    df["same_genre"] = df.apply(lambda r: bool(r.main_cat) and r.main_cat in cats.get(r.game_id, []), axis=1)

    def summary(d: pd.DataFrame, s: pd.DataFrame) -> dict:
        known = d[d["known"]]
        sg, og = d[d["same_genre"]], d[~d["same_genre"]]
        rate = lambda x: round((x["response"] == "would_play").mean(), 3) if len(x) else None
        return {
            "results lists with feedback": d["session_id"].nunique(),
            "answers": len(d),
            "would_play share": rate(d),
            "novelty (unknown games)": round(1 - d["known"].mean(), 3),
            "known-and-loved share": round((known["response"] == "know_and_love").mean(), 3) if len(known) else None,
            "top-5 diversity": round(s["diversity"].mean(), 3),
            "same-genre share of top 5": round(s["same_genre_top5"].dropna().mean(), 3) if s["same_genre_top5"].notna().any() else None,
            "would_play: same-genre recs": rate(sg),
            "would_play: other recs": rate(og),
            "answers at positions 1-5": int((d["position"] <= 5).sum()),
        }

    used = sessions[sessions["session_id"].isin(fb["session_id"])]
    rows = {"ALL": summary(df, used)}
    for v, d in df.groupby("variant"):
        rows[v] = summary(d, used[used["variant"] == v])
    report = pd.DataFrame(rows).T
    print(report.to_string())
    print("\nResponse counts:\n" + df["response"].value_counts().to_string())
    report.to_csv(PROCESSED / "feedback_report.csv")
    print(f"\nwrote {PROCESSED / 'feedback_report.csv'}")


if __name__ == "__main__":
    main()
