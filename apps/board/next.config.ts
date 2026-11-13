import type { NextConfig } from 'next';

// The repo guides agents through its own CLAUDE.md, so `next dev` should not write an AGENTS.md here.
const nextConfig: NextConfig = { agentRules: false };

export default nextConfig;
