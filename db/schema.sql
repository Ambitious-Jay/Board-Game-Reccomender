-- Catalog tables (Tier 0). Loaded by pipeline/seed.py; safe to run more than once.
-- Account tables (profiles, profile_games, profile_dismissals) and feedback tables are below.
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
-- Account data. Users live in Neon Auth's managed table neon_auth."user" (id uuid).
-- Each account has 1-10 PROFILES (e.g. "For me", "Game night group"); each profile has its own
-- ranked games, survey answers, filters and "not interested" list (owner request 2026-11-28).
-- Deleting a user cascades to its profiles and everything under them (PLAN.md section 6).
-- Games use ON DELETE RESTRICT so a catalog re-seed can never silently drop saved games.
-- ---------------------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS profiles (
  id          uuid        PRIMARY KEY,           -- made by the client, so new profiles have a stable id
  user_id     uuid        NOT NULL REFERENCES neon_auth."user"(id) ON DELETE CASCADE,
  name        text        NOT NULL CHECK (char_length(name) BETWEEN 1 AND 40),
  position    integer     NOT NULL,
  answers     jsonb       NOT NULL DEFAULT '{}'::jsonb,  -- survey, surveyDone, filters, filtersTouched
  is_active   boolean     NOT NULL DEFAULT false,         -- the profile the user last had open
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS profiles_user_id ON profiles (user_id);

CREATE TABLE IF NOT EXISTS profile_games (
  profile_id  uuid        NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  game_id     integer     NOT NULL REFERENCES games(id) ON DELETE RESTRICT,
  rank        integer     NOT NULL CHECK (rank BETWEEN 1 AND 10),
  why_tags    text[]      NOT NULL DEFAULT '{}',
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (profile_id, game_id)
);

CREATE TABLE IF NOT EXISTS profile_dismissals (
  profile_id  uuid        NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  game_id     integer     NOT NULL REFERENCES games(id) ON DELETE RESTRICT,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (profile_id, game_id)
);

-- Migration from the Tier 2 per-user tables (saved_games, survey_answers, dismissals): copies each
-- user's data into a "My games" profile, ONLY for users who have no profile yet. That makes it safe
-- to run again (it never re-adds games a user removed later). The old tables are dropped by a
-- separate, explicit step after the new code is deployed: db/drop_tier2_account_tables.sql.
DO $$
BEGIN
  IF to_regclass('public.saved_games') IS NOT NULL THEN
    CREATE TEMP TABLE _migrate_profiles ON COMMIT DROP AS
      SELECT gen_random_uuid() AS id, u.user_id, COALESCE(sa.answers, '{}'::jsonb) AS answers
      FROM (SELECT user_id FROM saved_games UNION SELECT user_id FROM survey_answers
            UNION SELECT user_id FROM dismissals) AS u
      LEFT JOIN survey_answers sa ON sa.user_id = u.user_id
      WHERE NOT EXISTS (SELECT 1 FROM profiles p WHERE p.user_id = u.user_id)
        AND EXISTS (SELECT 1 FROM neon_auth."user" a WHERE a.id = u.user_id);
    INSERT INTO profiles (id, user_id, name, position, answers, is_active)
      SELECT id, user_id, 'My games', 1, answers, true FROM _migrate_profiles;
    INSERT INTO profile_games (profile_id, game_id, rank, why_tags, created_at)
      SELECT m.id, s.game_id, s.rank, s.why_tags, s.created_at
      FROM saved_games s JOIN _migrate_profiles m ON m.user_id = s.user_id;
    INSERT INTO profile_dismissals (profile_id, game_id, created_at)
      SELECT m.id, d.game_id, d.created_at
      FROM dismissals d JOIN _migrate_profiles m ON m.user_id = d.user_id;
    DROP TABLE _migrate_profiles;
  END IF;
END $$;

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
