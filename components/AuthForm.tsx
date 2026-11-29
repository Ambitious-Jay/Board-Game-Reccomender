"use client";
import Link from "next/link";
import { useActionState, useEffect, useState } from "react";
import type { AuthResult } from "@/app/auth/actions";

interface Props {
  mode: "sign-in" | "sign-up";
  action: (prev: AuthResult | null, form: FormData) => Promise<AuthResult>;
}

/** Email + password form. On success, a full page load to /account so the client store starts fresh. */
export function AuthForm({ mode, action }: Props) {
  const [result, formAction, pending] = useActionState(action, null);
  // React resets a form after its action runs; keep the email so an error does not clear it.
  const [email, setEmail] = useState("");
  useEffect(() => {
    if (result?.ok) window.location.assign("/account");
  }, [result]);

  const input = "w-full rounded-lg border border-stone-300 bg-white px-4 py-2.5";
  const isUp = mode === "sign-up";
  return (
    <div className="mx-auto max-w-md">
      <h1 className="text-2xl font-semibold">{isUp ? "Create an account" : "Sign in"}</h1>
      <p className="mt-2 text-stone-600">
        {isUp
          ? "An account saves your ranked games and survey answers. We ask only for your email and a password."
          : "Sign in to load your saved games and survey answers."}
      </p>
      <form action={formAction} className="mt-6 space-y-4">
        <label className="block text-sm text-stone-700">
          Email
          <input
            name="email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className={`mt-1 ${input}`}
          />
        </label>
        <label className="block text-sm text-stone-700">
          Password {isUp && <span className="text-stone-400">(8 or more characters)</span>}
          <input
            name="password"
            type="password"
            autoComplete={isUp ? "new-password" : "current-password"}
            minLength={8}
            required
            className={`mt-1 ${input}`}
          />
        </label>
        {isUp && (
          <label className="block text-sm text-stone-700">
            Password again
            <input name="confirm" type="password" autoComplete="new-password" minLength={8} required className={`mt-1 ${input}`} />
          </label>
        )}
        {result && !result.ok && (
          <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-800">
            {result.error}
          </p>
        )}
        <button
          type="submit"
          disabled={pending || result?.ok}
          className="w-full rounded-lg bg-accent px-5 py-2.5 font-medium text-white shadow-sm hover:bg-accent-dark disabled:opacity-60"
        >
          {pending || result?.ok ? "Please wait…" : isUp ? "Create account" : "Sign in"}
        </button>
      </form>
      {isUp && (
        <p className="mt-4 text-xs text-stone-500">
          See the{" "}
          <Link href="/privacy" className="underline">
            privacy page
          </Link>{" "}
          for what we store and how to delete it.
        </p>
      )}
      <p className="mt-6 text-sm text-stone-600">
        {isUp ? (
          <>
            Already have an account?{" "}
            <Link href="/sign-in" className="text-accent underline">
              Sign in
            </Link>
          </>
        ) : (
          <>
            New here?{" "}
            <Link href="/sign-up" className="text-accent underline">
              Create an account
            </Link>{" "}
            or{" "}
            <Link href="/build" className="text-accent underline">
              continue as a guest
            </Link>
          </>
        )}
      </p>
    </div>
  );
}
