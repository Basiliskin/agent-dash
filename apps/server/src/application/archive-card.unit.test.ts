import { describe, expect, it } from 'vitest';
import { createCard, DomainError } from '../domain/card.js';
import {
  ArchiveCardCommand,
  ArchiveCardHandler,
  DeleteCardCommand,
  DeleteCardHandler,
  RestoreCardCommand,
  RestoreCardHandler,
} from './archive-card.js';
import { CardNotFoundError } from './card-access.js';
import { fakeApp } from './fakes.test.js';

function doneCard() {
  const app = fakeApp();
  const tasks = [{ agent: 'builder', title: 'Build' }];
  const made = app.cards.save(
    createCard({ title: 'T', goal: 'G', work: { kind: 'repo', repoPath: '/repo' }, tasks }, app.cards.context()),
  );
  const card = app.cards.save({ card: { ...made, column: 'done' }, events: [] });
  return {
    app,
    card,
    archive: (id = card.id) => new ArchiveCardHandler(app.cards).execute(new ArchiveCardCommand(id)),
    restore: (id = card.id) => new RestoreCardHandler(app.cards).execute(new RestoreCardCommand(id)),
    remove: (id = card.id) => new DeleteCardHandler(app.cards).execute(new DeleteCardCommand(id)),
  };
}

describe('archiving, restoring and deleting a card', () => {
  it('archives a Done card and restores it, each with its event', async () => {
    const { app, card, archive, restore } = doneCard();

    expect(await archive()).toMatchObject({ id: card.id, column: 'done' });
    expect(app.store.get(card.id)?.away).toEqual({ kind: 'archived', at: app.clock.at });
    await restore();

    expect(app.store.get(card.id)).not.toHaveProperty('away');
    expect(app.store.history(card.id).map((e) => e.type)).toEqual(['card.created', 'card.archived', 'card.restored']);
    expect(app.feed.published.at(-1)).toEqual({ cardId: card.id, item: { type: 'card_changed', column: 'done' } });
  });

  it('deletes a card for good: after that it is not found, and nothing can bring it back', async () => {
    const { app, card, archive, restore, remove } = doneCard();
    await archive();

    await remove();

    expect(app.store.get(card.id)?.away?.kind).toBe('deleted');
    expect(app.store.history(card.id).at(-1)).toMatchObject({ type: 'card.deleted', wasArchived: true });
    await expect(restore()).rejects.toThrow(CardNotFoundError);
    await expect(remove()).rejects.toThrow(CardNotFoundError);
  });

  it('deletes a Backlog card for good, recording its column, in the same save as its event', async () => {
    const { app, card, archive, remove } = doneCard();
    app.cards.save({ card: { ...card, column: 'backlog' }, events: [] });

    expect(await remove()).toMatchObject({ id: card.id, column: 'backlog' });

    expect(app.store.get(card.id)?.away?.kind).toBe('deleted');
    expect(app.store.history(card.id).at(-1)).toMatchObject({ type: 'card.deleted', fromColumn: 'backlog' });
    await expect(archive()).rejects.toThrow(CardNotFoundError);
  });

  it('refuses a card that is in neither Done nor Backlog, and an unknown one', async () => {
    const { app, card, archive, remove } = doneCard();
    app.cards.save({ card: { ...card, column: 'ready' }, events: [] });
    await expect(remove()).rejects.toThrow('it is in ready');
    app.cards.save({ card: { ...card, column: 'needs_review' }, events: [] });

    await expect(archive()).rejects.toThrow(DomainError);
    await expect(remove()).rejects.toThrow(DomainError);
    await expect(archive('nope')).rejects.toThrow(CardNotFoundError);
  });
});
