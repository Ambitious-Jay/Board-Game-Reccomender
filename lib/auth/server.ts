/** Neon Auth (managed Better Auth). Users live in our database in neon_auth."user" (id uuid). */
import { createNeonAuth } from "@neon/auth/next/server";

export const auth = createNeonAuth({
  baseUrl: process.env.NEON_AUTH_BASE_URL!,
  cookies: { secret: process.env.NEON_AUTH_COOKIE_SECRET! }, // 32+ chars, in .env.local and Vercel env
});

export interface SessionUser {
  id: string; // uuid
  email: string;
}

/** The signed-in user, or null. Never throws (an auth outage means "signed out" for reads). */
export async function currentUser(): Promise<SessionUser | null> {
  try {
    const { data } = await auth.getSession();
    const u = data?.user as { id?: string; email?: string } | undefined;
    return u?.id && u.email ? { id: u.id, email: u.email } : null;
  } catch (err) {
    console.error("getSession failed", err);
    return null;
  }
}
