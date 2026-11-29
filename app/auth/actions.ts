"use server";
/**
 * Sign-up / sign-in / sign-out / delete account. They return a result instead of redirecting:
 * the client then does a full page load, so the client-side state store starts fresh.
 */
import { auth, currentUser } from "@/lib/auth/server";
import { deleteAuthUserRow, deleteUserData } from "@/lib/server/userState";

export type AuthResult = { ok: true } | { ok: false; error: string };

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function readCredentials(form: FormData): { email: string; password: string } | string {
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  const password = String(form.get("password") ?? "");
  if (!EMAIL_RE.test(email) || email.length > 254) return "Enter a valid email address.";
  if (password.length < 8 || password.length > 128) return "The password must be 8 to 128 characters.";
  return { email, password };
}

function friendly(message: string | undefined, fallback: string): string {
  if (!message) return fallback;
  if (/already exists|already registered/i.test(message)) return "An account with this email already exists. Sign in instead.";
  if (/invalid email or password|invalid password|user not found/i.test(message)) return "The email or password is not correct.";
  return message;
}

export async function signUpAction(_prev: AuthResult | null, form: FormData): Promise<AuthResult> {
  const c = readCredentials(form);
  if (typeof c === "string") return { ok: false, error: c };
  if (form.get("password") !== form.get("confirm")) return { ok: false, error: "The two passwords are not the same." };
  try {
    // Better Auth requires a name. We collect only the email (PLAN.md section 10), so use a fixed name.
    const { error } = await auth.signUp.email({ email: c.email, password: c.password, name: "Player" });
    if (error) return { ok: false, error: friendly(error.message, "Sign-up failed. Try again.") };
    return { ok: true };
  } catch (err) {
    console.error("signUp failed", err);
    return { ok: false, error: "Sign-up is not available right now. Try again in a moment." };
  }
}

export async function signInAction(_prev: AuthResult | null, form: FormData): Promise<AuthResult> {
  const c = readCredentials(form);
  if (typeof c === "string") return { ok: false, error: c };
  try {
    const { error } = await auth.signIn.email({ email: c.email, password: c.password });
    if (error) return { ok: false, error: friendly(error.message, "Sign-in failed. Try again.") };
    return { ok: true };
  } catch (err) {
    console.error("signIn failed", err);
    return { ok: false, error: "Sign-in is not available right now. Try again in a moment." };
  }
}

export async function signOutAction(): Promise<AuthResult> {
  try {
    await auth.signOut();
    return { ok: true };
  } catch (err) {
    console.error("signOut failed", err);
    return { ok: false, error: "Sign-out failed. Try again." };
  }
}

/** Deletes the account and all of its data. The caller must have typed DELETE to confirm. */
export async function deleteAccountAction(_prev: AuthResult | null, form: FormData): Promise<AuthResult> {
  if (form.get("confirm") !== "DELETE") return { ok: false, error: 'Type DELETE to confirm.' };
  const user = await currentUser();
  if (!user) return { ok: false, error: "You are not signed in." };
  try {
    await deleteUserData(user.id);
    const { error } = await auth.deleteUser();
    if (error) {
      // Neon's managed Better Auth answers "Not Found" here (self-deletion is not enabled; seen
      // 2026-11-28). We own the database, so sign out (clears the cookies) and remove the user row:
      // neon_auth.session/account and our saved_games/survey_answers/dismissals all cascade.
      console.warn("auth.deleteUser refused, deleting the user row directly:", error.message);
      await auth.signOut().catch(() => undefined);
      await deleteAuthUserRow(user.id);
    }
    return { ok: true };
  } catch (err) {
    console.error("deleteAccount failed", err);
    return { ok: false, error: "Deleting the account did not finish. Try again in a moment." };
  }
}
