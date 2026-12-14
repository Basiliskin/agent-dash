import { describe, expect, it } from 'vitest';
import { API_PREFIX, PROXY_MAX_BODY, PROXY_TIMEOUT_MS, serverForwarding } from './forwarding';

describe(serverForwarding.name, () => {
  it('forwards /api to the server on this machine, port 4311 unless set', () => {
    expect(serverForwarding({})).toEqual({
      rewrites: [{ source: `${API_PREFIX}/:path*`, destination: 'http://127.0.0.1:4311/:path*' }],
      proxyTimeout: PROXY_TIMEOUT_MS,
      proxyClientMaxBodySize: PROXY_MAX_BODY,
      distDir: '.next',
    });
    expect(API_PREFIX).toBe('/api');
  });

  it('takes the server port and the build folder from the environment, not PORT', () => {
    const forwarding = serverForwarding({
      AGENT_BOARD_SERVER_PORT: '5000',
      PORT: '4310',
      AGENT_BOARD_BOARD_DIST: '.x',
    });
    expect(forwarding.rewrites[0]?.destination).toBe('http://127.0.0.1:5000/:path*');
    expect(forwarding.distDir).toBe('.x');
  });

  it('keeps a quiet live stream open longer than Next’s 30 s, with a real number since 0 means 30 s', () => {
    expect(PROXY_TIMEOUT_MS).toBeGreaterThan(30_000);
    expect(PROXY_TIMEOUT_MS).toBe(86_400_000);
  });

  it('forwards bodies as large as the server takes', () => {
    expect(PROXY_MAX_BODY).toBe('140mb');
  });
});
