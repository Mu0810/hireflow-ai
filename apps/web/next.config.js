/** @type {import('next').NextConfig} */
const apiOrigin = process.env.API_URL
  ? process.env.API_URL.replace(/\/$/, "")
  : process.env.API_HOST
    ? `https://${process.env.API_HOST.replace(/^https?:\/\//, "").replace(/\/$/, "")}`
    : "http://localhost:4000";

const nextConfig = {
  reactStrictMode: true,
  experimental: {
    // Free Render services sleep after 15 idle minutes and take about a
    // minute to wake. The rewrite proxy's default 30s timeout would turn the
    // first API call after a sleep into a 500, so wait for the API instead.
    proxyTimeout: 120_000,
  },
  // Keep API calls same-origin in the browser. This makes refresh cookies work
  // across Render services without weakening SameSite cookie protection.
  async rewrites() {
    return [
      {
        source: "/api/:path*",
        destination: `${apiOrigin}/api/:path*`,
      },
    ];
  },
};

module.exports = nextConfig;
