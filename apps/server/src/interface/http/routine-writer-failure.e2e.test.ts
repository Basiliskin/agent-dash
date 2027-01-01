// A routine writer session that fails: the page gets the reason claude gave, never the prompt.
import { afterAll, beforeAll, expect, it } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { bootApp, type BootedApp } from './boot-app.test.js';

let booted: BootedApp;

beforeAll(async () => {
  const dir = mkdtempSync(join(tmpdir(), 'writer-failure-'));
  const claude = join(dir, 'claude');
  const result = '{"type":"result","is_error":true,"result":"Not logged in · Please run /login"}';
  writeFileSync(claude, `#!/bin/sh\necho '${result}'\nexit 1\n`, { mode: 0o755 });
  booted = await bootApp({
    CLAUDE_BIN: claude,
    AGENT_BOARD_ROUTINES_DIR: join(dir, 'routines'),
    AGENT_BOARD_TOOLS_DIR: join(dir, 'none'),
  });
});

afterAll(async () => {
  await booted.app.close();
});

it('answers 409 with the reason claude gave', async () => {
  const response = await fetch(`${booted.url}/routines/writer`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ messages: [{ from: 'user', text: 'My reviews, daily' }] }),
  });
  expect(response.status).toBe(409);
  expect(((await response.json()) as { message: string }).message).toBe(
    'The routine writer could not answer: The drafting session failed: Not logged in · Please run /login',
  );
});
