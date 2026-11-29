# Board Game Recommender (class project, demo due ~[date/time])
Full spec: @PLAN.md. Read it before any task; if it conflicts with a user instruction, ask.

## Stack
Next.js App Router + TypeScript + Tailwind, Postgres on Neon (via Vercel), Python scripts in /pipeline.

## Rules
- The recommender uses NO AI/LLM API calls. All scoring is deterministic code.
- All tunable weights live in lib/recommend/weights.ts only.
- Never commit secrets or anything in data/. Secrets go in .env.local.
- Never call BoardGameGeek from the deployed site; the app reads only our database.
- Mark anything unverified as VERIFY in code comments or tell me; don't guess data column or mechanic names.
- Before saying a task is done: run `npm run build` and any tests, and report results.

## Commands
- `npm run dev` — Next.js dev server (reads .env.local: DATABASE_URL)
- `npm run build` / `npm start` — production build / server
- `npm test` — Vitest unit tests for lib/recommend (synthetic catalog, no BGG data)
- `npm run typecheck` — tsc --noEmit
- `npm run demo:recommend [-- --debug]` — run the engine on hand-made profiles against the real catalog
  (needs data/processed/engine_fixture.json from `pipeline/export_fixture.py`)

Data pipeline (run from repo root; setup once: `python3 -m venv pipeline/.venv && pipeline/.venv/bin/pip install -r pipeline/requirements.txt`):
- `pipeline/.venv/bin/python pipeline/build_catalog.py` — data/raw → data/processed/games.parquet (traits from lib/recommend/featureMaps.json)
- `pipeline/.venv/bin/python pipeline/build_cf.py` — CF neighbors (method B default; `--method A` for the 7+ threshold)
- `pipeline/.venv/bin/python pipeline/eval_cf.py` — offline hold-out test, CF A vs B vs popularity
- `pipeline/.venv/bin/python pipeline/seed.py [--schema-only]` — apply db/schema.sql and upsert the catalog into Neon (keeps user data; uses DATABASE_URL_UNPOOLED)
- `pipeline/.venv/bin/python pipeline/check.py` — sanity checks against the database
- `pipeline/.venv/bin/python pipeline/analyze_feedback.py` — friend-testing report from the anonymous feedback tables
- `pipeline/.venv/bin/python pipeline/export_eval_cases.py` then `npm run eval:offline` — offline hold-out test of the full engine (content-only / CF-only / hybrid / category variants)
- `pipeline/.venv/bin/python pipeline/export_tune_cases.py` then `npm run tune` — conservative weight tuning from BGG ratings (input = a user's top 5 games; survey share fixed; halfway step; judged on separate test users). Writes data/processed/tune_result.json

Weight variants for testing: `/results?variant=no-categories` (or `double-categories`, `content-only`, `cf-only`); defined in lib/recommend/weights.ts (VARIANTS). Add `&debug=1` to see score parts.