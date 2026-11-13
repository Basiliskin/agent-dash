import { describe, expect, it } from 'vitest';
import { createCard } from '../domain/card.js';
import { CardNotFoundError } from './card-access.js';
import { GetBoardHandler, GetBoardQuery, GetCardHandler, GetCardQuery } from './card-queries.js';
import { fakeApp } from './fakes.test.js';

function appWithCard() {
  const app = fakeApp();
  const card = app.cards.save(
    createCard({ title: 'T', goal: 'G', repoPath: '/r', agent: 'builder' }, app.cards.context()),
  );
  return { ...app, card };
}

describe(GetBoardHandler.name, () => {
  it('lists every card as a summary', async () => {
    const { store, card } = appWithCard();
    expect(new GetBoardQuery()).toBeInstanceOf(GetBoardQuery);
    expect(await new GetBoardHandler(store).execute()).toEqual([
      { id: card.id, title: 'T', column: 'backlog', agent: 'builder' },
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
