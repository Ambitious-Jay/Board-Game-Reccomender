# PLAN.md: Board Game Taste Analyzer and Recommender

> Hand this file to Claude Code as the project brief. Items marked **VERIFY** are things I could not confirm
> while planning. Check them against current docs or the actual data before building on them.
> Items marked **ASSUMPTION** are design choices the owner can overrule.

## 1. Goal

A website where a player lists board games they like (ranked), answers a short survey about what they enjoy
and why, and receives board game recommendations with a plain-language reason for each. The recommender
must be deterministic and run **without any AI/LLM API call**.

**Context:** freshman class project, **working demo due in about 1.5 days**, non-commercial, shown to classmates
and friends. Host on Vercel. Prioritize a working end-to-end flow over polish.

## 2. Decisions already made (from the owner)

| Topic | Decision |
|---|---|
| Stack | Next.js (App Router) + TypeScript, deployed on Vercel |
| Database | Postgres via the Vercel Marketplace (Neon). Postgres is no longer a native Vercel product; Neon is the replacement. **VERIFY** current setup steps and free-tier limits |
| Data source | **Confirmed:** Kaggle BGG snapshot as the primary source. BGG API token is optional and not a dependency. Owner and Claude Code will check cover art availability together |
| Commercial use | **Confirmed:** none planned. Vercel Hobby and Neon free tier are appropriate. Do not add ads or donations |
| Privacy notice | **Confirmed:** the outline in section 11 is approved |
| Catalog size | About 5,000 top-ranked board games (base games only, no expansions) |
| Game entry | Autocomplete search against our own DB (guarantees the game exists, avoids conflating similarly named games). Minimum 3 games, recommended maximum 10, **ranked by the user** |
| "Why" questions | One short survey of 8 to 12 questions (rating scales) plus an optional per-game "why" tag |
| Survey dimensions | Competitive vs. cooperative; luck tolerance; complexity; social interaction; playtime; aesthetic (simple/scrappy vs. richly detailed) |
| Output | 5 recommendations first, a "show more" button, cover art when available, a "not interested" button on each result |
| Filters | Player count, playtime, complexity are inputs to the request, not post-filters bolted on afterward |
| Explanations | Every recommendation says why it was suggested |
| Algorithm | Content-based similarity + item-item collaborative filtering from public BGG rating data. No AI API calls |
| Accounts | Guest mode or account. Accounts save ranked games and survey answers, editable and deletable at any time |
| Evaluation | Test on close friends, then tune weights. Specifically check whether results over-rely on genre/category |
| Design | Desktop browser, clean and simple |

## 3. Scope tiers and build order (time-boxed)

Build in this order so there is always a demoable product. **Do not start a tier until the previous one works end to end.**

**Tier 0: Data (target: first ~5 hours)**
0. **Inspect the Kaggle snapshot first** (columns, row counts, snapshot date, whether cover image URLs are included,
   and the exact mechanic/category names). Report findings to the owner before building further, since the
   cover art question and the trait mappings in section 8.2 depend on them.
1. Get the catalog and ratings data loaded into Postgres (see section 5).
2. Compute and load precomputed item-item neighbors.

**Tier 1: Guest flow, the core demo (target: next ~8 hours)**
3. Game search/autocomplete and a ranked list builder (3 to 10 games, drag or arrow to reorder).
4. Survey page.
5. Recommendation engine and results page (5 results, show more, not-interested, explanations, cover art, filters).
6. Guest state kept in `localStorage`.

**Tier 2: Accounts (target: next ~4 hours)**
7. Sign up/log in, save/edit/delete games and survey, delete account, merge guest data on login.

**Tier 3: Polish and evaluation**
8. Privacy notice, attribution footer, feedback logging, debug panel, friend testing, weight tuning.

**If time runs short, cut in this order:** (1) the aesthetic dimension's effect on scoring, (2) the CF layer's
runtime use (keep content-only), (3) accounts (guest-only demo is still a valid demo). Never cut explanations.

## 4. Architecture

- **Next.js App Router, TypeScript, Tailwind** for simple clean styling.
- **ORM:** a lightweight one (e.g., Drizzle) with the Neon serverless driver. **VERIFY** current Neon + Vercel integration docs.
- **Heavy compute is offline.** A Python data pipeline (in `/pipeline`) builds the catalog and neighbor tables once and
  loads them into Postgres. The web app only does lightweight scoring per request over a few thousand rows.
- **Serverless limits:** keep each request fast (target under 1 second) so function time limits are irrelevant.
  Published sources disagreed on Hobby function timeout limits, so design for speed rather than relying on any one figure.
- **Cold start:** Neon's free tier suspends compute after a few minutes idle, so the first request after idle is slower.
  Hit the site once right before any demo to wake it.
- **Hosting terms:** Vercel Hobby is for personal, non-commercial use. This project fits that. Don't add ads or donations.
- **Secrets:** all tokens in `.env.local` and Vercel env vars. Never commit raw datasets or tokens. Add data files to `.gitignore`.

Suggested structure:

```
/app
  page.tsx                  landing (guest / sign in)
  build/page.tsx            ranked game list builder
  survey/page.tsx
  results/page.tsx
  account/page.tsx          saved games, survey, delete account
  privacy/page.tsx
  api/games/search/route.ts
  api/recommend/route.ts
  api/feedback/route.ts
/lib
  recommend/                engine (pure functions, unit-testable)
  recommend/weights.ts      ALL tunable weights in one file
  recommend/featureMaps.ts  mechanic -> trait mappings
/pipeline                   Python scripts (offline)
/db                         schema + migrations
```

## 5. Data pipeline (offline)

### 5.1 Source decision (recommended; owner asked to discuss)

- **Primary: the Kaggle dataset "Board Game Database from BoardGameGeek" by user threnjen** (listed as ~22k games, ~411k users,
  ~19M ratings; a main games file with ~47 features plus separate mechanics, themes, designers, artists, and ratings tables;
  listed in early 2022, so newer games will be missing). The owner downloads it into `data/raw/`.
  Do NOT confuse it with the Kaggle dataset "BoardGameGeek Reviews" (jvanelteren), which is review-focused and was not chosen.
  Optional supplement if the snapshot feels too stale: "Ranked Board Game Data from BoardGameGeek" (mattadamhouser, 2023),
  joined on BGG game ID. Available immediately, which matters on a
  1.5-day timeline. **VERIFY** the exact columns, snapshot date, and license note on the dataset page before relying on it.
- **In parallel: apply for a BGG XML API token** (manual approval; published reports range from quick to "a few days").
  Use it only to fill gaps (e.g., cover image URLs) and refresh data, not as a runtime dependency.
- **The live site must never call BGG at request time.** It reads only our own database.
- **BGG API constraints (VERIFY on BGG's official terms page):** token required on every request (Bearer header, host
  `boardgamegeek.com`); non-commercial use only without a license; credit BGG and use the "Powered by BGG" logo on public pages;
  space requests about 5 seconds apart; a secondary source reports at most 20 IDs per request; BGG's terms reportedly
  prohibit AI/LLM training (not an issue here since the project uses no AI) and relaying BGG data to other applications.
  A bulk image-URL fill of 5,000 games at 20 per request and 5 seconds apart would take roughly 20 to 25 minutes.
- Keep the user's token on the server/pipeline side only.

### 5.2 Steps

1. Load games, mechanics, categories (themes), and ratings into a local scratch database or DataFrames.
2. **Filter to base games only.** Exclude expansions and compilations.
3. **Select the catalog:** top ~5,000 by BGG rank (or by number of ratings if rank is missing). Require enough ratings for CF.
4. **Normalize** into one `games` table (section 6). Store mechanics and categories as arrays or join tables.
5. **Derive trait scores** (section 8.2) from mechanics and categories using `featureMaps.ts`-style mapping, done in the pipeline so the app reads precomputed values.
6. **Item-item CF:** from the ratings table, keep users with a reasonable number of ratings, treat ratings of ~7 or higher
   as "liked" (**ASSUMPTION**, tune), compute item-item similarity (e.g., cosine on the user-by-game matrix with
   shrinkage toward 0 when co-rater count is small), keep the **top 50 neighbors per game**, and store them with similarity
   and co-rater count. Only include neighbors within the 5,000-game catalog.
7. **Cover art:** use image/thumbnail URLs from the dataset if present. If not, fill via the BGG API (section 5.1). **VERIFY** whether
   the dataset includes them and whether BGG's image CDN allows hotlinking. Do **not** re-host images. Use `next/image` with an allowed
   remote domain, and a graceful placeholder when an image is missing or fails to load.
8. Run basic sanity checks: row counts, no null names, spot-check 20 well-known games (Catan, Pandemic, Wingspan, Gloomhaven, etc.).
9. Load into Neon with a seed script. The free tier is small (reported around 1 GB), so keep tables lean. 5,000 games plus ~250k neighbor rows should fit comfortably. **VERIFY** current limit.

## 6. Database schema (starting point)

```sql
games(
  id int primary key,            -- BGG id
  name text not null,
  year int,
  min_players int, max_players int,
  min_playtime int, max_playtime int,
  weight real,                   -- BGG complexity 1-5
  avg_rating real, bayes_rating real, num_ratings int,
  rank int,
  mechanics text[], categories text[],
  image_url text, thumb_url text,
  -- derived traits, all 0..1 unless noted (computed in pipeline)
  trait_coop real,               -- 0 = competitive, 1 = cooperative
  trait_luck real,
  trait_social real
)
-- index: pg_trgm GIN on name for autocomplete (VERIFY extension can be enabled on Neon).
-- FALLBACK if it cannot: use ILIKE prefix/substring matching on name, or load the ~5,000 names
-- to the browser and search client-side. Both are fast enough at this catalog size.

cf_neighbors(game_id int, neighbor_id int, sim real, n_common int,
             primary key (game_id, neighbor_id))

-- Accounts (auth library will manage its own user/session tables; VERIFY chosen library's schema)
saved_games(user_id text, game_id int, rank int, created_at timestamptz,
            why_tags text[], primary key (user_id, game_id))
survey_answers(user_id text primary key, answers jsonb, updated_at timestamptz)
dismissals(user_id text, game_id int, created_at timestamptz,
           primary key (user_id, game_id))

-- Anonymous testing feedback (no user id, no email)
feedback(id serial primary key, session_id text, recommended_game_id int,
         response text,           -- 'would_play' | 'not_for_me' | 'know_and_love' | 'know_and_dislike'
         created_at timestamptz)
```

All user-owned rows must cascade-delete when an account is deleted.

## 7. Pages and flows

1. **Landing:** "Continue as guest" or "Sign in / Create account". One sentence on what the site does.
2. **Build list:** search box with autocomplete (shows name, year, thumbnail). Add to a numbered ranked list. Reorder.
   Remove. Enforce min 3 and max 10. Optional per-game "why" chips (theme, strategy, luck, social, art, short playtime, etc.).
3. **Survey:** 8 to 12 items (section 9). Also optional request filters: player count, max playtime, max complexity.
   Pre-fill these from survey answers where sensible but let the user override.
4. **Results:** 5 cards (cover, name, year, players, time, complexity, one-line explanation). Buttons: **"Not interested"**
   and **"Show 5 more"**. A "Why this?" expander shows the contributing traits and which of the user's games drove it.
   Optional feedback buttons (section 12).
5. **Account page:** edit/reorder/remove saved games, retake or edit survey, delete dismissals, **delete account and all data**.
6. **Privacy** page and footer attribution (section 11).

**Guest behavior:** store everything in `localStorage`. On sign up or login, offer to merge the guest list into the account.

## 8. Recommendation algorithm (no AI API)

All weights live in `lib/recommend/weights.ts` so they can be tuned without touching logic. Everything below is a
**starting design (ASSUMPTION)**; the tuning step in section 12 is expected to change numbers.

### 8.1 Inputs
- Ranked list of 3 to 10 liked games.
- Survey answers (optional but expected).
- Request filters (player count, playtime, complexity).
- Dismissed games.

### 8.2 Game feature representation
- **Mechanics** and **categories**: multi-hot vectors weighted by IDF (rare traits count more than ubiquitous ones). Give
  categories a **lower global weight than mechanics** so broad genre labels do not dominate similarity.
- **Numeric:** weight (complexity), log playtime, min/max players, year (low weight).
- **Derived traits (0 to 1), mapped from mechanics/categories via `featureMaps.ts`:**
  - `trait_coop`: cooperative / team / semi-cooperative mechanics push toward 1; direct-conflict mechanics push toward 0.
  - `trait_luck`: dice-rolling, push-your-luck, random-draw style mechanics.
  - `trait_social`: negotiation, trading, voting, party-game style traits, plus player-count range.
  - **VERIFY the exact mechanic and category names against the loaded data**; do not trust names written from memory.
  - **Aesthetic has no direct field in the data.** Collect the survey answer and store it, but in v1 use it only as a very small
    tie-breaker or for display. Candidate proxies to test later: year published, number of mechanics, a hand-tagged list of ~200 games.
    Flag this honestly in the report instead of pretending it is measured.

### 8.3 User profile
- Weight each liked game by rank: e.g., `w_i = 1 / sqrt(rank_i)`, then normalize. (ASSUMPTION; tune.)
- Profile vector = weighted average of liked games' feature vectors.
- **Trait summary for display:** for each mechanic/category, compute smoothed log-lift versus its base rate across the catalog:
  `lift = log((c + a*p) / (n + a)) - log(p)`, where `c` = weighted count among favorites, `n` = list size, `p` = catalog base rate,
  `a` = smoothing constant. Smoothing keeps 3-game lists from producing extreme claims. Show only traits shared by most of the list.
  Phrase output as "traits your favorites share," never as statistical correlations (the sample is too small).
- **If the list has clearly separable taste groups (6+ games),** cluster before summarizing and show up to two profiles. (Optional stretch.)

### 8.4 Scoring each candidate
Exclude games already in the user's list and dismissed games. Apply hard filters from the request (player count must be supported,
playtime and complexity within the range or tolerance). Then:

```
score = w_content * content_sim(candidate, profile)
      + w_cf      * cf_score(candidate)
      + w_survey  * survey_fit(candidate)
      + w_quality * quality_prior(candidate)        // small: normalized bayes rating
      - w_neg     * dismissal_penalty(candidate)
```

- `content_sim`: weighted combination of cosine similarity on mechanics, cosine on categories, and closeness on numeric features.
- `cf_score`: sum over the user's ranked games of `w_i * sim(game_i, candidate)` from `cf_neighbors` (0 if absent), normalized.
- `survey_fit`: average closeness between the candidate's derived traits (coop, luck, social, weight, playtime) and the user's survey targets.
  If there are no survey answers, set `w_survey = 0` and renormalize.
- `quality_prior`: keeps obscure poorly rated games from ranking highly. Keep this weight small so it does not just recommend the top-ranked games for everyone.
- **Popularity correction:** subtract a small penalty proportional to log(num_ratings) so results are not all famous games. (ASSUMPTION; tune.)

### 8.5 "Not interested"
- Add the game to `dismissals`.
- For all remaining candidates, apply `dismissal_penalty = max over dismissed games of sim(candidate, dismissed)`
  using both content and CF similarity. This pushes down similar games, not just the exact one.
- Re-rank immediately; pull the next candidate into the visible slot.

### 8.6 Diversity and paging
- Re-rank the top ~30 with Maximal Marginal Relevance (`lambda ~ 0.7`) so the 5 shown are not near-duplicates.
- Compute the top 30 once per request; "Show 5 more" reveals the next 5 (client-side or via an offset).

### 8.7 Explanations (required)
For each result, build the reason from the largest score contributors:
- Shared mechanics/categories with specific user games ("Shares *engine building* and *card drafting* with your #1 and #3").
- Survey match ("Matches your preference for cooperative play and medium complexity").
- CF signal ("Players who like [your game] often rate this highly"), shown only if CF contributed meaningfully.
- Never claim anything the data does not support.

### 8.8 Debug mode
`/results?debug=1` shows per-candidate score components (content, CF, survey, quality, penalties) and the effective weights.
This is how the owner will inspect and tune the model in friend testing.

## 9. Survey spec (8 to 12 items, 5- or 7-point scales)

Write original wording (do not copy published instruments). One or two items per dimension:

1. **Competitive vs. cooperative:** "I prefer games where players work together against the game" vs. "against each other."
2. **Luck tolerance:** comfort with dice and random draws deciding outcomes.
3. **Complexity:** preferred rules weight, and willingness to read a long rulebook (maps to the `weight` target).
4. **Social interaction:** how much negotiation, table talk, or bluffing they want.
5. **Playtime:** typical preferred session length (maps to a playtime target).
6. **Aesthetic:** simple/scrappy components vs. richly detailed production (stored; low scoring influence in v1).
7. Group size usually played with (feeds the player-count filter default).
8. Optional: "What do you usually like most?" with chips (theme, strategy, social, art, quick to learn).

## 10. Authentication

- **Option to evaluate first:** the Neon-on-Vercel integration offers an optional "Managed Better Auth" service that syncs user
  profiles to Postgres (the owner will decide at install whether it is turned on). If it is on, read Neon's current Auth docs
  and judge whether it fits this Next.js app faster than a self-configured library. **VERIFY** its limits, setup, and env vars
  (the integration may add `NEON_AUTH_BASE_URL`). If it is awkward, fall back to a maintained library below.
- Email + password via a maintained auth library for Next.js. **VERIFY** current docs for the chosen library and its Postgres adapter.
  Avoid hand-rolling auth or password handling. (OAuth providers add setup time; skip for the demo.)
- Minimal data collected: email (for login), saved games, survey answers, dismissals. Nothing else.
- Provide: edit/reorder/remove games, edit survey, clear dismissals, **delete account** (cascade delete everything).

## 11. Privacy, attribution, legal

**Privacy page (plain-language draft points; not legal advice):**
- What we collect: email and password hash (accounts only), your saved games, survey answers, dismissed recommendations.
  Guests: stored only in your browser.
- Why: to save your lists and generate recommendations. Not sold, shared, or used for advertising.
- No AI services receive your data. Recommendations are computed by our own code.
- Hosting providers (Vercel, the database host) may keep standard server logs.
- You can edit or delete everything at any time; deleting your account removes all your data.
- Anonymous test feedback (if enabled) is not linked to your identity.
- Contact: course project owner's email. Say this is a class project and not a commercial service.

**Attribution:** footer on every page crediting BoardGameGeek as the data source, with the "Powered by BGG" logo and link
if BGG's current terms require it. **VERIFY** current terms. Add a line that this is a non-commercial class project.

**Data handling:** do not publish or redistribute the raw BGG dataset (no raw files in the public repo).

## 12. Evaluation and tuning plan (friend testing)

- Each tester enters 3 to 10 games, completes the survey, and responds to each of the 5 (and more) recommendations with:
  `would play` / `not for me` / `already know and love` / `already know and dislike`. Log anonymously to `feedback`.
- **Metrics:** share of "would play"; share of unknown-to-user games (novelty); average diversity within the top 5.
- **Genre over-reliance check:** for each session, compute the fraction of recommendations sharing the user's most common
  category. Re-run with category weight set to 0 and with it doubled; compare testers' ratings. Adjust `weights.ts` accordingly.
- **Offline sanity check (cheap, useful for the report):** using users with many ratings in the dataset, hide one highly rated
  game from each profile and measure how often it appears in the top 10 recommendations. Compare content-only, CF-only, and hybrid.
- Document findings and what weights changed; this is the core of the class write-up.

## 13. Deployment checklist

1. Create the Vercel project from the Git repo; add Neon via the Vercel Marketplace.
2. Set env vars (database URL, auth secret, any BGG token if used server-side).
   The Neon integration sets `DATABASE_URL` (pooled) and `DATABASE_URL_UNPOOLED`. Use the **unpooled** URL for migrations and
   the bulk seed script, and the pooled one for the running app. Locally, put values in `.env.local` (gitignored); if
   the integration's "Sensitive" option was left on, `vercel env pull` cannot retrieve them, so copy the connection
   string from the Neon Console (Connect button) instead. Use the Neon serverless driver (`@neondatabase/serverless`) in the app.
3. Run migrations, then the seed script to load games and neighbors.
4. Confirm autocomplete, a full guest flow, and (if built) signup/login/delete on the deployed URL.
5. Warm the database right before demoing.
6. Confirm attribution footer, privacy page, and no secrets or raw data in the repo.

## 14. Definition of done (for the demo)

- A new guest can search games, rank 3 to 10, answer the survey, and get 5 recommendations with explanations and cover art.
- "Show more" and "Not interested" work and visibly change results.
- Filters affect the results.
- (Tier 2) A user can sign up, save, edit, and delete their data.
- Weights are in one file; debug mode shows score components.
- Attribution and privacy page present.

## 15. Known risks and gaps

- **BGG token approval timing** is uncertain. The plan does not depend on it.
- **Cover art availability and hotlinking rules** are unverified. Fallback is a placeholder.
- **Aesthetic dimension** cannot be measured directly from available data in v1.
- **Mechanic-to-trait mappings** (luck, social, cooperative) are the owner's heuristics, not validated measures. Say so in the report.
- **Dataset bias:** BGG users skew toward enthusiasts, so mainstream family games may be underrepresented in CF signals.
- **Dataset freshness:** snapshots go stale; note the snapshot date in the footer or about page.
- **Free-tier limits** (database size, compute hours, cold starts) could affect a demo with many simultaneous users; keep the demo audience small.
