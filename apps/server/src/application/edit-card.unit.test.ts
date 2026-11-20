import { describe, expect, it } from 'vitest';
import { createCard, DomainError } from '../domain/card.js';
import { CardNotFoundError } from './card-access.js';
import { EditCardCommand, EditCardHandler } from './edit-card.js';
import { fakeApp } from './fakes.test.js';

function newCard(app = fakeApp()) {
  const tasks = [{ agent: 'builder', title: 'Build' }];
  const card = app.cards.save(
    createCard({ title: 'T', goal: 'G', work: { kind: 'repo', repoPath: '/repo' }, tasks }, app.cards.context()),
  );
  return { app, card, handler: new EditCardHandler(app.cards) };
}

describe(EditCardHandler.name, () => {
  it('saves the new title and goal with their event', async () => {
    const { app, card, handler } = newCard();

    const view = await handler.execute(new EditCardCommand(card.id, { title: 'T2', goal: 'G2' }));

    expect(view).toMatchObject({ id: card.id, title: 'T2' });
    expect(app.store.get(card.id)).toMatchObject({ title: 'T2', goal: 'G2' });
    expect(app.store.history(card.id).at(-1)).toMatchObject({ type: 'card.edited', title: 'T2', goal: 'G2' });
  });

  it('saves nothing when the domain refuses', async () => {
    const { app, card, handler } = newCard();
    await expect(handler.execute(new EditCardCommand(card.id, { title: 'T', goal: 'G' }))).rejects.toThrow(DomainError);
    expect(app.store.history(card.id)).toHaveLength(1);
  });

  it('does not find a deleted card', async () => {
    const { app, card, handler } = newCard();
    app.cards.save({ card: { ...card, away: { kind: 'deleted', at: 'T' } }, events: [] });
    await expect(handler.execute(new EditCardCommand(card.id, { title: 'T2', goal: 'G2' }))).rejects.toThrow(
      CardNotFoundError,
    );
  });
});
