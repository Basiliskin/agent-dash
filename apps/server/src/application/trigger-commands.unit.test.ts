import { describe, expect, it } from 'vitest';
import { createProject, archiveProject } from '../domain/project.js';
import { FakeTriggerLog, FakeWebhooks, fakeApp } from './fakes.test.js';
import {
  DeleteTriggerCommand,
  DeleteTriggerHandler,
  MakeWebhookSecretCommand,
  MakeWebhookSecretHandler,
  SaveScheduleCommand,
  SaveScheduleHandler,
  SaveWebhookCommand,
  SaveWebhookHandler,
  TriggerChecks,
  TriggerNotFoundError,
} from './trigger-commands.js';

const CARD = { title: 'Nightly', goal: 'Check the build', work: 'repo' as const };

function setup() {
  const app = fakeApp();
  const webhooks = new FakeWebhooks();
  const log = new FakeTriggerLog();
  const checks = new TriggerChecks(app.chains, app.projects, app.cards);
  const deps = [app.schedules, webhooks, log, checks] as const;
  return {
    app,
    webhooks,
    log,
    types: () => log.events.map((e) => `${e.type} ${'name' in e ? e.name : ''}`),
    saveSchedule: new SaveScheduleHandler(...deps),
    saveWebhook: new SaveWebhookHandler(...deps),
    remove: new DeleteTriggerHandler(...deps),
    renew: new MakeWebhookSecretHandler(...deps),
  };
}

describe('schedule commands', () => {
  it('make, change and delete a schedule file, recording an event for each', async () => {
    const t = setup();
    await t.saveSchedule.execute(new SaveScheduleCommand('nightly', { ...CARD, cron: ' 0 9 * * * ' }, true));
    expect(t.app.schedules.files).toEqual([
      {
        name: 'nightly',
        schedule: { name: 'nightly', cron: '0 9 * * *', card: { ...CARD, work: { kind: 'repo', repoPath: '/repo' } } },
      },
    ]);
    expect(t.log.events[0]).toMatchObject({
      type: 'schedule.saved',
      created: true,
      cron: '0 9 * * *',
      title: 'Nightly',
    });
    await t.saveSchedule.execute(new SaveScheduleCommand('nightly', { ...CARD, cron: '0 6 * * *' }, false));
    await t.remove.execute(new DeleteTriggerCommand('schedule', 'nightly'));
    expect(t.app.schedules.files).toEqual([]);
    expect(t.types()).toEqual(['schedule.saved nightly', 'schedule.saved nightly', 'schedule.deleted nightly']);
    expect(t.log.events[1]).toMatchObject({ created: false, cron: '0 6 * * *' });
  });

  it('refuses a taken name, a missing file, a bad name or cron time, and a card that could not be made', async () => {
    const t = setup();
    const save = (name: string, fields: object, created = true) =>
      t.saveSchedule.execute(new SaveScheduleCommand(name, { ...CARD, cron: '0 9 * * *', ...fields }, created));
    await save('nightly', {});
    await expect(save('nightly', {})).rejects.toThrow('There is already a schedule named nightly');
    await expect(save('ghost', {}, false)).rejects.toThrow(TriggerNotFoundError);
    await expect(t.remove.execute(new DeleteTriggerCommand('schedule', 'ghost'))).rejects.toThrow(
      'There is no schedule named ghost',
    );
    await expect(save('Bad Name', {})).rejects.toThrow('lowercase');
    await expect(save('weekly', { cron: 'daily' })).rejects.toThrow('five fields');
    await expect(save('weekly', { agent: 'ghost' })).rejects.toThrow('ghost');
    await expect(save('weekly', { template: 'ghost' })).rejects.toThrow('ghost');
    await expect(save('weekly', { project: 'shop' })).rejects.toThrow('No project named shop');
    const shop = createProject({ name: 'shop', description: '', folder: '/code/shop' }, t.app.cards.context());
    t.app.projectStore.save(archiveProject(shop.project, true, t.app.cards.context()));
    await expect(save('weekly', { project: 'shop' })).rejects.toThrow('Project shop is archived');
    expect(t.types()).toEqual(['schedule.saved nightly']);
  });
});

describe('webhook commands', () => {
  it('leave a restored webhook’s secret to the board, making one only where its file named a variable', async () => {
    const t = setup();
    await t.saveWebhook.execute(new SaveWebhookCommand('ci', CARD, true, 'CI_HOOK_SECRET'));
    await t.saveWebhook.execute(new SaveWebhookCommand('ci', CARD, false, null));
    expect(await t.webhooks.secretEnv('ci')).toBeUndefined();
    expect(t.webhooks.secrets.get('ci')).toBe('secret-1');
    await t.saveWebhook.execute(new SaveWebhookCommand('ci', CARD, false, null));
    await t.saveWebhook.execute(new SaveWebhookCommand('new', CARD, true, null));
    expect(t.types()).toEqual([
      'webhook.saved ci',
      'webhook.saved ci',
      'webhook.secret_made ci',
      'webhook.saved ci',
      'webhook.saved new',
      'webhook.secret_made new',
    ]);
  });

  it('make a restored webhook that names the variable its secret is in, with no secret of the board’s', async () => {
    const t = setup();
    await t.saveWebhook.execute(new SaveWebhookCommand('ci', CARD, true, 'CI_HOOK_SECRET'));
    expect(t.webhooks.secrets.has('ci')).toBe(false);
    expect(await t.webhooks.secretEnv('ci')).toBe('CI_HOOK_SECRET');
    expect(t.types()).toEqual(['webhook.saved ci']);
  });

  it('give a new webhook a secret the board keeps, renew it, and delete the file with its secret', async () => {
    const t = setup();
    await t.saveWebhook.execute(new SaveWebhookCommand('build-failed', CARD, true));
    expect(t.webhooks.secrets.get('build-failed')).toBe('secret-1');
    expect(t.webhooks.files[0]).toMatchObject({ webhook: { secret: 'secret-1' } });
    await t.saveWebhook.execute(new SaveWebhookCommand('build-failed', { ...CARD, title: 'Build broke' }, false));
    await t.renew.execute(new MakeWebhookSecretCommand('build-failed'));
    expect(t.webhooks.secrets.get('build-failed')).toBe('secret-2');
    await t.remove.execute(new DeleteTriggerCommand('webhook', 'build-failed'));
    expect([t.webhooks.files, [...t.webhooks.secrets]]).toEqual([[], []]);
    expect(t.types()).toEqual([
      'webhook.saved build-failed',
      'webhook.secret_made build-failed',
      'webhook.saved build-failed',
      'webhook.secret_made build-failed',
      'webhook.deleted build-failed',
    ]);
    expect(JSON.stringify(t.log.events)).not.toContain('secret-');
  });

  it('keeps a hand-written webhook’s environment secret, and makes it no secret of the board’s', async () => {
    const t = setup();
    const card = { ...CARD, work: { kind: 'general' as const } };
    t.webhooks.files = [{ name: 'deploy', webhook: { name: 'deploy', secretEnv: 'DEPLOY_SECRET', secret: 'x', card } }];
    await t.saveWebhook.execute(new SaveWebhookCommand('deploy', { ...CARD, goal: 'Watch the deploy' }, false));
    expect(t.webhooks.files[0]).toMatchObject({
      webhook: { secretEnv: 'DEPLOY_SECRET', card: { goal: 'Watch the deploy' } },
    });
    await expect(t.renew.execute(new MakeWebhookSecretCommand('deploy'))).rejects.toThrow("server's DEPLOY_SECRET");
    await expect(t.renew.execute(new MakeWebhookSecretCommand('ghost'))).rejects.toThrow(
      'There is no webhook named ghost',
    );
    expect(t.webhooks.secrets.size).toBe(0);
  });
});
