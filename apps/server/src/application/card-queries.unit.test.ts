import { describe, expect, it } from 'vitest';
import { createCard, moveCardToReady } from '../domain/card.js';
import { pauseTask } from '../domain/control.js';
import { CardNotFoundError } from './card-access.js';
import {
  GetBoardHandler,
  GetBoardQuery,
  GetCardHandler,
  GetCardQuery,
  GetCardTraceHandler,
  GetCardTraceQuery,
} from './card-queries.js';
import { fakeApp, settle } from './fakes.test.js';

function appWithCard() {
  const app = fakeApp();
  const card = app.cards.save(
    createCard(
      { title: 'T', goal: 'G', repoPath: '/r', tasks: [{ agent: 'builder', title: 'Build' }] },
      app.cards.context(),
    ),
  );
  return { ...app, card };
}

describe(`${GetBoardHandler.name} badges`, () => {
  it('flags a card whose task is paused', async () => {
    const app = fakeApp();
    const tasks = [{ agent: 'builder', title: 'Build' }];
    const card = app.cards.save(createCard({ title: 'T', goal: 'G', repoPath: '/r', tasks }, app.cards.context()));
    app.cards.save(moveCardToReady(card, app.cards.context()));
    app.scheduler.fill();
    await settle();
    app.cards.save(pauseTask(app.cards.load(card.id), 1, app.cards.context()));
    expect(await new GetBoardHandler(app.store, app.watch).execute()).toMatchObject([{ id: card.id, flag: 'paused' }]);
  });
});

describe(GetBoardHandler.name, () => {
  it('lists every card as a summary', async () => {
    const { store, watch, card } = appWithCard();
    expect(new GetBoardQuery()).toBeInstanceOf(GetBoardQuery);
    expect(await new GetBoardHandler(store, watch).execute()).toEqual([
      {
        id: card.id,
        title: 'T',
        column: 'backlog',
        chain: [{ taskId: card.tasks[0]?.id, agent: 'builder', status: 'pending' }],
      },
    ]);
  });
});

describe(GetCardHandler.name, () => {
  it('returns the card with its session lines', async () => {
    const { cards, log, card } = appWithCard();
    log.append({ cardId: card.id, taskId: 't', at: 'now', raw: '{}', summaries: [{ kind: 'other', text: 'x' }] });
    const view = await new GetCardHandler(cards, log).execute(new GetCardQuery(card.id));
    expect(view).toMatchObject({ id: card.id, goal: 'G', sessionLines: [{ text: 'x' }] });
  });

  it('refuses an unknown card', async () => {
    const { cards, log } = appWithCard();
    await expect(new GetCardHandler(cards, log).execute(new GetCardQuery('nope'))).rejects.toThrow(CardNotFoundError);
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
