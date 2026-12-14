import { describe, expect, it } from 'vitest';
import type { Task } from '../../domain/card.js';
import { openDatabase } from './database.js';
import { jsonOrNull, optional, optionalJson, reviewJson, reviewOf, toAnalysis, toLesson, type Row } from './rows.js';

const task = (marks: Partial<Task> = {}): Task => ({
  id: 't',
  agent: 'reviewer',
  title: 'R',
  status: 'pending',
  ...marks,
});

describe('rows', () => {
  it('keeps a task’s review marks in one column, and none for a task without them', () => {
    const db = openDatabase(':memory:');
    db.exec('CREATE TABLE marks (review TEXT)');
    const insert = db.prepare('INSERT INTO marks (review) VALUES (?)');
    insert.run(reviewJson(task({ projectStep: true, strictness: 'strict' })));
    insert.run(reviewJson(task()));
    const rows = db.prepare('SELECT review FROM marks').all() as Row[];
    expect(rows.map((r) => reviewOf(r['review']))).toEqual([{ projectStep: true, strictness: 'strict' }, {}]);
  });

  it('reads optional text and JSON columns, leaving out the empty ones', () => {
    expect(optional('branch', 'task/t')).toEqual({ branch: 'task/t' });
    expect(optional('branch', null)).toEqual({});
    expect(optionalJson('note', '{"done":"x"}')).toEqual({ note: { done: 'x' } });
    expect(optionalJson('note', undefined)).toEqual({});
    expect(jsonOrNull(undefined)).toBeNull();
    expect(jsonOrNull({ a: 1 })).toBe('{"a":1}');
  });

  it('reads a lesson and a failure analysis from their rows', () => {
    const base = { id: 'l', card_id: 'c', task_id: 't', agent: 'builder', requested_at: 'now' };
    expect(toLesson({ ...base, comment: 'Say why', status: 'drafting', handoff_note: null, draft: null })).toEqual({
      id: 'l',
      cardId: 'c',
      taskId: 't',
      agent: 'builder',
      comment: 'Say why',
      status: 'drafting',
      requestedAt: 'now',
    });
    const failure = '{"kind":"turn_limit"}';
    expect(toAnalysis({ ...base, failure, status: 'analysing', result: null })).toMatchObject({
      failure: { kind: 'turn_limit' },
      status: 'analysing',
    });
  });
});
