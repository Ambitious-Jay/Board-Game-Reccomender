"use client";
import Link from "next/link";
import { useAccount } from "@/lib/client/appStore";

const STATUS_TEXT = { idle: "", saving: "Saving…", saved: "Saved", error: "Not saved", "signed-out": "Signed out" } as const;

/** Header link: "Sign in" for guests, "Account" plus save status when signed in. */
export function AuthNav() {
  const { mode, saveStatus, retrySave } = useAccount();
  if (mode === "loading") return <span className="w-16" />;
  if (mode === "guest") {
    return (
      <Link href="/sign-in" className="rounded-md border border-stone-300 px-3 py-1 hover:bg-stone-100">
        Sign in
      </Link>
    );
  }
  return (
    <span className="flex items-center gap-3">
      {saveStatus === "error" ? (
        <button onClick={retrySave} className="text-xs text-red-700 underline">
          Not saved — retry
        </button>
      ) : (
        <span className={`text-xs ${saveStatus === "signed-out" ? "text-red-700" : "text-stone-400"}`}>{STATUS_TEXT[saveStatus]}</span>
      )}
      <Link href="/account" className="rounded-md border border-stone-300 px-3 py-1 hover:bg-stone-100">
        Account
      </Link>
    </span>
  );
}
