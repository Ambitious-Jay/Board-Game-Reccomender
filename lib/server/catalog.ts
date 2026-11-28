/**
 * Loads the catalog once per server instance and keeps the engine index in memory.
 * 5,000 rows is small (~2 MB), so one query on a cold start is cheaper than querying per request.
 */
import { buildCatalogIndex, type CatalogIndex, type CfEdge, type Game } from "@/lib/recommend";
import { sql } from "./db";

type GameRow = {
  id: number;
  name: string;
  year: number | null;
  min_players: number | null;
  max_players: number | null;
  min_playtime: number | null;
  max_playtime: number | null;
  weight: number | null;
  bayes_rating: number | null;
  num_ratings: number;
  rank: number;
  mechanics: string[];
  categories: string[];
  domains: string[];
  image_url: string | null;
  family: string | null;
  trait_coop: number;
  trait_luck: number;
  trait_social: number;
};

let indexPromise: Promise<CatalogIndex> | null = null;

async function loadIndex(): Promise<CatalogIndex> {
  const rows = (await sql()`
    SELECT id, name, year, min_players, max_players, min_playtime, max_playtime, weight, bayes_rating,
           num_ratings, rank, mechanics, categories, domains, image_url, family,
           trait_coop, trait_luck, trait_social
    FROM games`) as GameRow[];
  const games: Game[] = rows.map((r) => ({
    id: r.id,
    name: r.name,
    year: r.year,
    minPlayers: r.min_players,
    maxPlayers: r.max_players,
    minPlaytime: r.min_playtime,
    maxPlaytime: r.max_playtime,
    weight: r.weight,
    bayesRating: r.bayes_rating,
    numRatings: r.num_ratings,
    rank: r.rank,
    mechanics: r.mechanics,
    categories: r.categories,
    domains: r.domains,
    imageUrl: r.image_url,
    family: r.family,
    traitCoop: r.trait_coop,
    traitLuck: r.trait_luck,
    traitSocial: r.trait_social,
  }));
  return buildCatalogIndex(games);
}

export function getCatalogIndex(): Promise<CatalogIndex> {
  if (!indexPromise) {
    indexPromise = loadIndex().catch((err) => {
      indexPromise = null; // let the next request retry (e.g. Neon was waking up)
      throw err;
    });
  }
  return indexPromise;
}

/** Every CF edge that touches one of the given games (both directions). */
export async function getCfEdges(gameIds: number[]): Promise<CfEdge[]> {
  if (gameIds.length === 0) return [];
  const rows = (await sql()`
    SELECT game_id, neighbor_id, sim FROM cf_neighbors
    WHERE game_id = ANY(${gameIds}) OR neighbor_id = ANY(${gameIds})`) as {
    game_id: number;
    neighbor_id: number;
    sim: number;
  }[];
  return rows.map((r) => ({ gameId: r.game_id, neighborId: r.neighbor_id, sim: r.sim }));
}
