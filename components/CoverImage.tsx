"use client";
import { useState } from "react";

/**
 * Plain lazy <img> pointing at BGG's CDN (owner decision: no next/image, nothing re-hosted).
 * Fixed-size box so the page does not move while images load; a placeholder if the image is missing or fails.
 */
export function CoverImage({ src, name, size = 112 }: { src: string | null; name: string; size?: number }) {
  const [failed, setFailed] = useState(false);
  const box = { width: size, height: size };
  if (!src || failed) {
    return (
      <div
        style={box}
        className="flex shrink-0 items-center justify-center rounded-md bg-stone-200 text-3xl font-semibold text-stone-400"
        aria-hidden
      >
        {name.charAt(0).toUpperCase()}
      </div>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element -- intentional, see comment above
    <img
      src={src}
      alt={`Cover of ${name}`}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      style={box}
      className="shrink-0 rounded-md bg-stone-100 object-contain"
    />
  );
}
