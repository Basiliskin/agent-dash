import { describe, expect, it } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FileWebhookCatalog } from './file-webhook-catalog.js';

function webhooksDir(files: Record<string, unknown>): string {
  const dir = mkdtempSync(join(tmpdir(), 'webhooks-'));
  for (const [name, content] of Object.entries(files)) writeFileSync(join(dir, name), JSON.stringify(content));
  return dir;
}

const card = { title: 'Build failed', goal: 'Find why', agent: 'investigator', work: 'general' };

describe(FileWebhookCatalog.name, () => {
  it('reads each webhook with the secret from the environment variable it names', async () => {
    const dir = webhooksDir({ 'build-failed.json': { ...card, secretEnv: 'BUILD_HOOK_SECRET' } });
    expect(await new FileWebhookCatalog(dir, '/repo', { BUILD_HOOK_SECRET: 's3cret' }).list()).toEqual([
      {
        name: 'build-failed',
        webhook: {
          name: 'build-failed',
          secretEnv: 'BUILD_HOOK_SECRET',
          secret: 's3cret',
          card: { title: 'Build failed', goal: 'Find why', agent: 'investigator', work: { kind: 'general' } },
        },
      },
    ]);
  });

  it('lists a webhook with no secret named, or whose secret is not set, with the reason', async () => {
    const dir = webhooksDir({
      'a.json': card,
      'b.json': { ...card, secretEnv: 'UNSET' },
      'c.json': { ...card, secretEnv: 'EMPTY' },
    });
    expect(await new FileWebhookCatalog(dir, '/repo', { EMPTY: '' }).list()).toEqual([
      { name: 'a', problem: 'webhooks/a.json: needs "secretEnv": a line of text' },
      { name: 'b', problem: "webhooks/b.json: its secret UNSET is not set in the server's environment" },
      { name: 'c', problem: "webhooks/c.json: its secret EMPTY is not set in the server's environment" },
    ]);
  });
});
