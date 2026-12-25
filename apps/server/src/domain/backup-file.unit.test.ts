import { describe, expect, it } from 'vitest';
import { readBackupFile, readSecrets } from './backup-file.js';
import { FILE } from './backup-fixtures.test.js';

/** The fixture as plain JSON, with one part replaced. */
function withPart(key: string, value: unknown): unknown {
  return { ...(JSON.parse(JSON.stringify(FILE)) as Record<string, unknown>), [key]: value };
}

const project = (change: Record<string, unknown>) => withPart('projects', [{ ...FILE.projects?.[0], ...change }]);

describe('readBackupFile', () => {
  it('reads back every part a backup holds', () => {
    expect(readBackupFile(JSON.parse(JSON.stringify(FILE)))).toEqual(FILE);
  });

  it('reads a backup of only some parts', () => {
    const only = { format: 'agent-board-backup', version: 1, madeAt: 'x', schedules: [] };
    expect(readBackupFile(only)).toEqual(only);
  });

  it('refuses a file that is not a backup this board can read', () => {
    expect(() => readBackupFile([])).toThrow('The file must be an object');
    expect(() => readBackupFile(null)).toThrow('The file must be an object');
    expect(() => readBackupFile({ format: 'other' })).toThrow('This is not an Agent Board backup');
    expect(() => readBackupFile({ format: 'agent-board-backup', version: 2 })).toThrow('made by a newer board');
    expect(() => readBackupFile(withPart('madeAt', 3))).toThrow('madeAt must be text');
  });

  it('says where a part is not shaped as the board writes it', () => {
    expect(() => readBackupFile(withPart('settings', { auto: 'yes', limits: { defaults: {}, agents: {} } }))).toThrow(
      'settings.auto must be true or false',
    );
    expect(() =>
      readBackupFile(withPart('settings', { auto: true, limits: { defaults: { maxTurns: '8' }, agents: {} } })),
    ).toThrow('settings.limits.defaults.maxTurns must be a number');
    expect(() => readBackupFile(withPart('projects', {}))).toThrow('projects must be a list');
    expect(() => readBackupFile(project({ name: 1 }))).toThrow('projects[0].name must be text');
    expect(() => readBackupFile(project({ toolchains: [1] }))).toThrow('projects[0].toolchains[0] must be text');
    expect(() => readBackupFile(project({ services: 'mysql' }))).toThrow('projects[0].services must be a list');
    expect(readBackupFile(project({ services: undefined })).projects?.[0]).not.toHaveProperty('services');
    expect(() => readBackupFile(project({ review: { steps: [], strictness: 'hard' } }))).toThrow(
      'projects[0].review.strictness must be light, normal or strict',
    );
    expect(() => readBackupFile(project({ issues: { on: true, chain: 'build', jira: { site: 's' } } }))).toThrow(
      'projects[0].issues.jira.key must be text',
    );
  });

  it('checks each schedule’s and webhook’s card, and the variable a webhook’s secret is in', () => {
    const fields = { title: 'T', goal: 'G', work: 'repo' };
    expect(() => readBackupFile(withPart('schedules', [{ name: 'n', fields }]))).toThrow(
      'schedules[0].fields.cron must be text',
    );
    expect(() => readBackupFile(withPart('webhooks', [{ name: 'w', fields: { ...fields, work: 'x' } }]))).toThrow(
      'webhooks[0].fields.work must be repo or general',
    );
    expect(() => readBackupFile(withPart('webhooks', [{ name: 'w', fields: { ...fields, agent: 2 } }]))).toThrow(
      'webhooks[0].fields.agent must be text',
    );
    expect(() => readBackupFile(withPart('webhooks', [{ name: 'w', secretEnv: 'A-B', fields }]))).toThrow(
      "webhooks[0].secretEnv: A-B cannot be a variable's name",
    );
  });

  it('checks the locked secrets’ shape, and opens only scrypt-locked ones', () => {
    const sealed = FILE.secrets;
    expect(() => readBackupFile(withPart('secrets', { ...sealed, kdf: 'argon2' }))).toThrow('only scrypt-locked');
    expect(() => readBackupFile(withPart('secrets', { ...sealed, n: 1.5 }))).toThrow('secrets.n must be a count');
    expect(() => readBackupFile(withPart('secrets', { ...sealed, n: 3 }))).toThrow('secrets.n must be a power of two');
    expect(() => readBackupFile(withPart('secrets', { ...sealed, n: 1 }))).toThrow('secrets.n must be a power of two');
    expect(() => readBackupFile(withPart('secrets', { ...sealed, r: 0 }))).toThrow('secrets.r must be a count');
    expect(() => readBackupFile(withPart('secrets', { ...sealed, p: '1' }))).toThrow('secrets.p must be a count');
    expect(() => readBackupFile(withPart('secrets', { ...sealed, tag: 5 }))).toThrow('secrets.tag must be text');
  });
});

describe('readSecrets', () => {
  it('reads the webhook secrets and the env file’s values', () => {
    const secrets = { webhooks: { sentry: 's' }, env: { TOKEN: 't' } };
    expect(readSecrets(secrets)).toEqual(secrets);
  });

  it('refuses values that are not text and names no variable can have', () => {
    expect(() => readSecrets({ webhooks: { sentry: 1 }, env: {} })).toThrow('secrets.webhooks.sentry must be text');
    expect(() => readSecrets({ webhooks: {}, env: { 'A B': 'x' } })).toThrow("A B cannot be a variable's name");
    expect(() => readSecrets('x')).toThrow('The secrets must be an object');
  });
});
