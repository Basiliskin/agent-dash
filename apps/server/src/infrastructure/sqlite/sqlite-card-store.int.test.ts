import { describe, expect, it } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCard, finishTask, moveCardToReady, startCard, type Card, type EventContext } from '../../domain/card.js';
import { openDatabase } from './database.js';
import { SqliteCardStore } from './sqlite-card-store.js';

function context(): EventContext {
  let n = 0;
  return { at: '2026-11-13T10:00:00.000Z', nextId: () => `id-${String(++n)}-${String(Math.random())}` };
}

function newChange() {
  return createCard({ title: 'T', goal: 'G', repoPath: '/r', agent: 'builder' }, context());
}

describe(SqliteCardStore.name, () => {
  it('saves a new card with its task and reads it back', () => {
    const store = new SqliteCardStore(openDatabase(':memory:'));
    const { card } = newChange();
    store.save({ card, events: [] });
    expect(store.get(card.id)).toEqual(card);
    expect(store.get('missing')).toBeUndefined();
  });

  it('keeps cards in the order they were created', () => {
    const store = new SqliteCardStore(openDatabase(':memory:'));
    const first = newChange();
    const second = newChange();
    store.save(first);
    store.save(second);
    expect(store.list().map((c) => c.id)).toEqual([first.card.id, second.card.id]);
  });

  it('updates the card and task as they move, keeping workspace, handoff note and failure', () => {
    const db = openDatabase(':memory:');
    const store = new SqliteCardStore(db);
    const created = newChange();
    store.save(created);
    const ready = moveCardToReady(created.card, context());
    store.save(ready);
    const running = startCard(ready.card, { sessionId: 's', worktreePath: '/wt', branch: 'task/x' }, context());
    store.save(running);
    const finished = finishTask(running.card, { kind: 'succeeded', resultText: 'no note' }, context());
    store.save(finished);

    const stored = store.get(created.card.id);
    expect(stored).toEqual(finished.card);
    expect(stored?.readyAt).toBe(ready.card.readyAt);
    expect(stored?.tasks[0]).toMatchObject({
      sessionId: 's',
      branch: 'task/x',
      failure: { kind: 'handoff_note_incomplete' },
    });

    const done: Card = {
      ...finished.card,
      tasks: [{ ...(finished.card.tasks[0] ?? fail()), handoffNote: { done: 'a', found: 'b', left: 'c', risks: 'd' } }],
    };
    store.save({ card: done, events: [] });
    expect(store.get(done.id)?.tasks[0]?.handoffNote).toEqual({ done: 'a', found: 'b', left: 'c', risks: 'd' });

    const approved: Card = {
      ...done,
      pullRequestUrl: 'https://pr/1',
      tasks: done.tasks.map((t) => ({ ...t, resumed: true })),
    };
    store.save({ card: approved, events: [] });
    expect(store.get(done.id)).toEqual(approved);

    const types = db
      .prepare('SELECT type FROM domain_events ORDER BY seq')
      .all()
      .map((r) => r['type']);
    expect(types).toEqual([
      'card.created',
      'card.moved_to_ready',
      'card.started',
      'task.started',
      'task.failed',
      'card.review_requested',
    ]);
  });

  it('writes neither the state nor the events when any part of the save fails', () => {
    const db = openDatabase(':memory:');
    const store = new SqliteCardStore(db);
    const created = newChange();
    const duplicate = { ...created, events: [...created.events, ...created.events] };
    expect(() => {
      store.save(duplicate);
    }).toThrow();
    expect(store.get(created.card.id)).toBeUndefined();
    expect(db.prepare('SELECT COUNT(*) AS n FROM domain_events').get()?.['n']).toBe(0);
  });

  it('creates the database file and its folder on disk', () => {
    const path = join(mkdtempSync(join(tmpdir(), 'board-')), 'nested', 'board.db');
    const store = new SqliteCardStore(openDatabase(path));
    const { card } = newChange();
    store.save({ card, events: [] });
    expect(new SqliteCardStore(openDatabase(path)).get(card.id)?.title).toBe('T');
  });
});

function fail(): never {
  throw new Error('expected a task');
}
