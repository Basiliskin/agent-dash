import { describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inTransaction, openDatabase } from './database.js';

describe('openDatabase', () => {
  it('creates the file, its folder and every table', () => {
    const path = join(mkdtempSync(join(tmpdir(), 'board-')), 'deep', 'board.db');
    const db = openDatabase(path);
    expect(existsSync(path)).toBe(true);
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all();
    expect(tables.map((t) => t['name'])).toEqual(
      expect.arrayContaining(['cards', 'domain_events', 'session_lines', 'tasks']),
    );
  });

  it('opens an existing file again without losing data', () => {
    const path = join(mkdtempSync(join(tmpdir(), 'board-')), 'board.db');
    openDatabase(path).exec(
      "INSERT INTO session_lines (card_id, task_id, at, raw, summaries) VALUES ('c', 't', 'now', 'x', '[]')",
    );
    expect(openDatabase(path).prepare('SELECT COUNT(*) AS n FROM session_lines').get()?.['n']).toBe(1);
  });
});

describe('inTransaction', () => {
  const insert = "INSERT INTO session_lines (card_id, task_id, at, raw, summaries) VALUES ('c', 't', 'now', 'x', '[]')";
  const count = (db: ReturnType<typeof openDatabase>) =>
    db.prepare('SELECT COUNT(*) AS n FROM session_lines').get()?.['n'];

  it('commits the work and returns its result', () => {
    const db = openDatabase(':memory:');
    expect(inTransaction(db, () => (db.exec(insert), 42))).toBe(42);
    expect(count(db)).toBe(1);
  });

  it('rolls back everything and rethrows when the work fails', () => {
    const db = openDatabase(':memory:');
    expect(() =>
      inTransaction(db, () => {
        db.exec(insert);
        throw new Error('boom');
      }),
    ).toThrow('boom');
    expect(count(db)).toBe(0);
  });
});
