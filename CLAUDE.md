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
(fill in after scaffolding: dev, build, test, seed)