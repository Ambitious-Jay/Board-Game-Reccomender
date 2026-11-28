-- Catalog tables (Tier 0). Loaded by pipeline/seed.py; safe to run more than once.
-- Account tables (saved_games, survey_answers, dismissals, feedback) come in Tier 2.
-- Changes from PLAN.md section 6: added `domains`, dropped `thumb_url` (the dataset has only one
-- image size), added `dataset_meta` and `family`.

CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE TABLE IF NOT EXISTS games (
  id            integer PRIMARY KEY,          -- BGG id
  name          text    NOT NULL,
  year          integer,
  min_players   integer,
  max_players   integer,
  min_playtime  integer,                      -- minutes
  max_playtime  integer,                      -- minutes
  weight        real,                         -- BGG complexity 1-5, NULL if unknown
  avg_rating    real,
  bayes_rating  real,
  num_ratings   integer NOT NULL,
  rank          integer NOT NULL,
  mechanics     text[]  NOT NULL DEFAULT '{}',
  categories    text[]  NOT NULL DEFAULT '{}', -- themes + subcategories
  domains       text[]  NOT NULL DEFAULT '{}', -- 8 broad BGG domains (Strategy, Party, ...)
  image_url     text,
  trait_coop    real    NOT NULL,             -- 0 = competitive, 1 = cooperative
  trait_luck    real    NOT NULL,
  trait_social  real    NOT NULL
);

-- Added 2026-11-28: game series key (e.g. 'Pandemic'), NULL for games not in a series.
ALTER TABLE games ADD COLUMN IF NOT EXISTS family text;

CREATE INDEX IF NOT EXISTS games_name_trgm ON games USING gin (name gin_trgm_ops);

CREATE TABLE IF NOT EXISTS cf_neighbors (
  game_id      integer  NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  neighbor_id  integer  NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  sim          real     NOT NULL,
  n_common     integer  NOT NULL,
  PRIMARY KEY (game_id, neighbor_id)
);

CREATE TABLE IF NOT EXISTS dataset_meta (
  key    text PRIMARY KEY,
  value  text NOT NULL
);
