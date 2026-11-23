import { describe, expect, it } from 'vitest';
import { AUTO_WAIT_MS } from '../../domain/auto.js';
import { autoApp, events, stopped } from './auto-fakes.test.js';
import { DomainError, createCard, type Card } from '../../domain/card.js';
import { deleteCard } from '../../domain/archive.js';
import {
  GetAutoHandler,
  GetAutoQuery,
  SaveAutoSettingCommand,
  SaveAutoSettingHandler,
  SendAutoReplyNowCommand,
  SendAutoReplyNowHandler,
  SetCardAutoCommand,
  SetCardAutoHandler,
  SetCardAutoMergeCommand,
  SetCardAutoMergeHandler,
  UndoAutoReplyCommand,
  UndoAutoReplyHandler,
} from './auto-commands.js';
import { BUILDER } from './auto-fakes.test.js';

describe(`Auto’s commands and ${GetAutoQuery.name}`, () => {
  it('turns a card’s Auto merge on and off, with its event, and refuses general work', async () => {
    const app = autoApp();
    const card = stopped(app);
    const handler = new SetCardAutoMergeHandler(app.cards, app.replies);
    const on = await handler.execute(new SetCardAutoMergeCommand(card.id, true));
    expect(on.cards[card.id]).toMatchObject({ autoMerge: true });
    const off = await handler.execute(new SetCardAutoMergeCommand(card.id, false));
    expect(off.cards[card.id]).not.toHaveProperty('autoMerge');
    expect(events(app, 'card.auto_merge_set')).toEqual([
      expect.objectContaining({ on: true }),
      expect.objectContaining({ on: false }),
    ]);
    const general = app.cards.save(
      createCard({ title: 'G', goal: 'G', work: { kind: 'general' }, tasks: BUILDER }, app.cards.context()),
    );
    await expect(handler.execute(new SetCardAutoMergeCommand(general.id, true))).rejects.toThrow(DomainError);
  });

  it('does not send a reply the user pressed Undo on, and the stop waits for them', async () => {
    const app = autoApp();
    const card = stopped(app);
    const view = await new UndoAutoReplyHandler(app.replies).execute(new UndoAutoReplyCommand(card.id));
    expect(view.cards[card.id]).toEqual({ on: true, held: 'You pressed Undo' });
    await app.timers.pass(AUTO_WAIT_MS);
    expect(app.publisher.published).toEqual([]);
    expect(events(app, 'card.auto_undone')).toEqual([
      expect.objectContaining({ actor: { kind: 'user' }, reply: 'Approve' }),
    ]);
    await expect(app.replies.sendNow(card.id)).rejects.toThrow(DomainError);
    expect(() => {
      app.replies.undo(card.id);
    }).toThrow(DomainError);
  });

  it('sends the reply at once when the user presses Send now', async () => {
    const app = autoApp();
    const card = stopped(app);
    const view = await new SendAutoReplyNowHandler(app.replies).execute(new SendAutoReplyNowCommand(card.id));
    expect(view.cards[card.id]).toEqual({ on: true });
    expect(app.store.get(card.id)?.column).toBe('done');
    expect(app.timers.live(AUTO_WAIT_MS)).toEqual([]);
  });

  it('follows the switch in Settings, and the card’s own switch over it', async () => {
    const app = autoApp();
    const card = stopped(app);
    const off = await new SaveAutoSettingHandler(app.state, app.replies).execute(new SaveAutoSettingCommand(false));
    expect(off.on).toBe(false);
    expect(app.setting.events).toEqual([
      expect.objectContaining({ type: 'settings.auto_saved', from: true, to: false }),
    ]);
    expect(app.timers.live(AUTO_WAIT_MS)).toEqual([]);

    const own = await new SetCardAutoHandler(app.cards, app.replies).execute(new SetCardAutoCommand(card.id, true));
    expect(own.cards[card.id]).toMatchObject({ on: true, own: true, pending: { reply: 'Approve' } });
    expect(events(app, 'card.auto_set')).toEqual([expect.objectContaining({ on: true })]);

    const follows = await new SetCardAutoHandler(app.cards, app.replies).execute(new SetCardAutoCommand(card.id, null));
    expect(follows.cards[card.id]).toEqual({ on: false, held: 'Auto is off for this card' });
  });

  it('shows every card but deleted ones, and what Auto waits for', async () => {
    const app = autoApp();
    const card = stopped(app);
    const backlog = app.cards.save(
      createCard({ title: 'B', goal: 'G', work: { kind: 'general' }, tasks: BUILDER }, app.cards.context()),
    );
    app.cards.save(deleteCard(backlog, app.cards.context()));
    const failing = stopped(app, 'fails');
    const task = failing.tasks[0];
    const drafting = {
      ...failing,
      tasks: [{ ...task, sendBackDraft: { id: 'd', status: 'drafting', requestedAt: 'now' } }],
    } as Card;
    app.cards.save({ card: drafting, events: [] });
    const view = await new GetAutoHandler(app.replies).execute();
    expect(Object.keys(view.cards)).toEqual([card.id, failing.id]);
    expect(view.cards[failing.id]).toEqual({ on: true, waiting: 'Waiting for the send-back draft' });
  });
});
