import { describe, expect, it } from 'vitest';
import { RandomIds, SystemClock } from './system.js';

describe(SystemClock.name, () => {
  it('returns the current time as an ISO timestamp', () => {
    const before = Date.now();
    const now = Date.parse(new SystemClock().now());
    expect(now).toBeGreaterThanOrEqual(before);
    expect(now).toBeLessThanOrEqual(Date.now());
  });
});

describe(RandomIds.name, () => {
  it('returns a different UUID each time', () => {
    const ids = new RandomIds();
    const [a, b] = [ids.next(), ids.next()];
    expect(a).toMatch(/^[0-9a-f-]{36}$/);
    expect(a).not.toBe(b);
  });
});
