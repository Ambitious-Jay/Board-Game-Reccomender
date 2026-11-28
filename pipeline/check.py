"""Sanity checks against the seeded Neon database (PLAN.md section 5.2 step 8).

Exits with code 1 if a hard check fails. Prints spot checks for the owner to read.
Run from the repo root:  pipeline/.venv/bin/python pipeline/check.py
"""

from __future__ import annotations

import sys
from pathlib import Path

import psycopg
from dotenv import dotenv_values

ROOT = Path(__file__).resolve().parent.parent

SPOT_CHECK = [  # (BGG id, name) checked in the raw data on 2026-11-28
    (13, "Catan"), (30549, "Pandemic"), (266192, "Wingspan"), (174430, "Gloomhaven"),
    (9209, "Ticket to Ride"), (178900, "Codenames"), (230802, "Azul"), (167791, "Terraforming Mars"),
    (68448, "7 Wonders"), (148228, "Splendor"), (822, "Carcassonne"), (36218, "Dominion"),
    (224517, "Brass: Birmingham"), (162886, "Spirit Island"), (237182, "Root"), (169786, "Scythe"),
    (31260, "Agricola"), (39856, "Dixit"), (128882, "The Resistance: Avalon"), (199792, "Everdell"),
]
NEIGHBOR_GAMES = [13, 30549, 174430, 230802, 178900]
SEARCH_TERMS = ["catan", "pandem", "ticket", "wingspn"]


def main() -> None:
    url = dotenv_values(ROOT / ".env.local")["DATABASE_URL"]  # pooled, like the app
    failures: list[str] = []

    def hard(ok: bool, msg: str) -> None:
        print(("PASS " if ok else "FAIL ") + msg)
        if not ok:
            failures.append(msg)

    with psycopg.connect(url, connect_timeout=30) as conn, conn.cursor() as cur:
        cur.execute("SELECT count(*), count(*) FILTER (WHERE name IS NULL OR name = ''), "
                    "count(*) FILTER (WHERE image_url IS NULL), count(*) FILTER (WHERE weight IS NULL), "
                    "count(*) FILTER (WHERE cardinality(mechanics) = 0) FROM games")
        n, null_names, no_img, no_weight, no_mech = cur.fetchone()
        hard(n > 20000, f"games row count = {n}")
        hard(null_names == 0, f"games with empty name = {null_names}")
        print(f"INFO games without image={no_img}, without weight={no_weight}, without mechanics={no_mech}")
        cur.execute("SELECT count(*) FILTER (WHERE family IS NOT NULL), count(DISTINCT family) FROM games")
        n_fam, d_fam = cur.fetchone()
        hard(n_fam > 1000, f"games in a series family = {n_fam} ({d_fam} families)")
        cur.execute("SELECT count(*) FROM games WHERE family = 'Pandemic'")
        hard(cur.fetchone()[0] >= 5, "Pandemic series is grouped")

        cur.execute("SELECT count(*), count(DISTINCT game_id), min(sim), max(sim) FROM cf_neighbors")
        nn, ng, smin, smax = cur.fetchone()
        hard(nn > 500000 and ng > 20000, f"cf_neighbors rows = {nn}, games with neighbors = {ng}")
        import re
        from cf_lib import NEIGHBOR_MIN_RATINGS
        ts = (ROOT / "lib" / "recommend" / "weights.ts").read_text()
        m = re.search(r"minRatingsToRecommend:\s*(\d+)", ts)
        hard(m is not None and int(m.group(1)) == NEIGHBOR_MIN_RATINGS,
             f"weights.ts minRatingsToRecommend ({m and m.group(1)}) == cf_lib NEIGHBOR_MIN_RATINGS ({NEIGHBOR_MIN_RATINGS})")
        cur.execute("SELECT count(*) FROM cf_neighbors n JOIN games g ON g.id = n.neighbor_id WHERE g.num_ratings < %s",
                    (NEIGHBOR_MIN_RATINGS,))
        hard(cur.fetchone()[0] == 0, "every neighbor has enough ratings to be recommended")
        cur.execute("SELECT count(*) FROM games WHERE num_ratings >= %s", (NEIGHBOR_MIN_RATINGS,))
        print(f"INFO recommendable games: {cur.fetchone()[0]}")
        hard(smin > 0 and smax <= 1, f"neighbor sim range = {smin:.4f}..{smax:.4f}")
        cur.execute("SELECT count(*) FROM cf_neighbors WHERE game_id = neighbor_id")
        hard(cur.fetchone()[0] == 0, "no game is its own neighbor")

        cur.execute("SELECT min(trait_coop), max(trait_coop), min(trait_luck), max(trait_luck), "
                    "min(trait_social), max(trait_social) FROM games")
        t = cur.fetchone()
        hard(all(0 <= x <= 1 for x in t), f"traits within 0..1: {[round(x, 3) for x in t]}")

        ids = [i for i, _ in SPOT_CHECK]
        cur.execute("SELECT id, name, year, rank, weight, min_players, max_players, max_playtime, "
                    "trait_coop, trait_luck, trait_social, domains FROM games WHERE id = ANY(%s)", (ids,))
        found = {r[0]: r for r in cur.fetchall()}
        hard(len(found) == len(ids), f"spot-check games present: {len(found)}/{len(ids)}")
        print("\nSpot check (rank, weight, players, max min, coop/luck/social, domains):")
        for gid, expected in SPOT_CHECK:
            r = found.get(gid)
            if r is None:
                print(f"  MISSING {expected}")
                continue
            hard(r[1] == expected, f"id {gid} name is {r[1]!r}") if r[1] != expected else None
            print(f"  {r[1]:24} #{r[3]:<5} w={r[4]:.2f} {r[5]}-{r[6]}p {r[7]}min "
                  f"coop={r[8]:.2f} luck={r[9]:.2f} social={r[10]:.2f} {r[11]}")

        print("\nAutocomplete test (pg_trgm similarity, top 3):")
        for term in SEARCH_TERMS:
            cur.execute("SELECT name, year FROM games WHERE name %% %s OR name ILIKE %s "
                        "ORDER BY similarity(name, %s) DESC, num_ratings DESC LIMIT 3",
                        (term, f"%{term}%", term))
            print(f"  {term!r:12} -> {cur.fetchall()}")

        print("\nTop CF neighbors:")
        for gid in NEIGHBOR_GAMES:
            cur.execute("SELECT g.name FROM cf_neighbors n JOIN games g ON g.id = n.neighbor_id "
                        "WHERE n.game_id = %s ORDER BY n.sim DESC LIMIT 6", (gid,))
            names = [r[0] for r in cur.fetchall()]
            print(f"  {found[gid][1]:12} -> {'; '.join(names)}")

        cur.execute("SELECT key, value FROM dataset_meta ORDER BY key")
        print("\ndataset_meta:", dict(cur.fetchall()))

    if failures:
        print(f"\n{len(failures)} check(s) FAILED")
        sys.exit(1)
    print("\nAll hard checks passed.")


if __name__ == "__main__":
    main()
