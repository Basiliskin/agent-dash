import type { NextConfig } from 'next';
import { serverForwarding } from './lib/forwarding';

const forwarding = serverForwarding(process.env);

const nextConfig: NextConfig = {
  // The repo guides agents through its own CLAUDE.md, so `next dev` should not write an AGENTS.md here.
  agentRules: false,
  // The board's pages call the server at /api: see docs/adr/0006-board-forwards-api-to-server.md.
  rewrites: () => Promise.resolve([...forwarding.rewrites]),
  // The server's live stream says no-transform, so Next's compression does not hold its events back.
  experimental: {
    proxyTimeout: forwarding.proxyTimeout,
    proxyClientMaxBodySize: forwarding.proxyClientMaxBodySize,
  },
  distDir: forwarding.distDir,
};

export default nextConfig;
