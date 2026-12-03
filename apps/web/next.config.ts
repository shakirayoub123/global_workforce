import type { NextConfig } from 'next';

/** Where this server reaches the API. The browser never calls it directly (see rewrites). */
const apiUrl = process.env.API_URL ?? 'http://localhost:8787';

const nextConfig: NextConfig = {
  // Don't let `next dev` write AGENTS.md; project rules for AI assistants live in the root CLAUDE.md.
  agentRules: false,
  experimental: {
    agentUpgrade: false,
  },
  // The browser calls /api/v1/* on the web app's own origin; Next forwards it to the API.
  // Auth cookies are then first-party, and no CORS is needed for the web app.
  async rewrites() {
    return [{ source: '/api/v1/:path*', destination: `${apiUrl}/api/v1/:path*` }];
  },
};

export default nextConfig;
