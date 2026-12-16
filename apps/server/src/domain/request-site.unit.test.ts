import { describe, expect, it } from 'vitest';
import { crossSiteWrite } from './request-site.js';

describe(crossSiteWrite.name, () => {
  it('refuses a write a browser marks as sent from another site, or from another port on this machine', () => {
    expect(crossSiteWrite('POST', 'cross-site', undefined, undefined)).toBe(true);
    expect(crossSiteWrite('put', ' Same-Site ', 'http://localhost:8080', undefined)).toBe(true);
    expect(crossSiteWrite('DELETE', 'cross-site', 'http://localhost:4311', undefined)).toBe(true);
  });

  it('refuses a write whose Origin names a foreign host, null, or something that is not a URL', () => {
    expect(crossSiteWrite('POST', undefined, 'https://evil.example', undefined)).toBe(true);
    expect(crossSiteWrite('POST', 'same-origin', 'https://evil.example', undefined)).toBe(true);
    expect(crossSiteWrite('POST', undefined, 'null', undefined)).toBe(true);
    expect(crossSiteWrite('POST', undefined, 'file://', undefined)).toBe(true);
  });

  it('lets the board’s own pages write, on this machine or the remote host', () => {
    expect(crossSiteWrite('POST', 'same-origin', 'http://localhost:4310', undefined)).toBe(false);
    expect(crossSiteWrite('PATCH', 'same-origin', 'https://mac.tail.ts.net', 'mac.tail.ts.net')).toBe(false);
    expect(crossSiteWrite('POST', 'none', undefined, undefined)).toBe(false);
  });

  it('lets callers that are not browsers write, since they send neither header', () => {
    expect(crossSiteWrite('POST', undefined, undefined, undefined)).toBe(false);
  });

  it('never refuses a read, whoever sent it', () => {
    expect(crossSiteWrite('GET', 'cross-site', 'https://evil.example', undefined)).toBe(false);
    expect(crossSiteWrite('head', 'cross-site', undefined, undefined)).toBe(false);
    expect(crossSiteWrite('OPTIONS', 'cross-site', undefined, undefined)).toBe(false);
    expect(crossSiteWrite(undefined, 'cross-site', 'https://evil.example', undefined)).toBe(false);
  });
});
