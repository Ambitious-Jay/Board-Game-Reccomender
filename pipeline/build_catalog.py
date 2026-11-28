"""Build the game catalog from the Kaggle BGG snapshot (threnjen, 2022-01-17).

Reads data/raw/{games,mechanics,themes,subcategories}.csv and writes
data/processed/games.parquet (one row per catalog game) plus
data/processed/excluded_bundles.csv (bundles removed, for owner review).

Run from the repo root:  pipeline/.venv/bin/python pipeline/build_catalog.py
"""

from __future__ import annotations

import argparse
import json
import math
import re
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw"
OUT = ROOT / "data" / "processed"
FEATURE_MAPS = ROOT / "lib" / "recommend" / "featureMaps.json"

UNRANKED = 21926  # sentinel value in Rank:* columns meaning "not ranked" (checked in data)
# 0 = every ranked base game (owner decision 2026-11-28: search all games; the engine only
# recommends games with enough ratings, see WEIGHTS.minRatingsToRecommend in weights.ts).
CATALOG_SIZE = 0

# Bundles / compilations / "game + expansion" editions. Name-based because the data has no type column.
BUNDLE_PATTERN = re.compile(
    # "trilogy" was removed: it matched single themed editions (Monopoly/Risk/Stratego "... Trilogy Edition").
    r"big box|compendium|anthology|\bcollection\b|expansion|\bbundle\b|\bdeluxe set\b",
    re.IGNORECASE,
)
# Owner-reviewed overrides. Add BGG ids here after reading excluded_bundles.csv.
# Matched the pattern but are real standalone games (reviewed 2026-11-28).
FORCE_KEEP: set[int] = {
    131111,  # Codex: Card-Time Strategy – Deluxe Set (the full base game)
    31552,   # Wings of War: Deluxe Set
    42306,   # Wings of War: WW2 Deluxe set
    8107,    # Risk: The Lord of the Rings Trilogy Edition (themed Risk, one game)
    22551,   # Risk: Star Wars – Original Trilogy Edition (themed Risk, one game)
    251349,  # Miskatonic University: The Restricted Collection (standalone card game)
}
# Compilations the pattern missed (reviewed 2026-11-28).
FORCE_DROP: set[int] = {
    293959,  # Men of Iron Battles Tri-pack (three games in one box)
    236239,  # Battles of the American Revolution Tri-pack (three games)
    # BGG placeholder listings, not games (found 2026-11-28 in engine demo).
    23953,   # Outside the Scope of BGG
    18291,   # Unpublished Prototype
    21804,   # Traditional Card Games
    # Non-game listings found when the catalog grew to all ranked games (2026-11-28).
    5985,    # Miscellaneous Game Accessory
    18785,   # Miscellaneous Game Magazine
    22427,   # Miscellaneous Game Book
    18472,   # The Complete Wargames Handbook (book)
    18342,   # The Best of Board Wargaming (book)
    10971,   # Board and Table Games from Many Civilizations (book)
    17821,   # Connection Games (book)
}

# The 8 BGG domains are Cat:* columns in games.csv. Display names below.
DOMAINS = {
    "Cat:Strategy": "Strategy",
    "Cat:Thematic": "Thematic",
    "Cat:War": "War",
    "Cat:Family": "Family",
    "Cat:Abstract": "Abstract",
    "Cat:Party": "Party",
    "Cat:Childrens": "Children's",
    # VERIFY: the dataset doc says "Card Games", but BGG's "cgs" rank is "Customizable Games".
    "Cat:CGS": "Customizable",
}

# themes.csv has some names cut short by the scraper. Map raw column -> corrected display name.
# Names marked VERIFY are my best guess at the original BGG family name.
THEME_NAME_FIXES = {
    "Theme_Mystery / Cri": "Mystery / Crime",
    "Theme_Sieg": "Siege",
    "Theme_Polic": "Police",
    "Theme_Natur": "Nature",
    "Theme_Love / Romanc": "Love / Romance",
    "Theme_Mech Warfar": "Mech Warfare",
    "Theme_Oil / Gas / Petroleu": "Oil / Gas / Petroleum",
    "Theme_Climate Chang": "Climate Change",
    "Theme_Scienc": "Science",
    "Theme_Trash / Garbag": "Trash / Garbage",
    "Theme_Hanseatic Leagu": "Hanseatic League",
    "Theme_Cannibals / Cannibalis": "Cannibals / Cannibalism",
    "Theme_Templ": "Temples",  # VERIFY
    "Theme_My Best Lif": "My Best Life",  # VERIFY
    "Theme_Journalis": "Journalism",
    "Theme_Mail / Stamps / The Post Offic": "Mail / Stamps / The Post Office",
    "Theme_Rubik's Cub": "Rubik's Cube",
    "Theme_Perfu": "Perfume",
    "Theme_Tiki Cultur": "Tiki Culture",
    "Theme_Video Game Theme: Doo": "Video Game Theme: Doom",
    "Theme_Battle Royal": "Battle Royale",
}


def theme_display_name(col: str) -> str:
    if col in THEME_NAME_FIXES:
        return THEME_NAME_FIXES[col]
    return col.removeprefix("Theme_")


def labels_per_game(df: pd.DataFrame, rename: dict[str, str] | None = None) -> pd.Series:
    """Turn a BGGId + 0/1 flag table into a Series BGGId -> sorted list of label names."""
    cols = [c for c in df.columns if c != "BGGId"]
    flags = df.set_index("BGGId")[cols].astype(bool)
    names = np.array([rename.get(c, c) if rename else c for c in cols], dtype=object)
    return pd.Series(
        [sorted(names[row].tolist()) for row in flags.to_numpy()], index=flags.index
    )


def sigmoid(x: float) -> float:
    return 1.0 / (1.0 + math.exp(-x))


def compute_trait(row: pd.Series, spec: dict) -> float:
    total = spec["bias"]
    for kind in ("mechanics", "categories", "domains"):
        weights = spec.get(kind, {})
        total += sum(weights.get(label, 0.0) for label in row[kind])
    for rule in spec.get("rules", []):
        value = row[rule["field"]]
        if value is None or pd.isna(value):
            continue
        if rule["op"] == ">=" and value >= rule["value"]:
            total += rule["weight"]
        elif rule["op"] == "<=" and value <= rule["value"]:
            total += rule["weight"]
    return round(sigmoid(total), 4)


def check_feature_map_labels(spec_all: dict, mechanics: set, categories: set, domains: set) -> None:
    """Fail loudly if featureMaps.json names a label that does not exist in the data."""
    known = {"mechanics": mechanics, "categories": categories, "domains": domains}
    bad = []
    for trait, spec in spec_all.items():
        for kind, names in known.items():
            for label in spec.get(kind, {}):
                if label not in names:
                    bad.append(f"{trait}.{kind}: {label!r}")
    if bad:
        raise SystemExit("featureMaps.json uses labels not in the data:\n  " + "\n  ".join(bad))


SERIES_MIN_SHARE = 0.5  # ASSUMPTION: share of members whose name contains the family's key word


def family_key_word(family: str) -> str:
    """'Ticket to Ride (Official)' -> 'ticket'; 'Exit – The Gam' -> 'exit'; 'Carcassonn' -> 'carcassonn'."""
    head = re.split(r"\(|–|-|/|:", family, maxsplit=1)[0].strip().lower()
    words = [w for w in re.findall(r"[\w!']+", head) if w not in {"the", "a", "an"}]
    return words[0] if words else ""


def series_families(g: pd.DataFrame) -> dict[str, bool]:
    """Decide which values of the Family column are game SERIES (Pandemic, Codenames) and which are
    publisher lines or collections (e.g. 'Two-player games (Kosmos)', 'Alea Big Box').
    The scraped data keeps one family per game and cuts some names short, so match on the key word
    as a name prefix-of-word: a series if >= SERIES_MIN_SHARE of members (whole dataset) contain it."""
    result = {}
    for fam, names in g.dropna(subset=["Family"]).groupby("Family")["Name"]:
        key = family_key_word(fam)
        if len(key) < 3 or len(names) < 2:
            result[fam] = False
            continue
        pattern = re.compile(r"\b" + re.escape(key), re.IGNORECASE)
        share = names.map(lambda n: bool(pattern.search(n))).mean()
        result[fam] = share >= SERIES_MIN_SHARE
    return result


def zero_to_null(s: pd.Series) -> pd.Series:
    return s.where(s > 0).astype("Int64")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--size", type=int, default=CATALOG_SIZE)
    args = ap.parse_args()

    g = pd.read_csv(RAW / "games.csv")
    mech = pd.read_csv(RAW / "mechanics.csv")
    themes = pd.read_csv(RAW / "themes.csv")
    subcats = pd.read_csv(RAW / "subcategories.csv")

    # 1. Base games only: the dataset has only games with a BGG "boardgame" rank or the unranked
    #    sentinel. Drop unranked games, then drop bundles by name (+ owner overrides).
    ranked = g[g["Rank:boardgame"] < UNRANKED].copy()
    is_bundle = ranked["Name"].str.contains(BUNDLE_PATTERN) | ranked["BGGId"].isin(FORCE_DROP)
    is_bundle &= ~ranked["BGGId"].isin(FORCE_KEEP)
    bundles = ranked[is_bundle].sort_values("Rank:boardgame")
    base = ranked[~is_bundle]

    # 2. Top N by rank (all if --size 0).
    cat = base.sort_values("Rank:boardgame")
    cat = (cat.head(args.size) if args.size > 0 else cat).copy()
    cutoff_rank = int(cat["Rank:boardgame"].max())
    bundles_near = bundles[bundles["Rank:boardgame"] <= cutoff_rank]
    OUT.mkdir(parents=True, exist_ok=True)
    bundles_near[["BGGId", "Name", "YearPublished", "Rank:boardgame"]].to_csv(
        OUT / "excluded_bundles.csv", index=False
    )

    # 3. Labels.
    theme_rename = {c: theme_display_name(c) for c in themes.columns if c != "BGGId"}
    mech_lists = labels_per_game(mech)
    theme_lists = labels_per_game(themes, theme_rename)
    subcat_lists = labels_per_game(subcats)
    domain_flags = g.set_index("BGGId")[list(DOMAINS)].astype(bool)
    domain_names = np.array(list(DOMAINS.values()), dtype=object)
    domain_lists = pd.Series(
        [domain_names[r].tolist() for r in domain_flags.to_numpy()], index=domain_flags.index
    )

    is_series = series_families(g)
    ids = cat["BGGId"]
    out = pd.DataFrame(
        {
            "id": ids.astype(int).to_numpy(),
            "name": cat["Name"].str.strip().to_numpy(),
            # Year 0 means "unknown" in this data (Carrom, Riichi Mahjong, ...); negative years are real (Go, Backgammon).
            "year": cat["YearPublished"].where(cat["YearPublished"] != 0).astype("Int64").to_numpy(),
            "min_players": zero_to_null(cat["MinPlayers"]).to_numpy(),
            "max_players": zero_to_null(cat["MaxPlayers"]).to_numpy(),
            # MfgPlaytime == ComMaxPlaytime in every row (checked), so use Com* for both ends.
            "min_playtime": zero_to_null(cat["ComMinPlaytime"]).to_numpy(),
            "max_playtime": zero_to_null(cat["ComMaxPlaytime"]).to_numpy(),
            "weight": cat["GameWeight"].where(cat["GameWeight"] > 0).round(4).to_numpy(),
            "avg_rating": cat["AvgRating"].round(4).to_numpy(),
            "bayes_rating": cat["BayesAvgRating"].round(4).to_numpy(),
            "num_ratings": cat["NumUserRatings"].astype(int).to_numpy(),
            "rank": cat["Rank:boardgame"].astype(int).to_numpy(),
            "mechanics": mech_lists.reindex(ids).to_numpy(),
            "categories": [
                sorted(set(a) | set(b))
                for a, b in zip(theme_lists.reindex(ids), subcat_lists.reindex(ids))
            ],
            "domains": domain_lists.reindex(ids).to_numpy(),
            "image_url": cat["ImagePath"].where(cat["ImagePath"].notna(), None).to_numpy(),
            # Only game series (see series_families); publisher lines become NULL.
            "family": cat["Family"].map(lambda f: f if isinstance(f, str) and is_series.get(f) else None).to_numpy(),
        }
    )
    # A min above the max is a data error; swap so ranges are valid.
    for lo, hi in (("min_players", "max_players"), ("min_playtime", "max_playtime")):
        bad = out[lo].notna() & out[hi].notna() & (out[lo] > out[hi])
        out.loc[bad, [lo, hi]] = out.loc[bad, [hi, lo]].to_numpy()
        if bad.any():
            print(f"swapped {lo}/{hi} for {int(bad.sum())} games")

    # 4. Derived traits from featureMaps.json.
    spec_all = json.loads(FEATURE_MAPS.read_text())["traits"]
    check_feature_map_labels(
        spec_all,
        mechanics={c for c in mech.columns if c != "BGGId"},
        categories=set(theme_rename.values()) | {c for c in subcats.columns if c != "BGGId"},
        domains=set(DOMAINS.values()),
    )
    for trait, spec in spec_all.items():
        out[trait] = out.apply(compute_trait, axis=1, spec=spec)

    out.to_parquet(OUT / "games.parquet", index=False)

    print(f"ranked games: {len(ranked)}, bundles matched: {len(bundles)}, catalog: {len(out)}")
    print(f"catalog rank range: 1..{cutoff_rank}")
    fams = cat["Family"].dropna()
    kept, dropped = sorted({f for f in fams if is_series.get(f)}), sorted({f for f in fams if not is_series.get(f)})
    print(f"families in catalog: {len(kept)} series kept ({int(out['family'].notna().sum())} games), "
          f"{len(dropped)} publisher lines / collections set to NULL")
    pd.DataFrame({"family": kept + dropped, "series": [True] * len(kept) + [False] * len(dropped)}).to_csv(
        OUT / "families.csv", index=False)
    print(f"bundles excluded inside that range ({len(bundles_near)}), see data/processed/excluded_bundles.csv:")
    for _, r in bundles_near.iterrows():
        print(f"  {r['BGGId']:>7}  rank {r['Rank:boardgame']:>5}  {r['Name']}")


if __name__ == "__main__":
    main()
