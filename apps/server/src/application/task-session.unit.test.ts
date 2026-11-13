import { describe, expect, it } from 'vitest';
import { createCard, moveCardToReady, startCard, type Card } from '../domain/card.js';
import { fakeApp } from './fakes.test.js';
import { TaskSession } from './task-session.js';

const HANDOFF = '## Done\nA\n## Found\nB\n## Left\nC\n## Risks\nD';
const result = (text: string, isError = false): string =>
  JSON.stringify({ type: 'result', result: text, is_error: isError });

function runningApp() {
  const app = fakeApp();
  const { cards } = app;
  const created = cards.save(createCard({ title: 'T', goal: 'G', repoPath: '/r', agent: 'builder' }, cards.context()));
  const ready = cards.save(moveCardToReady(created, cards.context()));
  const card: Card = cards.save(
    startCard(ready, { sessionId: 's', worktreePath: '/wt', branch: 'task/x' }, cards.context()),
  );
  const taskId = card.tasks[0]?.id ?? '';
  return { ...app, card, taskId };
}

describe(TaskSession.name, () => {
  it('stores each line and pushes its readable entries to live viewers', () => {
    const { session, card, taskId, log, feed } = runningApp();
    session.record(card.id, taskId, '{"type":"system","subtype":"init","model":"m"}');
    expect(log.lines).toHaveLength(1);
    expect(feed.published.at(-1)).toMatchObject({
      cardId: card.id,
      item: { type: 'session_lines', lines: [{ kind: 'init', taskId, at: '2026-11-13T10:00:00.000Z' }] },
    });
  });

  it('stores a line with nothing readable in it without pushing anything', () => {
    const { session, card, taskId, feed } = runningApp();
    const before = feed.published.length;
    session.record(card.id, taskId, '{"type":"assistant","message":{"content":[]}}');
    expect(feed.published).toHaveLength(before);
  });

  it('finishes the task from its last result and sends the card to review', () => {
    const { session, card, taskId, store } = runningApp();
    session.record(card.id, taskId, result(HANDOFF));
    session.finish(card.id, taskId, { code: 0 }, 40);
    expect(store.get(card.id)?.column).toBe('needs_review');
    expect(store.get(card.id)?.tasks[0]).toMatchObject({ status: 'done', handoffNote: { done: 'A' } });
  });

  it('fails the task when the session ended without a result', () => {
    const { session, card, taskId, store } = runningApp();
    session.finish(card.id, taskId, { code: 143 }, 40);
    expect(store.get(card.id)?.tasks[0]).toMatchObject({
      status: 'failed',
      failure: { kind: 'session_error', exitCode: 143 },
    });
  });

  it('gives the runner a listener that records lines and then finishes', () => {
    const { session, card, taskId, store, log } = runningApp();
    const listener = session.listener(card.id, taskId, 40);
    listener.onLine(result(HANDOFF));
    listener.onExit({ code: 0 });
    expect(log.lines).toHaveLength(1);
    expect(store.get(card.id)?.column).toBe('needs_review');
  });
});

describe('TaskSession limits and settling', () => {
  it('fails the task at the turn limit it ran with', () => {
    const { session, card, taskId, store } = runningApp();
    const listener = session.listener(card.id, taskId, 40);
    listener.onLine(JSON.stringify({ type: 'result', subtype: 'error_max_turns', is_error: true, num_turns: 41 }));
    listener.onExit({ code: 1 });
    expect(store.get(card.id)?.tasks[0]?.failure).toEqual({ kind: 'turn_limit', turns: 41, limit: 40 });
  });

  it('tells its listeners each time a task finishes or fails', () => {
    const { session, card, taskId } = runningApp();
    let settled = 0;
    session.onTaskSettled(() => (settled += 1));
    session.finish(card.id, taskId, { code: null, timedOut: { elapsedMs: 2, limitMs: 1 } }, 40);
    expect(settled).toBe(1);
  });
});

describe('TaskSession.fail', () => {
  it('fails the running task with the message and sends the card to review', () => {
    const { session, card, store } = runningApp();
    session.fail(card.id, 'Could not start the task');
    expect(store.get(card.id)?.column).toBe('needs_review');
    expect(store.get(card.id)?.tasks[0]?.failure).toEqual({
      kind: 'session_error',
      message: 'Could not start the task',
    });
  });
});
