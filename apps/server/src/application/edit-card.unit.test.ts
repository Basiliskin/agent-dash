import { describe, expect, it } from 'vitest';
import { createCard, DomainError } from '../domain/card.js';
import { UnknownAgentError } from './ports.js';
import { CardNotFoundError } from './card-access.js';
import { EditCardCommand, EditCardHandler } from './edit-card.js';
import { fakeApp } from './fakes.test.js';

function newCard(app = fakeApp()) {
  const tasks = [{ agent: 'builder', title: 'Build' }];
  const card = app.cards.save(
    createCard({ title: 'T', goal: 'G', work: { kind: 'repo', repoPath: '/repo' }, tasks }, app.cards.context()),
  );
  return { app, card, handler: new EditCardHandler(app.cards, app.attachments, app.agents) };
}

describe(EditCardHandler.name, () => {
  it('saves the new title and goal with their event', async () => {
    const { app, card, handler } = newCard();

    const view = await handler.execute(new EditCardCommand(card.id, { title: 'T2', goal: 'G2' }));

    expect(view).toMatchObject({ id: card.id, title: 'T2' });
    expect(app.store.get(card.id)).toMatchObject({ title: 'T2', goal: 'G2' });
    expect(app.store.history(card.id).at(-1)).toMatchObject({ type: 'card.edited', title: 'T2', goal: 'G2' });
  });

  it("adds files to the goal, numbered after the card's, and writes them", async () => {
    const { app, card, handler } = newCard();
    const file = { number: 1, name: 'menu.png', mediaType: 'image/png', bytes: new Uint8Array([7]) };

    await handler.execute(new EditCardCommand(card.id, { title: 'T', goal: 'G [image 1]' }, [file]));

    const attachment = { number: 1, name: 'menu.png', mediaType: 'image/png', size: 1 };
    expect(app.store.get(card.id)?.attachments).toEqual([attachment]);
    expect(app.store.history(card.id).at(-1)).toMatchObject({ type: 'card.edited', attachments: [attachment] });
    expect(app.attachmentFiles.saved.has(`/attachments/${card.id}/1-menu.png`)).toBe(true);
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

  it('saves the chain’s waiting tasks, checking only the agents it did not have', async () => {
    const { app, card, handler } = newCard();
    const kept = card.tasks.map((t) => ({ taskId: t.id, agent: t.agent, title: t.title }));
    const tasks = [...kept, { agent: 'reviewer', title: 'Review' }];

    await handler.execute(new EditCardCommand(card.id, { title: 'T', goal: 'G', tasks }));

    expect(app.store.get(card.id)?.tasks.map((t) => t.agent)).toEqual(['builder', 'reviewer']);
    expect(app.store.history(card.id).at(-1)).toMatchObject({ type: 'card.chain_edited' });
  });

  it('refuses an agent that has no folder, recording nothing', async () => {
    const { app, card, handler } = newCard();
    const tasks = [{ agent: 'ghost', title: 'Haunt' }];
    await expect(handler.execute(new EditCardCommand(card.id, { title: 'T', goal: 'G', tasks }))).rejects.toThrow(
      UnknownAgentError,
    );
    expect(app.store.history(card.id)).toHaveLength(1);
  });
});
