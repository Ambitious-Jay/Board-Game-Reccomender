import type { Metadata } from "next";
import Link from "next/link";
import { AuthNav } from "@/components/AuthNav";
import "./globals.css";

export const metadata: Metadata = {
  title: "Board Game Recommender",
  description: "List board games you like, answer a short survey, and get recommendations with reasons.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="flex min-h-screen flex-col font-sans antialiased">
        <header className="border-b border-stone-200 bg-white">
          <nav className="mx-auto flex max-w-4xl items-center justify-between px-6 py-4">
            <Link href="/" className="text-lg font-semibold tracking-tight">
              Board Game Recommender
            </Link>
            <div className="flex items-center gap-5 text-sm text-stone-600">
              <Link href="/build" className="hover:text-stone-900">1. Your games</Link>
              <Link href="/survey" className="hover:text-stone-900">2. Survey</Link>
              <Link href="/results" className="hover:text-stone-900">3. Results</Link>
              <AuthNav />
            </div>
          </nav>
        </header>
        <main className="mx-auto w-full max-w-4xl flex-1 px-6 py-10">{children}</main>
        <footer className="border-t border-stone-200 bg-white">
          <div className="mx-auto flex max-w-4xl items-center gap-6 px-6 py-5 text-xs text-stone-500">
            {/* Official "Powered by BGG" logo (BGG terms: large enough that the words are legible), shown at
                its native 200x59 size. Plain <img>: a small local file, nothing to optimize. */}
            <a href="https://boardgamegeek.com" target="_blank" rel="noreferrer" className="shrink-0">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/powered-by-bgg.png" alt="Powered by BGG" width={200} height={59} />
            </a>
            <div className="space-y-1">
            <p>
              Game data from{" "}
              <a href="https://boardgamegeek.com" className="underline" target="_blank" rel="noreferrer">
                BoardGameGeek
              </a>
              , via the Kaggle dataset &ldquo;Board Game Database from BoardGameGeek&rdquo; (threnjen, CC BY-SA 3.0).
              Data snapshot: January 2022, so newer games are missing. Not affiliated with BoardGameGeek.
            </p>
            <p>
              A non-commercial class project. Recommendations are computed by our own code; no AI service sees your data.{" "}
              <Link href="/privacy" className="underline">
                Privacy
              </Link>
            </p>
            </div>
          </div>
        </footer>
      </body>
    </html>
  );
}
