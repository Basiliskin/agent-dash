import { describe, expect, it } from 'vitest';
import { createProject, archiveProject, setProjectColor } from '../domain/project.js';
import { backupApp } from './backup-fakes.test.js';

const CARD = { title: 'T', goal: 'G', work: 'repo' as const };

function withBoard() {
  const t = backupApp();
  const ctx = t.app.cards.context();
  const made = createProject({ name: 'rentbook', description: 'Rentals', folder: '/code/rentbook' }, ctx);
  t.app.projectStore.save(made);
  t.app.projectStore.save(setProjectColor(made.project, '#ea580c', ctx));
  const old = createProject({ name: 'old', description: '', folder: '/code/old' }, ctx);
  t.app.projectStore.save(archiveProject(old.project, true, ctx));
  return t;
}

describe('TriggerFiles', () => {
  it('reads the schedule and webhook files as a backup holds them, leaving out those that cannot be read', async () => {
    const t = withBoard();
    await t.app.schedules.save('nightly', { ...CARD, cron: '0 3 * * *', template: 'audit' });
    t.app.schedules.files.push({ name: 'broken', problem: 'it is not JSON' });
    await t.webhooks.keepSecret('sentry', 'kept');
    await t.webhooks.save('sentry', CARD);
    await t.webhooks.save('ci', { ...CARD, work: 'general' }, 'CI_SECRET');
    t.webhooks.files.push({ name: 'bad', problem: 'its secret X is not set' });
    expect(await t.triggers.scheduleFields()).toEqual([
      { name: 'nightly', fields: { ...CARD, cron: '0 3 * * *', template: 'audit' } },
    ]);
    expect(await t.triggers.webhookFields()).toEqual([
      { name: 'sentry', fields: CARD },
      { name: 'ci', secretEnv: 'CI_SECRET', fields: { ...CARD, work: 'general' } },
    ]);
    expect(await t.triggers.problems(new Set(['broken', 'bad', 'nightly']))).toEqual([
      'broken: it is not JSON',
      'bad: its secret X is not set',
    ]);
  });
});

describe('BoardSettingsReader', () => {
  it('reads Auto, the limits and the active projects', async () => {
    const t = withBoard();
    t.limits.current = { defaults: { maxTurns: 9 }, agents: {} };
    const board = await t.reader.settings();
    expect(board).toMatchObject({ auto: true, limits: { defaults: { maxTurns: 9 } }, schedules: [], webhooks: [] });
    expect(board.projects).toEqual([
      {
        id: expect.any(String) as string,
        name: 'rentbook',
        description: 'Rentals',
        folder: '/code/rentbook',
        color: '#ea580c',
        issues: { on: true, chain: 'build' },
        toolServers: [],
        toolchains: [],
        buildPerTask: false,
        services: [],
        review: { steps: [], strictness: 'normal' },
      },
    ]);
  });

  it('leaves out a colour the user never picked', async () => {
    const t = backupApp();
    t.app.projectStore.save(createProject({ name: 'x', description: '', folder: '/x' }, t.app.cards.context()));
    expect((await t.reader.settings()).projects[0]).not.toHaveProperty('color');
  });
});

describe('BoardSecrets', () => {
  it('reads the secrets the board keeps and its env file, and locks and opens them', async () => {
    const t = withBoard();
    await t.webhooks.keepSecret('sentry', 'kept');
    await t.webhooks.save('sentry', CARD);
    await t.webhooks.save('ci', CARD, 'CI_SECRET');
    t.envFile.values = { TOKEN: 't' };
    const secrets = { webhooks: { sentry: 'kept' }, env: { TOKEN: 't' } };
    expect(await t.secrets.read()).toEqual(secrets);
    const sealed = await t.secrets.seal('a long passphrase');
    expect(await t.secrets.open(sealed, 'a long passphrase')).toEqual(secrets);
    await expect(t.secrets.open(sealed, 'wrong passphrase')).rejects.toThrow('That passphrase does not open');
  });

  it('refuses secrets that open but cannot be read', async () => {
    const t = backupApp();
    const sealed = (data: string) => ({ kdf: 'scrypt' as const, n: 2, r: 1, p: 1, salt: 'p', iv: '', tag: '', data });
    await expect(t.secrets.open(sealed('not json'), 'p')).rejects.toThrow('This backup’s secrets cannot be read');
    await expect(t.secrets.open(sealed('{"webhooks":{},"env":{"A B":"x"}}'), 'p')).rejects.toThrow(
      "A B cannot be a variable's name",
    );
  });

  it('writes the env file and gives a webhook back its secret, only when the webhook is on this board', async () => {
    const t = backupApp();
    await t.secrets.writeEnv({ TOKEN: 't' });
    await expect(t.secrets.restoreWebhook('sentry', 'old')).rejects.toThrow('its webhook was not restored');
    expect(t.webhooks.secrets.has('sentry')).toBe(false);
    await t.webhooks.save('sentry', CARD);
    await t.secrets.restoreWebhook('sentry', 'old');
    expect(t.envFile.values).toEqual({ TOKEN: 't' });
    expect(t.webhooks.secrets.get('sentry')).toBe('old');
  });
});
