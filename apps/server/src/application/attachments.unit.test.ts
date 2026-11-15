import { describe, expect, it } from 'vitest';
import { AttachmentNotFoundError, Attachments, ReadAttachmentHandler, ReadAttachmentQuery } from './attachments.js';
import { CreateCardCommand, CreateCardHandler } from './create-card.js';
import { createCard } from '../domain/card.js';
import { cardTrace } from './card-trace.js';
import { fakeApp } from './fakes.test.js';

const input = { title: 'Fix', goal: 'See [file 1]', work: { kind: 'repo', repoPath: '/repo' } } as const;
const LOG = { number: 1, name: 'server.log', mediaType: 'text/plain', bytes: new Uint8Array([104, 105]) };

async function cardWithLog() {
  const app = fakeApp();
  const view = await new CreateCardHandler(app.cards, app.newCards, app.attachments).execute(
    new CreateCardCommand(input, [LOG]),
  );
  return { app, id: view.id };
}

describe(ReadAttachmentHandler.name, () => {
  it('reads one of the card’s files by its number', async () => {
    const { app, id } = await cardWithLog();
    const read = await new ReadAttachmentHandler(app.cards, app.attachments).execute(new ReadAttachmentQuery(id, 1));
    expect(read).toEqual({
      attachment: { number: 1, name: 'server.log', mediaType: 'text/plain', size: 2 },
      bytes: LOG.bytes,
    });
  });

  it('refuses a number the card has no file for, and a card with none', async () => {
    const { app, id } = await cardWithLog();
    const handler = new ReadAttachmentHandler(app.cards, app.attachments);
    await expect(handler.execute(new ReadAttachmentQuery(id, 2))).rejects.toThrow(AttachmentNotFoundError);
    await expect(handler.execute(new ReadAttachmentQuery(id, 2))).rejects.toThrow('has no attachment 2');
    const bare = await new CreateCardHandler(app.cards, app.newCards, app.attachments).execute(
      new CreateCardCommand(input),
    );
    await expect(handler.execute(new ReadAttachmentQuery(bare.id, 1))).rejects.toThrow(AttachmentNotFoundError);
  });
});

describe('the trace of a card with files', () => {
  it('shows the files beside the event whose text they came with', async () => {
    const { app, id } = await cardWithLog();
    const [created] = cardTrace(app.cards.load(id), app.cards.history(id), []);
    expect(created).toMatchObject({ type: 'card.created', attachments: [{ number: 1, name: 'server.log' }] });
  });
});

describe(Attachments.name, () => {
  it('writes nothing and lists nothing for a message without files', async () => {
    const app = fakeApp();
    const change = createCard({ ...input, tasks: [{ agent: 'builder', title: 'Fix' }] }, app.cards.context());
    expect(await new Attachments(app.attachmentFiles).add(change, [])).toEqual({ change, lines: [] });
    expect(app.attachmentFiles.saved.size).toBe(0);
  });
});
