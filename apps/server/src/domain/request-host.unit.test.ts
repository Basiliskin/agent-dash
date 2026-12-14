import { describe, expect, it } from 'vitest';
import { hostname, isAllowedHost, requestHostAllowed } from './request-host.js';

describe(hostname.name, () => {
  it('gives the name without its port, in lower case', () => {
    expect(hostname(' MAC.tail.ts.net:443 ')).toBe('mac.tail.ts.net');
    expect(hostname('[fd7a::1]:443')).toBe('fd7a::1');
    expect(hostname('localhost')).toBe('localhost');
  });
});

describe(isAllowedHost.name, () => {
  it('allows localhost and 127.0.0.1 on any port, in any case', () => {
    expect(isAllowedHost('localhost:4310', undefined)).toBe(true);
    expect(isAllowedHost('127.0.0.1', undefined)).toBe(true);
    expect(isAllowedHost('LOCALHOST', undefined)).toBe(true);
    expect(isAllowedHost(' localhost ', undefined)).toBe(true);
  });

  it('refuses any other host, a missing or empty one, and ::1', () => {
    expect(isAllowedHost('evil.example', undefined)).toBe(false);
    expect(isAllowedHost('localhost.evil.example:4311', undefined)).toBe(false);
    expect(isAllowedHost(undefined, undefined)).toBe(false);
    expect(isAllowedHost('', undefined)).toBe(false);
    expect(isAllowedHost(':4311', undefined)).toBe(false);
    expect(isAllowedHost('[::1]:4311', undefined)).toBe(false);
  });

  it('allows the remote host only when it is set', () => {
    expect(isAllowedHost('mac.tail.ts.net', 'mac.tail.ts.net')).toBe(true);
    expect(isAllowedHost('MAC.tail.ts.net:443', 'mac.TAIL.ts.net')).toBe(true);
    expect(isAllowedHost('mac.tail.ts.net', undefined)).toBe(false);
    expect(isAllowedHost('[fd7a::1]:443', 'fd7a::1')).toBe(true);
  });
});

describe(requestHostAllowed.name, () => {
  it('allows a local Host with no forwarded host, or with an allowed one', () => {
    expect(requestHostAllowed('localhost:4311', undefined, undefined)).toBe(true);
    expect(requestHostAllowed('127.0.0.1:4311', 'localhost:4310', undefined)).toBe(true);
    expect(requestHostAllowed('127.0.0.1:4311', 'mac.tail.ts.net', 'mac.tail.ts.net')).toBe(true);
  });

  it('refuses when Host is foreign, even with a local forwarded host', () => {
    expect(requestHostAllowed('evil.example:4311', 'localhost', undefined)).toBe(false);
    expect(requestHostAllowed(undefined, 'localhost', undefined)).toBe(false);
  });

  it('refuses when any forwarded host is foreign', () => {
    expect(requestHostAllowed('127.0.0.1:4311', 'evil.example', undefined)).toBe(false);
    expect(requestHostAllowed('127.0.0.1:4311', 'localhost, evil.example', undefined)).toBe(false);
    expect(requestHostAllowed('127.0.0.1:4311', 'mac.tail.ts.net', undefined)).toBe(false);
  });
});
