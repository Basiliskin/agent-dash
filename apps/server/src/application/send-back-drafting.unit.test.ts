import { describe, expect, it, vi } from 'vitest';
import type { BoardEvent } from '@agent-board/events';
import { createCard, moveCardToReady, startCard, type Card, type Task } from '../domain/card.js';
import { requestSendBackDraft } from '../domain/send-back-draft.js';
import { killTask } from '../domain/control.js';
import { reviewOf } from './card-views.js';
import { FakeSendBackDrafter, InMemoryCardStore, fakeApp, settle } from './fakes.test.js';
import { SendBackDrafting } from './send-back-drafting.js';

function draftingApp() {
  const app = fakeApp();
  const sendBack = new FakeSendBackDrafter();
  const make = () => new SendBackDrafting(app.cards, app.log, app.policy, sendBack);
  return { ...app, sendBack, drafting: make(), make };
}

type App = ReturnType<typeof draftingApp>;

function running(app: App): Card {
  const { cards } = app;
  const made = createCard(
    {
      title: 'Attach files',
      goal: 'Let the user attach files.',
      work: { kind: 'repo', repoPath: '/repo' },
      tasks: [{ agent: 'builder', title: 'Build it' }],
    },
    cards.context(),
  );
  const ready = cards.save(moveCardToReady(cards.save(made), cards.context()));
  return cards.save(startCard(ready, { sessionId: 's', worktreePath: '/wt', branch: 'task/x' }, cards.context()));
}

/** Runs the card's task to its turn limit, after a port clash in its session and a cost of `costUsd`. */
async function failOnTurns(app: App, card: Card, costUsd = 0.5): Promise<string> {
  const taskId = card.tasks[0]?.id ?? '';
  app.log.append({
    cardId: card.id,
    taskId,
    at: 'now',
    raw: '{}',
    summaries: [{ kind: 'tool_result', toolName: 'Bash', text: 'EADDRINUSE :3000', isError: true }],
  });
  const listener = app.session.listener(card.id, taskId, 60);
  const result = { type: 'result', subtype: 'error_max_turns', is_error: true, num_turns: 61, total_cost_usd: costUsd };
  listener.onLine(JSON.stringify(result));
  listener.onExit({ code: 1 });
  await idle();
  return taskId;
}

async function idle(): Promise<void> {
  for (let i = 0; i < 20; i += 1) await settle();
}

function ofType<T extends BoardEvent['type']>(app: App, type: T): Extract<BoardEvent, { type: T }>[] {
  return app.store.events.filter((e): e is Extract<BoardEvent, { type: T }> => e.type === type);
}

function saved(app: App, card: Card): Card {
  const found = app.store.get(card.id);
  if (!found) throw new Error(`no card ${card.id}`);
  return found;
}

function draftOf(app: App, card: Card) {
  return saved(app, card).tasks[0]?.sendBackDraft;
}

describe(SendBackDrafting.name, () => {
  it('writes a send-back comment from the failed session when a task fails, and the review shows it', async () => {
    const app = draftingApp();
    const card = running(app);
    const taskId = await failOnTurns(app, card);

    const [prompt] = app.sendBack.prompts;
    expect(prompt).toContain('EADDRINUSE :3000');
    expect(prompt).toContain('Let the user attach files.');
    const comment = 'Free port 3000, then run the tests once.';
    expect(draftOf(app, card)).toMatchObject({ status: 'written', comment, costUsd: 0.03 });
    expect(ofType(app, 'send_back.draft_requested')).toEqual([
      expect.objectContaining({ taskId, agent: 'builder', failure: { kind: 'turn_limit', turns: 61, limit: 60 } }),
    ]);
    expect(ofType(app, 'send_back.drafted')).toEqual([expect.objectContaining({ taskId, comment, costUsd: 0.03 })]);
    expect(reviewOf(saved(app, card), app.store.history(card.id))?.sendBackDraft).toMatchObject({
      status: 'written',
      comment,
    });
  });

  it('records why there is no comment when the session fails or its answer cannot be read', async () => {
    const app = draftingApp();
    app.sendBack.fail = true;
    const card = running(app);
    await failOnTurns(app, card);
    expect(draftOf(app, card)).toMatchObject({ status: 'failed', message: 'claude exited with 1' });

    const timedOut = draftingApp();
    vi.spyOn(timedOut.sendBack, 'draft').mockRejectedValue('timed out');
    const slow = running(timedOut);
    await failOnTurns(timedOut, slow);
    expect(draftOf(timedOut, slow)).toMatchObject({ status: 'failed', message: 'timed out' });

    const other = draftingApp();
    other.sendBack.answer = { text: 'No tags here', costUsd: 0.02 };
    const unread = running(other);
    await failOnTurns(other, unread);
    expect(draftOf(other, unread)).toMatchObject({ status: 'failed', costUsd: 0.02 });
    expect(ofType(other, 'send_back.draft_failed')).toEqual([
      expect.objectContaining({ message: 'The send-back drafting session’s answer could not be read' }),
    ]);
  });

  it('writes nothing for a task the user stopped, nor for a card past its cost limit', async () => {
    const app = draftingApp();
    const stopped = running(app);
    app.cards.save(killTask(saved(app, stopped), app.cards.context()));
    await idle();

    const spent = running(app);
    await failOnTurns(app, spent, 4.9);
    app.log.append({
      cardId: spent.id,
      taskId: 'other',
      at: 'now',
      raw: '{}',
      summaries: [{ kind: 'result', text: '', costUsd: 1 }],
    });
    await app.drafting.request(spent.id, spent.tasks[0]?.id ?? '');
    expect(ofType(app, 'send_back.draft_requested').map((e) => e.cardId)).toEqual([spent.id]);
    await app.drafting.request(spent.id, 'no-such-task');
    expect(app.sendBack.prompts).toHaveLength(1);
  });

  it('writes again, after a restart, a draft that was still being written', async () => {
    const app = draftingApp();
    const card = running(app);
    await failOnTurns(app, card);
    const failed = saved(app, card);
    const [task] = failed.tasks as [Task];
    app.cards.save(requestSendBackDraft(failed, task, app.cards.context()));
    expect(draftOf(app, card)).toMatchObject({ status: 'drafting' });

    app.make().onApplicationBootstrap();
    await idle();
    expect(draftOf(app, card)).toMatchObject({ status: 'written' });
  });

  it('leaves the draft as it was when its answer cannot be recorded', async () => {
    const app = draftingApp();
    const card = running(app);
    const store = app.store;
    const save = vi.spyOn(store, 'save');
    save.mockImplementation((change) => {
      if (change.events.some((e) => e.type === 'send_back.drafted')) throw new Error('database is locked');
      InMemoryCardStore.prototype.save.call(store, change);
    });
    await failOnTurns(app, card);
    save.mockRestore();
    expect(draftOf(app, card)).toMatchObject({ status: 'drafting' });
  });
});
