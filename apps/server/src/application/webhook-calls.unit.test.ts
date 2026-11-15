import { describe, expect, it } from 'vitest';
import { fakeApp, FakeWebhooks, type FakeApp } from './fakes.test.js';
import {
  CallWebhookCommand,
  CallWebhookHandler,
  GetWebhooksHandler,
  GetWebhooksQuery,
  UnknownWebhookError,
  WebhookRefusedError,
} from './webhook-calls.js';

const card = { title: 'Build failed', goal: 'Find why', work: { kind: 'general' }, agent: 'investigator' } as const;

function setup(): { app: FakeApp; webhooks: FakeWebhooks; handler: CallWebhookHandler } {
  const app = fakeApp();
  const webhooks = new FakeWebhooks();
  webhooks.files = [
    { name: 'broken', problem: 'webhooks/broken.json: its secret X is not set' },
    { name: 'build-failed', webhook: { name: 'build-failed', secretEnv: 'BUILD_HOOK_SECRET', secret: 's3cret', card } },
    {
      name: 'nightly',
      webhook: {
        name: 'nightly',
        secretEnv: 'N',
        secret: 'n',
        card: { title: card.title, goal: card.goal, work: card.work, template: 'build' },
      },
    },
  ];
  return { app, webhooks, handler: new CallWebhookHandler(webhooks, app.newCards, app.cards, app.scheduler) };
}

describe(CallWebhookHandler.name, () => {
  it('makes the webhook’s card straight in Ready, with the caller’s text in its goal, and starts it', async () => {
    const { app, handler } = setup();
    const result = await handler.execute(new CallWebhookCommand('build-failed', 's3cret', 'error: tsc failed'));
    const made = app.store.get(result.cardId);
    expect(result.outcome).toBe('made');
    expect(made).toMatchObject({
      column: 'running',
      goal: 'Find why\n\nThe caller sent:\n\nerror: tsc failed',
      webhook: { name: 'build-failed', calledAt: app.clock.at },
    });
    expect(
      app.store.events
        .filter((e) => e.cardId === result.cardId)
        .map((e) => e.type)
        .slice(0, 2),
    ).toEqual(['card.created', 'card.moved_to_ready']);
  });

  it('records a call that comes while the previous card is not Done, and makes one card for calls at once', async () => {
    const { app, handler } = setup();
    const [first, second] = await Promise.all([
      handler.execute(new CallWebhookCommand('build-failed', 's3cret', '')),
      handler.execute(new CallWebhookCommand('build-failed', 's3cret', '')),
    ]);
    expect(second).toEqual({ outcome: 'skipped', cardId: first.cardId });
    expect(app.store.list()).toHaveLength(1);
    expect(app.store.events.at(-1)).toMatchObject({ type: 'card.webhook_skipped', webhook: 'build-failed' });
  });

  it('refuses an unknown webhook, a wrong secret and a broken file, and keeps taking calls after', async () => {
    const { app, handler } = setup();
    await expect(handler.execute(new CallWebhookCommand('nope', 's3cret', ''))).rejects.toBeInstanceOf(
      UnknownWebhookError,
    );
    await expect(handler.execute(new CallWebhookCommand('build-failed', 'guess', ''))).rejects.toMatchObject({
      reason: 'secret',
    });
    const broken = handler.execute(new CallWebhookCommand('broken', 'x', ''));
    await expect(broken).rejects.toBeInstanceOf(WebhookRefusedError);
    await expect(broken).rejects.not.toThrow('X is not set');
    expect(app.store.list()).toEqual([]);
    expect((await handler.execute(new CallWebhookCommand('nightly', 'n', ''))).outcome).toBe('made');
  });
});

describe(GetWebhooksHandler.name, () => {
  it('lists each webhook with what its cards get, its newest card and any problem, never the secret', async () => {
    const { app, webhooks, handler } = setup();
    const { cardId } = await handler.execute(new CallWebhookCommand('build-failed', 's3cret', ''));
    expect(new GetWebhooksQuery()).toBeInstanceOf(GetWebhooksQuery);
    const views = await new GetWebhooksHandler(webhooks, app.cards, app.newCards).execute();
    expect(views).toEqual([
      {
        name: 'broken',
        title: '',
        goal: '',
        work: 'repo',
        cards: [],
        problem: 'webhooks/broken.json: its secret X is not set',
      },
      {
        name: 'build-failed',
        title: 'Build failed',
        goal: 'Find why',
        work: 'general',
        agent: 'investigator',
        secretEnv: 'BUILD_HOOK_SECRET',
        cards: [expect.objectContaining({ cardId, title: 'Build failed', failed: false }) as unknown],
      },
      {
        name: 'nightly',
        title: 'Build failed',
        goal: 'Find why',
        work: 'general',
        template: 'build',
        secretEnv: 'N',
        cards: [],
      },
    ]);
    expect(JSON.stringify(views)).not.toContain('s3cret');
  });

  it('shows the secret the board keeps for a webhook made on the page, for the page to give its call', async () => {
    const { app, webhooks } = setup();
    webhooks.files = [{ name: 'kept', webhook: { name: 'kept', secret: 'k3pt', card } }];
    const [view] = await new GetWebhooksHandler(webhooks, app.cards, app.newCards).execute();
    expect(view).toMatchObject({ name: 'kept', secret: 'k3pt' });
    expect(view?.secretEnv).toBeUndefined();
  });

  it('names the webhook’s project, and refuses calls while it is missing, without telling the caller why', async () => {
    const { app, webhooks, handler } = setup();
    webhooks.files = [
      { name: 'shop', webhook: { name: 'shop', secretEnv: 'S', secret: 's', card: { ...card, project: 'shop' } } },
    ];
    const call = handler.execute(new CallWebhookCommand('shop', 's', ''));
    await expect(call).rejects.toMatchObject({ reason: 'file' });
    await expect(call).rejects.not.toThrow('shop');
    const [view] = await new GetWebhooksHandler(webhooks, app.cards, app.newCards).execute();
    expect(view).toMatchObject({ project: 'shop', problem: 'No project named shop' });

    await app.projects.create({ name: 'shop', description: '', folder: '/code/shop' });
    expect((await handler.execute(new CallWebhookCommand('shop', 's', ''))).outcome).toBe('made');
    expect(app.store.list()[0]?.projectId).toBeDefined();
  });
});
