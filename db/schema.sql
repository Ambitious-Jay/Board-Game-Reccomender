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

-- ---------------------------------------------------------------------------------------------
-- Account data (Tier 2). Users live in Neon Auth's managed table neon_auth."user" (id uuid).
-- Deleting a user cascades to every row below (PLAN.md section 6: all user-owned rows cascade).
-- Games use ON DELETE RESTRICT so a catalog re-seed can never silently drop users' saved games.
-- ---------------------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS saved_games (
  user_id     uuid        NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  game_id     integer     NOT NULL REFERENCES games(id) ON DELETE RESTRICT,
  rank        integer     NOT NULL CHECK (rank BETWEEN 1 AND 10),
  why_tags    text[]      NOT NULL DEFAULT '{}',
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, game_id)
);

-- Survey answers, request filters and flags, as one JSON document (validated by the API).
CREATE TABLE IF NOT EXISTS survey_answers (
  user_id     uuid        PRIMARY KEY REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  answers     jsonb       NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS dismissals (
  user_id     uuid        NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  game_id     integer     NOT NULL REFERENCES games(id) ON DELETE RESTRICT,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, game_id)
);

-- ---------------------------------------------------------------------------------------------
-- Anonymous testing feedback (Tier 3, PLAN.md section 12). No user id, no email.
-- One feedback_sessions row per results list (a random id made in the browser), holding the
-- context needed for analysis: the liked games, survey, filters, weight variant, and the order shown.
-- ---------------------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS feedback_sessions (
  session_id  uuid        PRIMARY KEY,
  variant     text        NOT NULL,
  likes       integer[]   NOT NULL,          -- the user's ranked list (game ids, rank order)
  survey      jsonb       NOT NULL,
  filters     jsonb       NOT NULL,
  shown       integer[]   NOT NULL,          -- recommendation ids in the order shown (up to 30)
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS feedback (
  id                   serial      PRIMARY KEY,
  session_id           uuid        NOT NULL REFERENCES feedback_sessions(session_id) ON DELETE CASCADE,
  recommended_game_id  integer     NOT NULL,
  position             integer     NOT NULL,   -- 1-based position in `shown`
  response             text        NOT NULL CHECK (response IN ('would_play', 'not_for_me', 'know_and_love', 'know_and_dislike')),
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  UNIQUE (session_id, recommended_game_id)
);
