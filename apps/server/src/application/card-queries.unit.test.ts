import { deleteCard } from '../domain/archive.js';
import { describe, expect, it } from 'vitest';
import { createCard, moveCardToReady, type Card, type FailureAnalysis } from '../domain/card.js';
import { pauseTask } from '../domain/control.js';
import { finishedChain } from '../domain/fixtures.test.js';
import { CardNotFoundError } from './card-access.js';
import {
  BoardReads,
  GetArchiveHandler,
  GetArchiveQuery,
  GetBoardHandler,
  GetBoardQuery,
  GetCardHandler,
  GetCardQuery,
  GetCardTraceHandler,
  GetCardTraceQuery,
} from './card-queries.js';
import { fakeApp, settle } from './fakes.test.js';
import { SchedulingSettings } from './task-scheduler.js';

function appWithCard() {
  const app = fakeApp();
  const card = app.cards.save(
    createCard(
      { title: 'T', goal: 'G', work: { kind: 'repo', repoPath: '/r' }, tasks: [{ agent: 'builder', title: 'Build' }] },
      app.cards.context(),
    ),
  );
  return { ...app, card };
}

describe(`${GetBoardHandler.name} badges`, () => {
  it('flags a card whose task is paused', async () => {
    const app = fakeApp();
    const tasks = [{ agent: 'builder', title: 'Build' }];
    const card = app.cards.save(
      createCard({ title: 'T', goal: 'G', work: { kind: 'repo', repoPath: '/r' }, tasks }, app.cards.context()),
    );
    app.cards.save(moveCardToReady(card, app.cards.context()));
    app.scheduler.fill();
    await settle();
    app.cards.save(pauseTask(app.cards.load(card.id), 1, app.cards.context()));
    expect(await new GetBoardHandler(app.reads, app.watch, app.log, app.policy).execute()).toMatchObject([
      { id: card.id, flag: 'paused', runMs: 1 },
    ]);
  });
});

describe(`${GetBoardHandler.name} queue`, () => {
  it('gives each Ready card its place in line', async () => {
    const app = appWithCard();
    app.cards.save(moveCardToReady(app.card, app.cards.context()));
    const board = await new GetBoardHandler(app.reads, app.watch, app.log, app.policy).execute();
    expect(board).toMatchObject([{ id: app.card.id, column: 'ready', queuePlace: 1 }]);
  });

  it('marks a Ready card its project’s limit holds, and no other', async () => {
    const app = fakeApp();
    const shop = await app.projects.create({ name: 'shop', description: '', folder: '/code/shop' });
    app.projects.setLimit(shop.id, 1);
    const ready = (title: string, projectId?: string) => {
      const tasks = [{ agent: 'builder', title: 'Build' }];
      const work = { kind: 'repo', repoPath: '/r' } as const;
      const made = app.cards.save(
        createCard({ title, goal: 'G', work, tasks, ...(projectId ? { projectId } : {}) }, app.cards.context()),
      );
      app.cards.save(moveCardToReady(made, app.cards.context()));
    };
    ready('first', shop.id);
    ready('second', shop.id);
    ready('other');
    const reads = new BoardReads(app.store, new SchedulingSettings(2, 0.8, app.projectStore));
    const board = await new GetBoardHandler(reads, app.watch, app.log, app.policy).execute();
    expect(board.map((t) => [t.title, t.projectFull])).toEqual([
      ['first', undefined],
      ['second', true],
      ['other', undefined],
    ]);
  });
});

describe(GetBoardHandler.name, () => {
  it('lists every card as a tile: its summary, cost and when it last changed', async () => {
    const { reads, watch, log, policy, card, clock } = appWithCard();
    log.append({
      cardId: card.id,
      taskId: 'x',
      at: clock.at,
      raw: '',
      summaries: [{ kind: 'result', text: '', costUsd: 0.5 }],
    });
    expect(new GetBoardQuery()).toBeInstanceOf(GetBoardQuery);
    expect(await new GetBoardHandler(reads, watch, log, policy).execute()).toEqual([
      {
        id: card.id,
        title: 'T',
        column: 'backlog',
        work: 'repo',
        chain: [{ taskId: card.tasks[0]?.id, agent: 'builder', status: 'pending' }],
        costUsd: 0.5,
        costLimitUsd: 5,
        updatedAt: clock.at,
      },
    ]);
  });
});

describe(`${GetArchiveHandler.name}, answering ${GetArchiveQuery.name}`, () => {
  it('lists archived cards, newest archived first; the Board and the Archive both leave deleted cards out', async () => {
    const app = fakeApp();
    const make = (title: string, away?: Card['away']) =>
      app.cards.save({
        card: { ...finishedChain(), id: title, title, column: 'done', ...(away === undefined ? {} : { away }) },
        events: [],
      });
    make('on board');
    make('older', { kind: 'archived', at: '2026-11-01T00:00:00.000Z' });
    make('newer', { kind: 'archived', at: '2026-11-02T00:00:00.000Z' });
    make('gone', { kind: 'deleted', at: '2026-11-03T00:00:00.000Z' });
    const deps = [app.reads, app.watch, app.log, app.policy] as const;

    const archive = await new GetArchiveHandler(...deps).execute();
    const board = await new GetBoardHandler(...deps).execute();

    expect(archive.map((t) => [t.title, t.archivedAt])).toEqual([
      ['newer', '2026-11-02T00:00:00.000Z'],
      ['older', '2026-11-01T00:00:00.000Z'],
    ]);
    expect(board.map((t) => t.title)).toEqual(['on board']);
  });

  it('leaves a deleted Backlog card off the Board, which Jump and the Board’s search read', async () => {
    const app = fakeApp();
    const tasks = [{ agent: 'builder', title: 'Build' }];
    const make = (title: string) =>
      app.cards.save(
        createCard({ title, goal: 'G', work: { kind: 'repo', repoPath: '/r' }, tasks }, app.cards.context()),
      );
    const gone = make('made by mistake');
    make('kept');
    app.cards.save(deleteCard(gone, app.cards.context()));

    const board = await new GetBoardHandler(app.reads, app.watch, app.log, app.policy).execute();

    expect(board.map((t) => t.title)).toEqual(['kept']);
  });
});

describe(GetCardHandler.name, () => {
  it('returns the card with its session lines', async () => {
    const { cards, log, policy, card, folders } = appWithCard();
    log.append({ cardId: card.id, taskId: 't', at: 'now', raw: '{}', summaries: [{ kind: 'other', text: 'x' }] });
    const view = await new GetCardHandler(cards, log, policy, folders).execute(new GetCardQuery(card.id));
    expect(view).toMatchObject({ id: card.id, goal: 'G', sessionLines: [{ text: 'x' }] });
    expect(view).not.toHaveProperty('rejectsTo');
    expect(view).not.toHaveProperty('folder');
    expect(view).not.toHaveProperty('prevention');
    expect(view).not.toHaveProperty('preventions');
  });

  it('links a failed card and its prevention cards both ways', async () => {
    const { cards, store, log, policy, card, folders } = appWithCard();
    const made = createCard(
      {
        title: 'One origin',
        goal: 'G',
        work: { kind: 'repo', repoPath: '/r' },
        tasks: [{ agent: 'builder', title: 'B' }],
        prevention: { cardId: card.id, taskId: 't', key: 'one-origin' },
      },
      cards.context(),
    );
    const analysis: FailureAnalysis = {
      id: 'a',
      cardId: card.id,
      taskId: 't',
      agent: 'builder',
      failure: { kind: 'time_limit', elapsedMs: 1, limitMs: 1 },
      status: 'done',
      requestedAt: 'T',
      result: {
        kind: 'done',
        made: [{ cardId: made.card.id, key: 'one-origin', title: 'One origin' }],
        dropped: [],
        costUsd: 0.5,
        base: 'main',
        commit: 'abc',
      },
    };
    store.save({ ...made, analyses: [analysis] });
    const handler = new GetCardHandler(cards, log, policy, folders);
    expect((await handler.execute(new GetCardQuery(made.card.id))).prevention).toEqual({
      cardId: card.id,
      cardTitle: card.title,
      taskId: 't',
      key: 'one-origin',
    });
    expect((await handler.execute(new GetCardQuery(card.id))).preventions).toEqual([
      expect.objectContaining({
        status: 'done',
        made: [{ cardId: made.card.id, key: 'one-origin', title: 'One origin', column: 'backlog' }],
      }),
    ]);
  });

  it('gives a general-work card its folder and no repo', async () => {
    const { cards, log, policy, folders } = appWithCard();
    const card = cards.save(
      createCard(
        { title: 'T', goal: 'G', work: { kind: 'general' }, tasks: [{ agent: 'builder', title: 'B' }] },
        cards.context(),
      ),
    );
    const view = await new GetCardHandler(cards, log, policy, folders).execute(new GetCardQuery(card.id));
    expect(view).toMatchObject({ work: 'general', folder: `/work/${card.id}` });
    expect(view).not.toHaveProperty('repoPath');
  });

  it('names the agent a rejection would go back to while the card waits for review', async () => {
    const { cards, store, log, policy, folders } = appWithCard();
    const card = finishedChain();
    store.save({ card, events: [] });
    const view = await new GetCardHandler(cards, log, policy, folders).execute(new GetCardQuery(card.id));
    expect(view.rejectsTo).toBe('builder');
  });

  it('says why the card waits and what its sessions cost', async () => {
    const { cards, store, log, policy, folders } = appWithCard();
    const card = finishedChain();
    const at = { id: 'e', at: 'T', cardId: card.id, actor: { kind: 'server' } } as const;
    const reason = { kind: 'chain_finished', lastTaskId: 't' } as const;
    store.save({
      card,
      events: [{ ...at, type: 'card.review_requested', from: 'running', to: 'needs_review', reason }],
    });
    log.append({
      cardId: card.id,
      taskId: 't',
      at: 'z',
      raw: '{}',
      summaries: [{ kind: 'result', text: '', costUsd: 0.4 }],
    });
    const view = await new GetCardHandler(cards, log, policy, folders).execute(new GetCardQuery(card.id));
    expect(view).toMatchObject({ review: { reason: 'chain_finished', rejectsTo: 'builder' }, costUsd: 0.4 });
  });

  it('says on the tile and the page that a card’s agents committed nothing', async () => {
    const { cards, store, log, policy, folders, reads, watch, workspaces } = appWithCard();
    const card = finishedChain();
    const at = { id: 'e', at: 'T', cardId: card.id, actor: { kind: 'server' } } as const;
    const reason = { kind: 'chain_finished', lastTaskId: 't' } as const;
    store.save({
      card,
      events: [{ ...at, type: 'card.review_requested', from: 'running', to: 'needs_review', reason }],
    });
    workspaces.branchCommits = [];
    const expected = { noChanges: true, summary: expect.stringContaining('builder committed nothing') as unknown };
    const view = await new GetCardHandler(cards, log, policy, folders).execute(new GetCardQuery(card.id));
    expect(view.review).toMatchObject(expected);
    const board = await new GetBoardHandler(reads, watch, log, policy).execute();
    expect(board.find((t) => t.id === card.id)?.review).toMatchObject(expected);
  });

  it('does not find a card deleted for good, nor its trace', async () => {
    const { cards, store, log, policy, folders, card } = appWithCard();
    store.save({ card: { ...card, away: { kind: 'deleted', at: 'T' } }, events: [] });
    await expect(new GetCardHandler(cards, log, policy, folders).execute(new GetCardQuery(card.id))).rejects.toThrow(
      CardNotFoundError,
    );
    await expect(new GetCardTraceHandler(cards, store, log).execute(new GetCardTraceQuery(card.id))).rejects.toThrow(
      CardNotFoundError,
    );
  });

  it('refuses an unknown card', async () => {
    const { cards, log, policy, folders } = appWithCard();
    await expect(new GetCardHandler(cards, log, policy, folders).execute(new GetCardQuery('nope'))).rejects.toThrow(
      CardNotFoundError,
    );
  });
});

describe(GetCardTraceHandler.name, () => {
  it('returns the card’s events and session results in order', async () => {
    const { cards, store, log, card } = appWithCard();
    log.append({
      cardId: card.id,
      taskId: card.tasks[0]?.id ?? '',
      at: 'z',
      raw: '{}',
      summaries: [{ kind: 'result', text: '', turns: 3 }],
    });
    const trace = await new GetCardTraceHandler(cards, store, log).execute(new GetCardTraceQuery(card.id));
    expect(trace).toMatchObject([{ type: 'card.created' }, { type: 'session.result', turns: 3, agent: 'builder' }]);
  });

  it('refuses an unknown card', async () => {
    const { cards, store, log } = appWithCard();
    await expect(new GetCardTraceHandler(cards, store, log).execute(new GetCardTraceQuery('nope'))).rejects.toThrow(
      CardNotFoundError,
    );
  });
});
