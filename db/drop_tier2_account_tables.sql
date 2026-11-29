-- Step 2 of the profiles migration (2026-11-28). Run ONLY after the profiles code is deployed:
--   pipeline/.venv/bin/python pipeline/seed.py --schema-only     (copies users who signed up meanwhile)
--   pipeline/.venv/bin/python pipeline/run_sql.py db/drop_tier2_account_tables.sql
-- 1. Refresh: a profile copied in step 1 is refreshed from the old tables if the OLD code wrote newer
--    data after the copy and the NEW code has not touched the profile yet (updated_at = created_at).
-- 2. Check every user with old data has a profile.
-- 3. Drop the old tables.
DO $$
DECLARE r record;
BEGIN
  IF to_regclass('public.saved_games') IS NULL THEN
    RAISE NOTICE 'old tables already dropped';
    RETURN;
  END IF;

  FOR r IN
    SELECT p.id AS profile_id, p.user_id
    FROM profiles p
    WHERE p.position = 1 AND p.updated_at = p.created_at
      AND (EXISTS (SELECT 1 FROM saved_games s WHERE s.user_id = p.user_id AND s.created_at > p.created_at)
        OR EXISTS (SELECT 1 FROM survey_answers a WHERE a.user_id = p.user_id AND a.updated_at > p.created_at)
        OR EXISTS (SELECT 1 FROM dismissals d WHERE d.user_id = p.user_id AND d.created_at > p.created_at))
  LOOP
    RAISE NOTICE 'refreshing profile % from newer old-table data', r.profile_id;
    DELETE FROM profile_games WHERE profile_id = r.profile_id;
    INSERT INTO profile_games (profile_id, game_id, rank, why_tags, created_at)
      SELECT r.profile_id, s.game_id, s.rank, s.why_tags, s.created_at FROM saved_games s WHERE s.user_id = r.user_id;
    DELETE FROM profile_dismissals WHERE profile_id = r.profile_id;
    INSERT INTO profile_dismissals (profile_id, game_id, created_at)
      SELECT r.profile_id, d.game_id, d.created_at FROM dismissals d WHERE d.user_id = r.user_id;
    UPDATE profiles SET answers = COALESCE((SELECT answers FROM survey_answers WHERE user_id = r.user_id), answers)
      WHERE id = r.profile_id;
  END LOOP;

  IF EXISTS (
    SELECT u.user_id FROM (SELECT user_id FROM saved_games UNION SELECT user_id FROM survey_answers
                           UNION SELECT user_id FROM dismissals) u
    WHERE NOT EXISTS (SELECT 1 FROM profiles p WHERE p.user_id = u.user_id)
      AND EXISTS (SELECT 1 FROM neon_auth."user" a WHERE a.id = u.user_id)
  ) THEN
    RAISE EXCEPTION 'some users have old data but no profile: apply db/schema.sql first';
  END IF;

  DROP TABLE saved_games, survey_answers, dismissals;
END $$;
