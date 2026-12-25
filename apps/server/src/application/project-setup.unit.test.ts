import { describe, expect, it } from 'vitest';
import type { ChainStep } from '@agent-board/events';
import { createCard, moveCardToReady, nextTask, startCard, type Card } from '../domain/card.js';
import { finishTask } from '../domain/chain.js';
import { fakeApp, type FakeApp } from './fakes.test.js';
import { ProjectSetup } from './project-setup.js';
import { ApproveCardCommand, ApproveCardHandler, WorkKeeping } from './review-card.js';

const SETUP_NOTE =
  '## Done\nA\n## Found\nB\n## Left\nC\n## Risks\nD\n## Project settings\n- Toolchains: rust\n- Services: mysql\n- Review steps: reviewer\n- Strictness: strict';

const RULES = {
  isAgent: () => true,
  workspaceFor: () => ({ sessionId: 's2', worktreePath: '/wt/2', branch: 'task/2' }),
  reportWritten: false,
};

/** A one-task setup card in a project called shop, finished with the given message, waiting in Needs review. */
async function setupCardInReview(app: FakeApp, resultText = SETUP_NOTE): Promise<Card> {
  const { cards, launcher } = app;
  const project = await app.projects.create({ name: 'shop', description: '', folder: '/repo' });
  const tasks: ChainStep[] = [{ agent: 'reviewer', title: 'Review the setup' }];
  const input = { title: 'Set up', goal: 'G', work: { kind: 'repo', repoPath: '/repo' } as const, tasks };
  const created = cards.save(createCard({ ...input, projectId: project.id, setsUpProject: true }, cards.context()));
  const ready = cards.save(moveCardToReady(created, cards.context()));
  const running = cards.save(
    startCard(ready, { ...launcher.plan(ready, nextTask(ready)), sessionId: 'session-1' }, cards.context()),
  );
  return cards.save(finishTask(running, { kind: 'succeeded', resultText }, cards.context(), RULES));
}

/** The app with a rust toolchain, a mysql service and the reviewer as a review agent. */
function setupApp(): FakeApp {
  const app = fakeApp();
  app.agents.reviews.add('reviewer');
  app.toolchains.files = [{ name: 'rust', problem: 'not read here' }];
  app.services.files = [{ name: 'mysql', problem: 'not read here' }];
  return app;
}

describe(ProjectSetup.name, () => {
  it('works out the project changes a setup card proposes, and saves each with its event', async () => {
    const app = setupApp();
    const card = await setupCardInReview(app);
    const changes = await app.setup.changes(card);
    expect(changes.map((c) => c.event.type)).toEqual([
      'project.toolchains_set',
      'project.services_set',
      'project.review_set',
    ]);
    app.setup.save(changes);
    expect(app.projectStore.get(card.projectId ?? '')).toMatchObject({
      toolchains: ['rust'],
      services: ['mysql'],
      review: { steps: [{ agent: 'reviewer' }], strictness: 'strict' },
    });
  });

  it('makes no change for a card that proposes no settings', async () => {
    const app = setupApp();
    expect(await app.setup.changes(await setupCardInReview(app, SETUP_NOTE.split('\n## Project')[0]))).toEqual([]);
  });

  it('offers every toolchain and service, and every agent that reviews', async () => {
    expect(await setupApp().setup.choices()).toEqual({
      toolchains: ['rust'],
      services: ['mysql'],
      reviewers: ['reviewer'],
    });
  });
});

describe('approving a setup card', () => {
  const approve = (app: FakeApp, card: Card) =>
    new ApproveCardHandler(
      app.cards,
      new WorkKeeping(app.publisher, app.attachments, app.tickets, app.setup),
      app.policy,
      app.scheduler,
    ).execute(new ApproveCardCommand(card.id));

  it('publishes the work, then sets the project’s settings after the approval', async () => {
    const app = setupApp();
    const card = await setupCardInReview(app);
    const columns: string[] = [];
    const save = app.projectStore.save.bind(app.projectStore);
    app.projectStore.save = (change) => {
      columns.push(app.store.get(card.id)?.column ?? 'missing');
      save(change);
    };
    expect((await approve(app, card)).column).toBe('done');
    expect(app.store.events.at(-1)?.type).toBe('card.approved');
    expect(app.projectStore.events.map((e) => e.type).slice(-3)).toEqual([
      'project.toolchains_set',
      'project.services_set',
      'project.review_set',
    ]);
    expect(columns).toEqual(['done', 'done', 'done']);
  });

  it('refuses settings the board does not have before publishing anything', async () => {
    const app = setupApp();
    app.toolchains.files = [];
    const card = await setupCardInReview(app);
    await expect(approve(app, card)).rejects.toThrow('There is no toolchain file toolchains/rust.json');
    expect(app.publisher.published).toEqual([]);
    expect(app.store.get(card.id)?.column).toBe('needs_review');
  });

  it('refuses a service the board does not have before publishing anything', async () => {
    const app = setupApp();
    app.services.files = [];
    const card = await setupCardInReview(app);
    await expect(approve(app, card)).rejects.toThrow('There is no service file services/mysql.json');
    expect(app.publisher.published).toEqual([]);
  });
});
