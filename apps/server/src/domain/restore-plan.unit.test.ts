import { describe, expect, it } from 'vitest';
import type { BackupFile } from '@agent-board/events';
import type { BackupSecrets } from './backup-file.js';
import type { BoardSettings } from './backup.js';
import { FILE, NEW_BOARD, OLD_BOARD, OLD_SECRETS, RENTBOOK } from './backup-fixtures.test.js';
import { restoreItems } from './restore-items.js';
import { restorePlan, restoreTodo, type RestoreStep } from './restore-plan.js';

const NO_SECRETS: BackupSecrets = { webhooks: {}, env: {} };

/** The plan for the keys taken, from a preview made as the restore makes it. */
function plan(
  keys: (string | { key: string; folder: string })[],
  here: BoardSettings = NEW_BOARD,
  secrets?: BackupSecrets,
  file: BackupFile = FILE,
) {
  const compare = secrets && { backup: secrets, here: NO_SECRETS };
  const items = restoreItems(file, here, compare, new Map());
  const takes = keys.map((k) => (typeof k === 'string' ? { key: k } : k));
  return restorePlan({ file, here, ...(secrets && { secrets }), items }, takes);
}

describe('restorePlan', () => {
  it('restores settings, projects, then schedules and webhooks, in the backup’s order', () => {
    const { steps, refused } = plan([
      'webhook:sentry',
      'schedule:nightly',
      { key: 'project:rentbook', folder: ' /w/rentbook ' },
      'limits:agent:builder',
      'limits:defaults',
      'auto',
    ]);
    expect(refused).toEqual([]);
    expect(steps).toEqual([
      { kind: 'auto', name: 'Auto', on: true },
      { kind: 'default-limits', name: 'Default limits', values: { maxTurns: 80, taskCostUsd: 2 } },
      { kind: 'agent-limits', name: 'builder’s limits', agent: 'builder', values: { timeLimitMinutes: 30 } },
      { kind: 'project', name: 'rentbook', project: RENTBOOK, folder: '/w/rentbook' },
      { kind: 'schedule', name: 'nightly', fields: FILE.schedules?.[0]?.fields, created: true },
      { kind: 'webhook', name: 'sentry', webhook: FILE.webhooks?.[0], created: true, newSecret: true },
    ]);
  });

  it('changes a project this board has in place, in its own folder, and skips what is the same', () => {
    const here = { ...OLD_BOARD, projects: [{ ...RENTBOOK, color: '#000000', folder: '/mine', id: 'p9' }] };
    const { steps } = plan(['project:rentbook', 'schedule:nightly', 'webhook:ci'], here);
    expect(steps).toEqual([{ kind: 'project', name: 'rentbook', project: RENTBOOK, hereId: 'p9', folder: '/mine' }]);
    const changed = {
      ...here,
      schedules: [{ name: 'nightly', fields: { cron: '1 1 * * *', title: 'T', goal: 'G', work: 'repo' as const } }],
    };
    expect(plan(['schedule:nightly'], changed).steps).toMatchObject([{ kind: 'schedule', created: false }]);
    const hook = { ...here, webhooks: [{ name: 'ci', fields: { title: 'T', goal: 'G', work: 'repo' as const } }] };
    expect(plan(['webhook:ci'], hook).steps).toMatchObject([{ kind: 'webhook', created: false }]);
  });

  it('refuses a new project without a folder, and a key the backup does not hold', () => {
    const { steps, refused } = plan(['project:rentbook', 'project:gone', 'nonsense']);
    expect(steps).toEqual([]);
    expect(refused).toEqual([
      { name: 'project:gone', reason: 'the backup holds no such thing' },
      { name: 'nonsense', reason: 'the backup holds no such thing' },
      { name: 'rentbook', reason: 'its folder is not on this Mac: clone it, then give its folder' },
    ]);
  });

  it('writes the env file once, then the webhook secrets, last', () => {
    const { steps } = plan(
      ['env:ATLASSIAN_TOKEN', 'webhook-secret:sentry', 'webhook:sentry', 'env:AGENT_BOARD_REMOTE_HOST'],
      NEW_BOARD,
      OLD_SECRETS,
    );
    expect(steps.map((s) => s.kind)).toEqual(['webhook', 'env', 'webhook-secret']);
    expect(steps[1]).toEqual({
      kind: 'env',
      name: 'the env file (AGENT_BOARD_REMOTE_HOST, ATLASSIAN_TOKEN)',
      values: OLD_SECRETS.env,
    });
    expect(steps[2]).toEqual({
      kind: 'webhook-secret',
      name: 'sentry’s webhook secret',
      webhook: 'sentry',
      secret: 'old-sentry-secret',
    });
  });

  it('gives a webhook secret only to a webhook whose secret this board keeps', () => {
    const secrets = { webhooks: { sentry: 's', ci: 'c', gone: 'g' }, env: {} };
    expect(plan(['webhook-secret:sentry'], NEW_BOARD, secrets).refused).toEqual([
      { name: 'sentry’s webhook secret', reason: 'its webhook is not on this board: restore the webhook too' },
    ]);
    expect(plan(['webhook-secret:ci', 'webhook:ci'], NEW_BOARD, secrets).refused).toEqual([
      { name: 'ci’s webhook secret', reason: 'its webhook takes its secret from CI_HOOK_SECRET' },
    ]);
    const here = {
      ...NEW_BOARD,
      webhooks: [{ name: 'gone', fields: { title: 'T', goal: 'G', work: 'repo' as const } }],
    };
    expect(plan(['webhook-secret:gone'], here, secrets).steps).toEqual([
      { kind: 'webhook-secret', name: 'gone’s webhook secret', webhook: 'gone', secret: 'g' },
    ]);
  });

  it('refuses an item of a kind it does not know', () => {
    const item = { key: 'tool:x', group: 'settings', name: 'x', backup: '', kind: 'new', take: true } as const;
    expect(restorePlan({ file: FILE, here: NEW_BOARD, items: [item] }, [{ key: 'tool:x' }]).refused).toEqual([
      { name: 'x', reason: 'the backup holds no such thing' },
    ]);
  });

  it('restores no secret while they are locked', () => {
    const items = restoreItems(FILE, NEW_BOARD, { backup: OLD_SECRETS, here: NO_SECRETS }, new Map());
    const { refused } = restorePlan({ file: FILE, here: NEW_BOARD, items }, [
      { key: 'env:ATLASSIAN_TOKEN' },
      { key: 'webhook-secret:sentry' },
    ]);
    expect(refused.map((r) => r.reason)).toEqual([
      'the backup’s secrets are locked',
      'the backup’s secrets are locked',
    ]);
  });

  it('has nothing to restore from a part the file no longer holds', () => {
    const items = restoreItems(
      FILE,
      NEW_BOARD,
      undefined,
      new Map([['/Users/me/code/rentbook', { status: 'found', path: '/x' }]]),
    );
    const empty: BackupFile = { format: 'agent-board-backup', version: 1, madeAt: 'x' };
    const keys = ['auto', 'limits:defaults', 'project:rentbook', 'schedule:nightly', 'webhook:sentry'].map((key) => ({
      key,
      folder: '/x',
    }));
    expect(restorePlan({ file: empty, here: NEW_BOARD, items }, keys)).toEqual({ steps: [], refused: [] });
    const noAgent = { ...FILE, settings: { auto: true, limits: { defaults: {}, agents: {} } } };
    expect(restorePlan({ file: noAgent, here: NEW_BOARD, items }, [{ key: 'limits:agent:builder' }]).steps).toEqual([
      { kind: 'agent-limits', name: 'builder’s limits', agent: 'builder', values: {} },
    ]);
  });
});

describe('restoring a webhook whose secret is kept elsewhere here', () => {
  const ENV_HOOK = {
    name: 'sentry',
    secretEnv: 'SENTRY_SECRET',
    fields: { title: 'T', goal: 'G', work: 'repo' as const },
  };
  const here = { ...NEW_BOARD, webhooks: [ENV_HOOK] };

  it('leaves the secret to the board when the backup’s webhook keeps none in a variable', () => {
    const { steps } = plan(['webhook:sentry', 'webhook-secret:sentry'], here, OLD_SECRETS);
    expect(steps).toMatchObject([
      { kind: 'webhook', name: 'sentry', created: false, newSecret: true },
      { kind: 'webhook-secret', webhook: 'sentry', secret: 'old-sentry-secret' },
    ]);
  });

  it('keeps the variable, and refuses the secret, when the webhook itself is not taken', () => {
    expect(plan(['webhook-secret:sentry'], here, OLD_SECRETS).refused).toEqual([
      { name: 'sentry’s webhook secret', reason: 'its webhook takes its secret from SENTRY_SECRET' },
    ]);
  });

  it('makes no new secret for a webhook whose secret stays in a variable', () => {
    const ci = { ...NEW_BOARD, webhooks: [{ ...ENV_HOOK, name: 'ci', secretEnv: 'OTHER' }] };
    expect(plan(['webhook:ci'], ci).steps).toMatchObject([{ kind: 'webhook', created: false, newSecret: false }]);
  });
});

describe('restoreTodo', () => {
  const hook = (name: string, created: boolean, secretEnv?: string): RestoreStep => ({
    kind: 'webhook',
    name,
    created,
    newSecret: created && secretEnv === undefined,
    webhook: {
      name,
      ...(secretEnv === undefined ? {} : { secretEnv }),
      fields: { title: 'T', goal: 'G', work: 'repo' },
    },
  });

  it('asks for a new secret to be given to the sender of each new webhook the board made one for', () => {
    const done = [hook('sentry', true), hook('ci', true, 'CI'), hook('old', false), hook('back', true)];
    const secret: RestoreStep = { kind: 'webhook-secret', name: 'x', webhook: 'back', secret: 's' };
    expect(restoreTodo(FILE, [...done, secret])).toEqual([
      'Give the sender of the sentry webhook its new secret, shown on the Schedules page.',
    ]);
  });

  it('asks for the new secret of a webhook whose secret left its variable', () => {
    const moved: RestoreStep = {
      kind: 'webhook',
      name: 'ci',
      created: false,
      newSecret: true,
      webhook: { name: 'ci', fields: { title: 'T', goal: 'G', work: 'repo' } },
    };
    expect(restoreTodo(FILE, [moved])).toEqual([
      'Give the sender of the ci webhook its new secret, shown on the Schedules page.',
    ]);
  });

  it('asks for a restart after the env file was written, and says a backup without secrets holds none', () => {
    expect(restoreTodo(FILE, [{ kind: 'env', name: 'env', values: {} }])).toEqual([
      'Restart the board, so it reads the restored env file.',
    ]);
    const bare: BackupFile = { format: 'agent-board-backup', version: 1, madeAt: 'x' };
    expect(restoreTodo(bare, [])).toEqual([
      'This backup holds no secrets: copy the env file from the other Mac yourself, if it has one.',
    ]);
  });
});
