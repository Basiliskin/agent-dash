import { describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FileWebhookCatalog } from './file-webhook-catalog.js';

function webhooksDir(files: Record<string, unknown>): string {
  const dir = mkdtempSync(join(tmpdir(), 'webhooks-'));
  for (const [name, content] of Object.entries(files)) writeFileSync(join(dir, name), JSON.stringify(content));
  return dir;
}

function secretsDir(): string {
  return join(mkdtempSync(join(tmpdir(), 'data-')), 'webhook-secrets');
}

const card = { title: 'Build failed', goal: 'Find why', agent: 'investigator', work: 'general' };

describe(FileWebhookCatalog.name, () => {
  it('reads each webhook with the secret from the environment variable it names', async () => {
    const dir = webhooksDir({ 'build-failed.json': { ...card, secretEnv: 'BUILD_HOOK_SECRET' } });
    expect(await new FileWebhookCatalog(dir, '/repo', { BUILD_HOOK_SECRET: 's3cret' }, secretsDir()).list()).toEqual([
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

  it('lists a webhook with no secret yet, or whose environment secret is not set, with the reason', async () => {
    const dir = webhooksDir({
      'a.json': card,
      'b.json': { ...card, secretEnv: 'UNSET' },
      'c.json': { ...card, secretEnv: 'EMPTY' },
    });
    expect(await new FileWebhookCatalog(dir, '/repo', { EMPTY: '' }, secretsDir()).list()).toEqual([
      { name: 'a', problem: 'webhooks/a.json: it has no secret yet: make one on the Schedules page' },
      { name: 'b', problem: "webhooks/b.json: its secret UNSET is not set in the server's environment" },
      { name: 'c', problem: "webhooks/c.json: its secret EMPTY is not set in the server's environment" },
    ]);
  });

  it('writes a webhook from the page with a secret the board keeps outside the repo, then deletes both', async () => {
    const dir = webhooksDir({});
    const secrets = secretsDir();
    const catalog = new FileWebhookCatalog(dir, '/repo', {}, secrets);
    const secret = await catalog.makeSecret('build-failed');
    await catalog.save('build-failed', {
      title: 'Build failed',
      goal: 'Find why',
      work: 'general',
      agent: 'investigator',
    });
    expect(JSON.parse(readFileSync(join(dir, 'build-failed.json'), 'utf8'))).toEqual(card);
    expect(statSync(join(secrets, 'build-failed')).mode & 0o777).toBe(0o600);
    expect(await catalog.list()).toEqual([
      { name: 'build-failed', webhook: expect.objectContaining({ secret }) as unknown },
    ]);
    expect(await catalog.secretEnv('build-failed')).toBeUndefined();
    const renewed = await catalog.makeSecret('build-failed');
    expect([renewed.length, renewed === secret]).toEqual([32, false]);
    await catalog.remove('build-failed');
    expect([existsSync(join(dir, 'build-failed.json')), existsSync(join(secrets, 'build-failed'))]).toEqual([
      false,
      false,
    ]);
  });

  it('keeps the secretEnv a hand-written file names, and leaves repo work, the default, out of the file', async () => {
    const dir = webhooksDir({ 'deploy.json': { ...card, secretEnv: 'DEPLOY_SECRET' }, 'broken.json': 'not json' });
    writeFileSync(join(dir, 'broken.json'), '{');
    const catalog = new FileWebhookCatalog(dir, '/repo', {}, secretsDir());
    await catalog.save('deploy', { title: 'Deploy', goal: 'Watch it', work: 'repo', template: 'build' });
    expect(JSON.parse(readFileSync(join(dir, 'deploy.json'), 'utf8'))).toEqual({
      secretEnv: 'DEPLOY_SECRET',
      title: 'Deploy',
      goal: 'Watch it',
      template: 'build',
    });
    expect(await catalog.secretEnv('deploy')).toBe('DEPLOY_SECRET');
    expect(await catalog.secretEnv('broken')).toBeUndefined();
    expect(await catalog.secretEnv('ghost')).toBeUndefined();
  });

  it('writes no file the reader would refuse, and no file or secret outside its folder', async () => {
    const dir = webhooksDir({});
    const catalog = new FileWebhookCatalog(dir, '/repo', {}, secretsDir());
    await expect(catalog.save('a', { title: ' ', goal: 'g', work: 'repo' })).rejects.toThrow('needs "title"');
    expect(existsSync(join(dir, 'a.json'))).toBe(false);
    await expect(catalog.save('../a', { title: 't', goal: 'g', work: 'repo' })).rejects.toThrow(
      'cannot be a file name',
    );
    await expect(catalog.makeSecret('../a')).rejects.toThrow('cannot be a file name');
    await expect(catalog.makeSecret('.a')).rejects.toThrow('cannot be a file name');
    await expect(catalog.remove('ghost')).rejects.toThrow('ENOENT');
  });

  it('keeps a secret it is given, and writes the variable a restored webhook names for its secret', async () => {
    const dir = webhooksDir({});
    const secrets = secretsDir();
    const catalog = new FileWebhookCatalog(dir, '/repo', { CI_SECRET: 'from-env' }, secrets);
    await catalog.keepSecret('sentry', 'old-secret');
    await catalog.save('sentry', { title: 'T', goal: 'G', work: 'repo' });
    await catalog.save('ci', { title: 'T', goal: 'G', work: 'repo' }, 'CI_SECRET');
    expect(readFileSync(join(secrets, 'sentry'), 'utf8')).toBe('old-secret');
    expect(statSync(join(secrets, 'sentry')).mode & 0o777).toBe(0o600);
    const listed = await catalog.list();
    expect(listed.map((f) => ('webhook' in f ? [f.name, f.webhook.secret] : [f.name]))).toEqual([
      ['ci', 'from-env'],
      ['sentry', 'old-secret'],
    ]);
  });

  it('drops the variable a webhook named for its secret when told to leave the secret to the board', async () => {
    const dir = webhooksDir({ 'ci.json': { ...card, secretEnv: 'CI_SECRET' } });
    const secrets = secretsDir();
    const catalog = new FileWebhookCatalog(dir, '/repo', { CI_SECRET: 'from-env' }, secrets);
    await catalog.keepSecret('ci', 'kept');
    await catalog.save('ci', { title: 'T', goal: 'G', work: 'repo' }, null);
    expect(await catalog.secretEnv('ci')).toBeUndefined();
    const listed = await catalog.list();
    expect(listed.map((f) => ('webhook' in f ? f.webhook.secret : f.problem))).toEqual(['kept']);
  });
});
