/** Proxies Neon Auth requests (session refresh etc.). Sign-in/up/out use server actions (app/auth/actions.ts). */
import { auth } from "@/lib/auth/server";

export const { GET, POST, PUT, PATCH, DELETE } = auth.handler();
