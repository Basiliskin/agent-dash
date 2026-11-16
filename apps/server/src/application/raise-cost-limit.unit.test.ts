import { describe, expect, it } from 'vitest';
import { createCard, DomainError } from '../domain/card.js';
import { CardNotFoundError } from './card-access.js';
import { CardCost } from './chain-policy.js';
import { fakeApp } from './fakes.test.js';
import { RaiseCostLimitCommand, RaiseCostLimitHandler } from './raise-cost-limit.js';

function newCard(app = fakeApp()) {
  const tasks = [{ agent: 'builder', title: 'Build' }];
  const card = app.cards.save(
    createCard({ title: 'T', goal: 'G', work: { kind: 'repo', repoPath: '/repo' }, tasks }, app.cards.context()),
  );
  return { app, card, handler: new RaiseCostLimitHandler(app.cards, new CardCost({ cardCostUsd: () => 5 }, app.log)) };
}

describe(RaiseCostLimitHandler.name, () => {
  it('gives the card its own limit, raised from the default, with its event', async () => {
    const { app, card, handler } = newCard();

    await handler.execute(new RaiseCostLimitCommand(card.id, 9));

    expect(app.store.get(card.id)?.costLimitUsd).toBe(9);
    expect(app.store.history(card.id).at(-1)).toMatchObject({
      type: 'card.cost_limit_raised',
      fromUsd: 5,
      toUsd: 9,
    });
  });

  it('does not find a deleted card', async () => {
    const { app, card, handler } = newCard();
    app.cards.save({ card: { ...card, away: { kind: 'deleted', at: 'T' } }, events: [] });
    await expect(handler.execute(new RaiseCostLimitCommand(card.id, 9))).rejects.toThrow(CardNotFoundError);
  });

  it('raises from the card’s own limit once it has one, and never lowers it', async () => {
    const { app, card, handler } = newCard();
    await handler.execute(new RaiseCostLimitCommand(card.id, 9));

    await expect(handler.execute(new RaiseCostLimitCommand(card.id, 7))).rejects.toThrow(DomainError);
    await handler.execute(new RaiseCostLimitCommand(card.id, 12));

    expect(app.store.history(card.id).at(-1)).toMatchObject({ fromUsd: 9, toUsd: 12 });
  });
});
