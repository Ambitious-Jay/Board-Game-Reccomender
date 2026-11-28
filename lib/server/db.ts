/** Server-only database access. The app reads only our own Neon database, never BGG. */
import { neon } from "@neondatabase/serverless";

let client: ReturnType<typeof neon> | null = null;

export function sql() {
  if (!client) {
    const url = process.env.DATABASE_URL; // pooled URL for the running app (PLAN.md section 13)
    if (!url) throw new Error("DATABASE_URL is not set");
    client = neon(url);
  }
  return client;
}
