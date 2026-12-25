import { describe, expect, it } from 'vitest';
import type { ChainStep } from '@agent-board/events';
import { createCard, moveCardToReady, nextTask, startCard, type Card } from '../domain/card.js';
import { finishTask } from '../domain/chain.js';
import { cardTrace } from './card-trace.js';
import { Catalogs } from './chain-policy.js';
import { GetBoardHandler, GetCardHandler, GetCardQuery } from './card-queries.js';
import { fakeApp, settle, type FakeApp } from './fakes.test.js';
import { ApproveCardCommand, ApproveCardHandler, WorkKeeping } from './review-card.js';
import { CardBackground, ProjectCatalogs, TaskBriefs } from './task-launcher.js';
import { SPEC_FILE, TicketCards } from './ticket-cards.js';

const HANDOFF = '## Done\nThe spec\n## Found\nB\n## Left\nC\n## Risks\nD';
const CARDS = [
  '## Cards',
  '### 1. Store the setting',
  'Template: build',
  'Blocked by: none',
  'Save the switch.',
  '### 2. Show the switch',
  'Template: build',
  'Blocked by: 1',
  'Show it on Settings.',
].join('\n');
const CUT: ChainStep[] = [{ agent: 'investigator', title: 'Cut the spec' }];

/** A card whose only task proposed two cards, the second blocked by the first, waiting in Needs review. */
async function proposing(app: FakeApp): Promise<Card> {
  const { cards, launcher } = app;
  const created = cards.save(
    createCard(
      { title: 'Dark mode', goal: 'Add it', work: { kind: 'repo', repoPath: '/repo' }, tasks: CUT },
      cards.context(),
    ),
  );
  const ready = cards.save(moveCardToReady(created, cards.context()));
  const running = cards.save(
    startCard(ready, { ...launcher.plan(ready, nextTask(ready)), sessionId: 'session-1' }, cards.context()),
  );
  const rules = await app.policy.rules(running);
  return cards.save(
    finishTask(running, { kind: 'succeeded', resultText: `${HANDOFF}\n${CARDS}` }, cards.context(), rules),
  );
}

function approve(app: FakeApp): ApproveCardHandler {
  return new ApproveCardHandler(
    app.cards,
    new WorkKeeping(app.publisher, app.attachments, app.tickets, app.setup),
    app.policy,
    app.scheduler,
  );
}

/** Two ticket cards made by approving the card that proposed them: the first in Ready, the second waiting. */
async function made(app: FakeApp): Promise<{ source: Card; first: Card; second: Card }> {
  const source = await proposing(app);
  await approve(app).execute(new ApproveCardCommand(source.id));
  await settle();
  const [first, second] = app.store.list().filter((c) => c.ticket?.cardId === source.id);
  if (!first || !second) throw new Error('no ticket cards');
  return { source: app.cards.load(source.id), first, second };
}

describe(TicketCards.name, () => {
  it('lets the last task propose cards by the names of the templates', async () => {
    const app = fakeApp();
    const card = await proposing(app);
    expect(card.cardsProposal?.cards.map((c) => c.title)).toEqual(['Store the setting', 'Show the switch']);
    const rules = await app.policy.rules(card);
    expect([rules.isTemplate?.('build'), rules.isTemplate?.('nightly')]).toEqual([true, false]);
    app.templates.list = () => Promise.reject(new Error('templates folder unreadable'));
    expect((await app.policy.rules(card)).isTemplate?.('build')).toBe(false);
  });

  it('makes the cards on approve, each with the spec attached, and starts the unblocked one', async () => {
    const app = fakeApp();
    const { source, first, second } = await made(app);
    expect(source.column).toBe('done');
    expect(source.cardsProposal).toBeUndefined();
    expect(first.column).toBe('running');
    expect(second).toMatchObject({ column: 'backlog', blockedBy: [first.id] });
    expect(second.attachments?.map((a) => a.name)).toEqual([SPEC_FILE]);
    const spec = [...app.attachmentFiles.saved.values()].map((bytes) => new TextDecoder().decode(bytes));
    expect(spec[0]).toContain('# Dark mode\n\nAdd it');
    expect(spec[0]).toContain('### Done\n\nThe spec');
  });

  it('gives each card the review steps and strictness of the project as it is when they are made', async () => {
    const app = fakeApp();
    app.agents.reviews.add('investigator');
    const project = await app.projects.create({ name: 'shop', description: '', folder: '/repo' });
    app.projects.setReview(
      project.id,
      { steps: [{ agent: 'investigator' }], strictness: 'light' },
      new Set(['investigator']),
    );
    const source = { ...(await proposing(app)), projectId: project.id };
    const chains = await app.tickets.chains(source);
    expect(chains[0]).toEqual({
      tasks: [
        { agent: 'builder', title: 'Build it' },
        { agent: 'reviewer', title: 'Review it' },
        { agent: 'investigator', title: 'Review the change as investigator', projectStep: true },
      ],
      strictness: 'light',
    });
    const [made] = await app.tickets.make(source, chains, app.cards.context());
    expect(made?.card.strictness).toBe('light');
  });

  it('refuses the approval before anything is pushed when a proposed template is gone', async () => {
    const app = fakeApp();
    const source = await proposing(app);
    app.templates.templates.length = 0;
    await expect(approve(app).execute(new ApproveCardCommand(source.id))).rejects.toThrow('build');
    expect(app.publisher.published).toEqual([]);
    expect(app.cards.load(source.id).column).toBe('needs_review');
  });

  it('moves a waiting card to Ready once its blocker is approved with nothing to publish', async () => {
    const app = fakeApp();
    const { first, second } = await made(app);
    const done = app.cards.load(first.id);
    const ctx = app.cards.context();
    app.cards.save({
      card: { ...done, column: 'done' },
      events: [
        {
          id: ctx.nextId(),
          type: 'card.approved',
          at: ctx.at,
          cardId: first.id,
          actor: { kind: 'user' },
          from: 'needs_review',
          to: 'done',
        },
      ],
    });
    const moved = app.cards.load(second.id);
    expect(moved.column).not.toBe('backlog');
    const unblocked = app.cards.history(second.id).find((e) => e.type === 'card.moved_to_ready');
    expect(unblocked).toMatchObject({ actor: { kind: 'server' }, unblockedBy: first.id });
    const trace = cardTrace(moved, app.cards.history(second.id), []).map((t) => t.text);
    expect(trace).toContain(`Moved to Ready: card ${first.id} cleared the way`);
  });
});

describe('ticket views', () => {
  it('shows the proposal on the card page and the board, and in the trace', async () => {
    const app = fakeApp();
    const source = await proposing(app);
    const handler = new GetCardHandler(app.cards, app.log, app.policy, app.folders);
    const view = await handler.execute(new GetCardQuery(source.id));
    expect(view.proposedCards).toHaveLength(2);
    const board = await new GetBoardHandler(app.reads, app.watch, app.log, app.policy).execute();
    const tile = board.find((c) => c.id === source.id);
    expect(tile?.review?.summary).toBe('investigator proposes 2 card(s), made when you approve');
    const trace = cardTrace(source, app.cards.history(source.id), []).map((t) => t.text);
    expect(trace).toContain('Proposed 2 card(s), made when you approve: 1. Store the setting; 2. Show the switch');
  });

  it('links the made cards both ways, and shows what a waiting card waits for', async () => {
    const app = fakeApp();
    const { source, first, second } = await made(app);
    const handler = new GetCardHandler(app.cards, app.log, app.policy, app.folders);
    const sourceView = await handler.execute(new GetCardQuery(source.id));
    expect(sourceView.madeCards?.map((c) => c.cardId)).toEqual([first.id, second.id]);
    const secondView = await handler.execute(new GetCardQuery(second.id));
    expect(secondView.ticket).toEqual({ cardId: source.id, title: 'Dark mode', number: 2 });
    expect(secondView.blockedBy).toEqual([{ cardId: first.id, title: first.title, column: 'running', cleared: false }]);
    const board = await new GetBoardHandler(app.reads, app.watch, app.log, app.policy).execute();
    const tile = board.find((c) => c.id === second.id);
    expect(tile).toMatchObject({ waitsOn: ['Store the setting'], origin: { kind: 'ticket', label: '2' } });
    const sourceTrace = cardTrace(source, app.cards.history(source.id), []).map((t) => t.text);
    expect(sourceTrace.some((t) => t.endsWith(`made 2 card(s): ${first.id}, ${second.id}`))).toBe(true);
    const created = cardTrace(second, app.cards.history(second.id), [])[0]?.text;
    expect(created).toContain(`from card ${source.id} (card 2 of its list), blocked by ${first.id}`);
  });
});

describe(TaskBriefs.name, () => {
  it('tells only an agent that makes cards how to propose them, with the templates', async () => {
    const app = fakeApp();
    app.agents.makesCards.add('investigator');
    const briefs = new TaskBriefs(
      new Catalogs(app.agents, app.templates),
      new CardBackground(
        app.projectStore,
        app.attachmentFiles,
        app.store,
        new ProjectCatalogs(app.toolchains, app.services),
      ),
      app.toolServers,
      app.ports,
    );
    const card = app.cards.save(
      createCard({ title: 'T', goal: 'G', work: { kind: 'general' }, tasks: CUT }, app.cards.context()),
    );
    const task = nextTask(card);
    const kit = await briefs.kit(card, task);
    expect(briefs.prompt(card, task, kit)).toContain('- build: Build, then review');
    app.agents.makesCards.clear();
    expect(briefs.prompt(card, task, await briefs.kit(card, task))).not.toContain('## Cards');
  });

  it('tells an agent proposing findings the cards of its project not yet Done, so it repeats none', async () => {
    const app = fakeApp();
    app.agents.findings.add('investigator');
    const briefs = new TaskBriefs(
      new Catalogs(app.agents, app.templates),
      new CardBackground(
        app.projectStore,
        app.attachmentFiles,
        app.store,
        new ProjectCatalogs(app.toolchains, app.services),
      ),
      app.toolServers,
      app.ports,
    );
    const make = (title: string, projectId?: string): Card =>
      app.cards.save(
        createCard(
          {
            title,
            goal: `Goal of ${title}`,
            work: { kind: 'general' },
            tasks: CUT,
            ...(projectId ? { projectId } : {}),
          },
          app.cards.context(),
        ),
      );
    const audit = make('Audit', 'p1');
    make('Check the owner', 'p1');
    make('Elsewhere', 'p2');
    app.store.save({ card: { ...make('Shipped', 'p1'), column: 'done' }, events: [] });
    app.store.save({
      card: { ...make('Deleted', 'p1'), away: { kind: 'deleted', at: '2026-12-04T00:00:00.000Z' } },
      events: [],
    });
    const task = nextTask(audit);
    const prompt = briefs.prompt(audit, task, await briefs.kit(audit, task));
    expect(prompt).toContain('At most 5 cards.\nEvery card waits in Backlog until the user moves it.');
    expect(prompt).toContain(
      "# The project's cards not yet Done\n\nLeave out any finding one of these already covers.\n\n- Check the owner: Goal of Check the owner",
    );
    for (const left of ['Elsewhere', 'Shipped', 'Deleted', '- Audit:']) expect(prompt).not.toContain(left);
  });

  it('tells an agent proposing findings, and the card page, when the project starts findings at once', async () => {
    const app = fakeApp();
    app.agents.findings.add('investigator');
    const project = await app.projects.create({ name: 'shop', description: '', folder: '/repo' });
    app.projects.setReadyAtOnce(project.id, ['finding']);
    const briefs = new TaskBriefs(
      new Catalogs(app.agents, app.templates),
      new CardBackground(
        app.projectStore,
        app.attachmentFiles,
        app.store,
        new ProjectCatalogs(app.toolchains, app.services),
      ),
      app.toolServers,
      app.ports,
    );
    const work = { kind: 'repo', repoPath: '/repo' } as const;
    const audit = app.cards.save(
      createCard({ title: 'Audit', goal: 'G', work, projectId: project.id, tasks: CUT }, app.cards.context()),
    );
    const loose = app.cards.save(createCard({ title: 'Audit', goal: 'G', work, tasks: CUT }, app.cards.context()));
    expect((await briefs.kit(loose, nextTask(loose))).findings?.startAtOnce).toBe(false);
    const task = nextTask(audit);
    const prompt = briefs.prompt(audit, task, await briefs.kit(audit, task));
    expect(prompt).toContain('This project starts every card at once, without the user');
    expect(prompt).not.toContain('Every card waits in Backlog');
    const proposal = { taskId: task.id, agent: 'investigator', eventId: 'e', cards: [], wait: true as const };
    app.store.save({ card: { ...audit, cardsProposal: proposal }, events: [] });
    const handler = new GetCardHandler(app.cards, app.log, app.policy, app.folders);
    const view = await handler.execute(new GetCardQuery(audit.id));
    expect(view.proposedCards).toEqual([]);
    expect(view).not.toHaveProperty('proposedCardsWait');
    app.projects.setReadyAtOnce(project.id, ['own']);
    expect((await handler.execute(new GetCardQuery(audit.id))).proposedCardsWait).toBe(true);
  });
});
