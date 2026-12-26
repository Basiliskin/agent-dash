// The routine writer's session gets none of the variables the board's files name as holding secrets.
import { afterAll, beforeAll, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { bootApp, type BootedApp } from './boot-app.test.js';

const dir = mkdtempSync(join(tmpdir(), 'writer-secrets-'));
let booted: BootedApp;

beforeAll(async () => {
  const claude = join(dir, 'claude');
  writeFileSync(claude, `#!/bin/sh\nenv > '${dir}/env'\nexit 1\n`, { mode: 0o755 });
  const folder = (name: string, file: object) => {
    mkdirSync(join(dir, name));
    writeFileSync(join(dir, name, 'one.json'), JSON.stringify(file));
    return join(dir, name);
  };
  booted = await bootApp({
    CLAUDE_BIN: claude,
    AGENT_BOARD_TOOLS_DIR: folder('tools', { env: { TOKEN: 'TEST_TOOL_SECRET' } }),
    AGENT_BOARD_WEBHOOKS_DIR: folder('webhooks', { secretEnv: 'TEST_WEBHOOK_SECRET' }),
    AGENT_BOARD_SERVICES_DIR: folder('services', { admin: { variable: 'TEST_SERVICE_SECRET' } }),
    TEST_TOOL_SECRET: 'canary',
    TEST_WEBHOOK_SECRET: 'canary',
    TEST_SERVICE_SECRET: 'canary',
    TEST_PLAIN: 'passed on',
  });
});

afterAll(async () => {
  await booted.app.close();
});

it('starts claude without the secret variables, and with the others', async () => {
  await fetch(`${booted.url}/routines/writer`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ messages: [{ from: 'user', text: 'My reviews, daily' }] }),
  });
  const env = readFileSync(join(dir, 'env'), 'utf8');
  expect(env).toContain('TEST_PLAIN=passed on');
  expect(env).not.toMatch(/TEST_\w+_SECRET|canary/);
});
