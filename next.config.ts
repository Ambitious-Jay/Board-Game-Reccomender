import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Cover images are plain <img loading="lazy"> tags that point at BGG's CDN (owner decision);
  // next/image is not used, so no remotePatterns are needed and nothing is re-hosted.
};

export default nextConfig;
