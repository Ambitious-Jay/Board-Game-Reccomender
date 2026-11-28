"""Export the processed catalog + CF neighbors as JSON for offline engine runs (scripts/demo-recommend.ts).

Writes data/processed/engine_fixture.json (gitignored; contains BGG-derived data, do not commit).
Run from the repo root:  pipeline/.venv/bin/python pipeline/export_fixture.py
"""

import json
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parent.parent
P = ROOT / "data" / "processed"


def none_if_na(v):
    return None if pd.isna(v) else v


def main() -> None:
    g = pd.read_parquet(P / "games.parquet")
    nb = pd.read_parquet(P / "cf_neighbors.parquet")
    games = []
    for r in g.itertuples(index=False):
        num = lambda v: None if pd.isna(v) else (int(v) if float(v).is_integer() else float(v))
        games.append({
            "id": int(r.id), "name": r.name, "year": num(r.year),
            "minPlayers": num(r.min_players), "maxPlayers": num(r.max_players),
            "minPlaytime": num(r.min_playtime), "maxPlaytime": num(r.max_playtime),
            "weight": none_if_na(r.weight), "bayesRating": none_if_na(r.bayes_rating),
            "numRatings": int(r.num_ratings), "rank": int(r.rank),
            "mechanics": list(r.mechanics), "categories": list(r.categories), "domains": list(r.domains),
            "imageUrl": none_if_na(r.image_url), "family": none_if_na(r.family),
            "traitCoop": float(r.trait_coop), "traitLuck": float(r.trait_luck), "traitSocial": float(r.trait_social),
        })
    edges = [[int(a), int(b), round(float(s), 5)] for a, b, s in nb[["game_id", "neighbor_id", "sim"]].itertuples(index=False)]
    (P / "engine_fixture.json").write_text(json.dumps({"games": games, "edges": edges}))
    print(f"wrote {len(games)} games, {len(edges)} edges")


if __name__ == "__main__":
    main()
