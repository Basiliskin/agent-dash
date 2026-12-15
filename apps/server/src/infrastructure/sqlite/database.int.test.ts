import { describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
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
      expect.arrayContaining(['cards', 'domain_events', 'failure_analyses', 'session_lines', 'tasks']),
    );
  });

  it('opens an existing file again without losing data', () => {
    const path = join(mkdtempSync(join(tmpdir(), 'board-')), 'board.db');
    openDatabase(path).exec(
      "INSERT INTO session_lines (card_id, task_id, at, raw, summaries) VALUES ('c', 't', 'now', 'x', '[]')",
    );
    expect(openDatabase(path).prepare('SELECT COUNT(*) AS n FROM session_lines').get()?.['n']).toBe(1);
  });

  it('adds the columns a database from an earlier version is missing', () => {
    const path = join(mkdtempSync(join(tmpdir(), 'board-')), 'board.db');
    const old = new DatabaseSync(path);
    old.exec('CREATE TABLE cards (id TEXT PRIMARY KEY); CREATE TABLE tasks (id TEXT PRIMARY KEY);');
    old.close();
    const db = openDatabase(path);
    const columns = (table: string) =>
      db
        .prepare(`PRAGMA table_info(${table})`)
        .all()
        .map((c) => c['name']);
    expect(columns('cards')).toContain('pull_request_url');
    expect(columns('tasks')).toContain('resumed');
  });

  it('gives projects from an earlier version an issue sync that is on, with the build template', () => {
    const path = join(mkdtempSync(join(tmpdir(), 'board-')), 'board.db');
    const old = new DatabaseSync(path);
    old.exec(
      `CREATE TABLE projects (id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT NOT NULL, folder TEXT NOT NULL,
        archived INTEGER NOT NULL DEFAULT 0, created_seq INTEGER NOT NULL);
       INSERT INTO projects VALUES ('p1', 'shop', '', '/code/shop', 0, 0);`,
    );
    old.close();
    const row = openDatabase(path).prepare('SELECT issues_on, issues_chain, tool_servers, color FROM projects').get();
    expect(row).toEqual({ issues_on: 1, issues_chain: 'build', tool_servers: '[]', color: null });
  });

  it('turns "Run one card at a time" from an earlier version into a working cards limit of 1, once', () => {
    const path = join(mkdtempSync(join(tmpdir(), 'board-')), 'board.db');
    const old = new DatabaseSync(path);
    old.exec(
      `CREATE TABLE projects (id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT NOT NULL, folder TEXT NOT NULL,
        archived INTEGER NOT NULL DEFAULT 0, created_seq INTEGER NOT NULL,
        one_at_a_time INTEGER NOT NULL DEFAULT 0, card_limit INTEGER);
       INSERT INTO projects (id, name, description, folder, created_seq, one_at_a_time, card_limit) VALUES
         ('solo', 'solo', '', '/a', 0, 1, NULL), ('free', 'free', '', '/b', 1, 0, NULL), ('kept', 'kept', '', '/c', 2, 1, 3);`,
    );
    old.close();
    const db = openDatabase(path);
    const limits = () => db.prepare('SELECT id, card_limit FROM projects ORDER BY created_seq').all();
    expect(limits()).toEqual([
      { id: 'solo', card_limit: 1 },
      { id: 'free', card_limit: null },
      { id: 'kept', card_limit: 3 },
    ]);
    const columns = db
      .prepare('PRAGMA table_info(projects)')
      .all()
      .map((c) => c['name']);
    expect(columns).not.toContain('one_at_a_time');
    const events = db.prepare('SELECT type, card_id, body FROM domain_events').all();
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ type: 'project.limit_set', card_id: 'solo' });
    expect(JSON.parse(String(events[0]?.['body']))).toMatchObject({ actor: { kind: 'server' }, limit: 1 });
    db.prepare("UPDATE projects SET card_limit = NULL WHERE id = 'solo'").run();
    db.close();
    expect(openDatabase(path).prepare("SELECT card_limit FROM projects WHERE id = 'solo'").get()).toEqual({
      card_limit: null,
    });
  });

  it('gives tasks from an earlier version no record of their tool servers', () => {
    const path = join(mkdtempSync(join(tmpdir(), 'board-')), 'board.db');
    const old = new DatabaseSync(path);
    old.exec(
      `CREATE TABLE tasks (id TEXT PRIMARY KEY, card_id TEXT NOT NULL, position INTEGER NOT NULL, agent TEXT NOT NULL,
        title TEXT NOT NULL, status TEXT NOT NULL);
       INSERT INTO tasks VALUES ('t1', 'c1', 0, 'builder', 'Build', 'done');`,
    );
    old.close();
    expect(openDatabase(path).prepare('SELECT tool_servers FROM tasks').get()).toEqual({ tool_servers: null });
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
