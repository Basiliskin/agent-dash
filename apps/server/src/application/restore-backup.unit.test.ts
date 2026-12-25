import { describe, expect, it } from 'vitest';
import type { BackupFile } from '@agent-board/events';
import { FILE, OLD_SECRETS, RENTBOOK } from '../domain/backup-fixtures.test.js';
import { createProject } from '../domain/project.js';
import { SaveAutoSettingCommand } from './auto/auto-commands.js';
import { backupApp, RecordingBus, type BackupApp } from './backup-fakes.test.js';
import type { CommandBus } from '@nestjs/cqrs';
import { FakeTriggerLog } from './fakes.test.js';
import { SaveAgentLimitsCommand, SaveDefaultLimitsCommand } from './limit-commands.js';
import {
  CreateProjectCommand,
  EditProjectCommand,
  SetProjectColorCommand,
  SetProjectIssuesCommand,
  SetProjectReviewCommand,
  SetProjectServicesCommand,
  SetProjectToolchainsCommand,
  SetProjectToolServersCommand,
} from './project-commands.js';
import { BackupRecord, RestoreBackupCommand, RestoreSteps } from './restore-backup.js';
import { SaveScheduleCommand, SaveWebhookCommand } from './trigger-commands.js';

const PASS = 'a long passphrase';

/** The fixture backup, its secrets locked with PASS by the fake lock. */
const LOCKED: BackupFile = {
  ...FILE,
  secrets: { kdf: 'scrypt', n: 2, r: 1, p: 1, salt: PASS, iv: '', tag: '', data: JSON.stringify(OLD_SECRETS) },
};

/** A fresh board, Auto off there, unlike the backup's. */
function freshBoard(): BackupApp {
  const t = backupApp();
  t.auto.save({ id: 'a', type: 'settings.auto_saved', at: '', actor: { kind: 'user' }, from: true, to: false });
  return t;
}

const restore = (t: BackupApp, keys: (string | { key: string; folder: string })[], passphrase?: string) =>
  t.restore.execute(
    new RestoreBackupCommand(
      LOCKED,
      passphrase,
      keys.map((k) => (typeof k === 'string' ? { key: k } : k)),
    ),
  );

describe('RestoreBackupHandler', () => {
  it('restores each item taken through the command the board’s pages use, and records the restore', async () => {
    const t = freshBoard();
    const result = await restore(
      t,
      [
        'auto',
        'limits:defaults',
        'limits:agent:builder',
        { key: 'project:rentbook', folder: '/w/rentbook' },
        'schedule:nightly',
        'webhook:ci',
      ],
      PASS,
    );
    expect(result).toEqual({
      restored: ['Auto', 'Default limits', 'builder’s limits', 'rentbook', 'nightly', 'ci'],
      failed: [],
      todo: [],
    });
    expect(t.bus.names()).toEqual([
      SaveAutoSettingCommand.name,
      SaveDefaultLimitsCommand.name,
      SaveAgentLimitsCommand.name,
      CreateProjectCommand.name,
      SetProjectColorCommand.name,
      SetProjectIssuesCommand.name,
      SetProjectToolServersCommand.name,
      SetProjectToolchainsCommand.name,
      SetProjectServicesCommand.name,
      SetProjectReviewCommand.name,
      SaveScheduleCommand.name,
      SaveWebhookCommand.name,
    ]);
    expect(t.bus.executed[3]).toEqual(
      new CreateProjectCommand({ name: 'rentbook', description: 'Rentals', folder: '/w/rentbook' }),
    );
    expect(t.bus.executed.at(-1)).toEqual(
      new SaveWebhookCommand('ci', { title: 'CI', goal: 'Fix CI', work: 'general' }, true, 'CI_HOOK_SECRET'),
    );
    expect(t.log.events.at(-1)).toMatchObject({
      type: 'board.restored',
      madeAt: FILE.madeAt,
      restored: result.restored,
      failed: [],
    });
  });

  it('changes only the parts of a project that differ, keeping its folder here', async () => {
    const t = freshBoard();
    const ctx = t.app.cards.context();
    t.app.projectStore.save(createProject({ name: 'RentBook', description: 'Rentals', folder: '/mine/rentbook' }, ctx));
    await restore(t, ['project:rentbook']);
    expect(t.bus.executed[0]).toEqual(
      new EditProjectCommand(expect.any(String) as string, {
        name: 'rentbook',
        description: 'Rentals',
        folder: '/mine/rentbook',
      }),
    );
    expect(t.bus.names()).not.toContain(CreateProjectCommand.name);
  });

  it('writes the env file and gives webhooks back their secrets, then asks for a restart', async () => {
    const t = freshBoard();
    // This board has the webhook already, its card unlike the backup's, so its file is there when the secret comes back.
    await t.webhooks.save('sentry', { title: 'Old', goal: 'Old goal', work: 'repo' });
    const result = await restore(t, ['webhook:sentry', 'webhook-secret:sentry', 'env:ATLASSIAN_TOKEN'], PASS);
    expect(result.restored).toEqual(['sentry', 'the env file (ATLASSIAN_TOKEN)', 'sentry’s webhook secret']);
    expect(result.todo).toEqual(['Restart the board, so it reads the restored env file.']);
    expect(t.envFile.values).toEqual({ ATLASSIAN_TOKEN: 'tok-1' });
    expect(t.webhooks.secrets.get('sentry')).toBe('old-sentry-secret');
    expect(t.log.events.map((e) => e.type)).toEqual(['webhook.secret_restored', 'board.restored']);
  });

  it('reports each item the board refuses with why, restores the rest, and lists what is left to do', async () => {
    const t = freshBoard();
    t.bus.refuse.set(SaveScheduleCommand.name, 'No template named audit');
    await t.webhooks.save('sentry', { title: 'T', goal: 'G', work: 'repo' });
    t.webhooks.files.push({ name: 'ci', problem: 'its secret CI_HOOK_SECRET is not set' });
    const result = await restore(t, ['project:rentbook', 'schedule:nightly', 'auto', 'webhook:sentry']);
    expect(result.restored).toEqual(['Auto', 'sentry']);
    expect(result.failed).toEqual([
      { name: 'rentbook', reason: 'its folder is not on this Mac: clone it, then give its folder' },
      { name: 'nightly', reason: 'No template named audit' },
    ]);
    expect(t.log.events.at(-1)).toMatchObject({ failed: ['rentbook', 'nightly'] });
    const fresh = backupApp();
    fresh.webhooks.files.push({ name: 'ci', problem: 'its secret CI_HOOK_SECRET is not set' });
    fresh.bus.refuse.set('nothing', '');
    expect((await restore(fresh, ['webhook:ci', 'webhook:sentry'])).todo).toEqual([
      'Give the sender of the sentry webhook its new secret, shown on the Schedules page.',
      'ci: its secret CI_HOOK_SECRET is not set',
    ]);
  });

  it('says when a project was made but not all its settings came back, or was changed only in part', async () => {
    const t = freshBoard();
    t.bus.refuse.set(SetProjectReviewCommand.name, 'security-reviewer is not an agent that reviews');
    const made = await restore(t, [{ key: 'project:rentbook', folder: '/w/rentbook' }]);
    expect(made.failed).toEqual([
      {
        name: 'rentbook',
        reason: 'made, but not all its settings were restored: security-reviewer is not an agent that reviews',
      },
    ]);
    const again = await restore(t, ['project:rentbook']);
    expect(again.failed[0]?.reason).toMatch(/^restored in part: /);
    expect(RENTBOOK.review.steps).toHaveLength(2);
  });
});

describe('restoring a webhook secret', () => {
  it('is refused when restoring its webhook failed, and records nothing for it', async () => {
    const t = backupApp();
    t.bus.refuse.set(SaveWebhookCommand.name, 'No project named rentbook');
    const result = await t.restore.execute(
      new RestoreBackupCommand(LOCKED, PASS, [{ key: 'webhook:sentry' }, { key: 'webhook-secret:sentry' }]),
    );
    expect(result.restored).toEqual([]);
    expect(result.failed).toEqual([
      { name: 'sentry', reason: 'No project named rentbook' },
      { name: 'sentry’s webhook secret', reason: 'its webhook was not restored' },
    ]);
    expect(t.webhooks.secrets.has('sentry')).toBe(false);
    expect(t.log.events.map((e) => e.type)).toEqual(['board.restored']);
  });

  it('is restored when only a schedule of the same name failed', async () => {
    const t = backupApp();
    await t.webhooks.save('sentry', { title: 'Look', goal: 'Look into it', work: 'general' });
    t.webhooks.secrets.set('sentry', 'this-mac-secret');
    const file = {
      ...LOCKED,
      webhooks: [],
      schedules: [{ name: 'sentry', fields: { cron: '0 3 * * *', title: 'A', goal: 'A', work: 'general' as const } }],
    };
    t.bus.refuse.set(SaveScheduleCommand.name, 'bad cron');
    const result = await t.restore.execute(
      new RestoreBackupCommand(file, PASS, [{ key: 'schedule:sentry' }, { key: 'webhook-secret:sentry' }]),
    );
    expect(t.webhooks.secrets.get('sentry')).toBe('old-sentry-secret');
    expect(result.failed).toEqual([{ name: 'sentry', reason: 'bad cron' }]);
    expect(result.restored).toEqual(['sentry’s webhook secret']);
  });

  it('is refused when its webhook is not on the board as the step runs', async () => {
    const t = backupApp();
    // The bus records the webhook's command without making its file, as when the file write is lost.
    const result = await t.restore.execute(
      new RestoreBackupCommand(LOCKED, PASS, [{ key: 'webhook:sentry' }, { key: 'webhook-secret:sentry' }]),
    );
    expect(result.restored).toEqual(['sentry']);
    expect(result.failed).toEqual([{ name: 'sentry’s webhook secret', reason: 'its webhook was not restored' }]);
    expect(t.webhooks.secrets.has('sentry')).toBe(false);
  });
});

describe(RestoreSteps.name, () => {
  it('makes each step through its command, and writes secrets itself', async () => {
    const t = freshBoard();
    const bus = new RecordingBus(() => Promise.resolve(undefined));
    const steps = new RestoreSteps(bus as unknown as CommandBus, t.app.projects, t.secrets);
    await steps.make({ kind: 'auto', name: 'Auto', on: true });
    await steps.make({ kind: 'env', name: 'env', values: { A: '1' } });
    expect(bus.executed).toEqual([new SaveAutoSettingCommand(true)]);
    expect(t.envFile.values).toEqual({ A: '1' });
  });
});

describe(BackupRecord.name, () => {
  it('appends the events it is given, dated by the board’s clock', () => {
    const t = freshBoard();
    const log = new FakeTriggerLog();
    new BackupRecord(t.app.cards, log).append((ctx) => [
      {
        id: ctx.nextId(),
        type: 'board.restored',
        at: ctx.at,
        actor: { kind: 'user' },
        madeAt: 'x',
        restored: [],
        failed: [],
      },
    ]);
    expect(log.events).toMatchObject([{ type: 'board.restored', at: t.app.clock.at }]);
  });
});
