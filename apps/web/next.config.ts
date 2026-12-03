import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // Don't let `next dev` write AGENTS.md; project rules for AI assistants live in the root CLAUDE.md.
  agentRules: false,
  experimental: {
    agentUpgrade: false,
  },
};

export default nextConfig;
