import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GhLogin } from './gh-login.js';

const FAKE = join(import.meta.dirname, '../../test-support/fake-gh.mjs');

function answer(value: unknown): void {
  const file = join(mkdtempSync(join(tmpdir(), 'gh-')), 'answers.json');
  writeFileSync(file, JSON.stringify({ 'auth status': value }));
  vi.stubEnv('FAKE_GH_ANSWERS', file);
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe(GhLogin.name, () => {
  it('is connected when gh is signed in, even with another login broken', async () => {
    answer('✓ Logged in');
    expect(await new GhLogin(FAKE).check()).toBe('connected');
    answer({ fail: 'github.com\n  ✓ Logged in to github.com account me\nold.example\n  X Failed to log in' });
    expect(await new GhLogin(FAKE).check()).toBe('connected');
  });

  it('is not connected without gh or without a login', async () => {
    expect(await new GhLogin('/no/such/gh').check()).toMatchObject({ state: 'not_connected' });
    answer({ fail: 'You are not logged into any GitHub hosts. To log in, run: gh auth login' });
    expect(await new GhLogin(FAKE).check()).toEqual({ state: 'not_connected', why: 'gh is not signed in.' });
  });

  it('has failed when its login is broken', async () => {
    answer({ fail: 'X Failed to log in to github.com: the token is invalid' });
    expect(await new GhLogin(FAKE).check()).toMatchObject({
      state: 'failed',
      why: 'X Failed to log in to github.com: the token is invalid',
    });
    answer({ fail: '' });
    expect(await new GhLogin(FAKE).check()).toMatchObject({
      state: 'failed',
      why: expect.stringContaining('Command failed') as unknown,
    });
  });
});
