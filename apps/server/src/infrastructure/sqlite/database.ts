import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS cards (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  goal TEXT NOT NULL,
  repo_path TEXT NOT NULL,
  column_id TEXT NOT NULL,
  created_seq INTEGER NOT NULL,
  pull_request_url TEXT
);
CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY,
  card_id TEXT NOT NULL REFERENCES cards(id),
  position INTEGER NOT NULL,
  agent TEXT NOT NULL,
  title TEXT NOT NULL,
  status TEXT NOT NULL,
  session_id TEXT,
  worktree_path TEXT,
  branch TEXT,
  handoff_note TEXT,
  failure TEXT,
  resumed INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  folder TEXT NOT NULL,
  archived INTEGER NOT NULL DEFAULT 0,
  created_seq INTEGER NOT NULL
);
-- card_id is the event's stream: its card's id, for project.* events the project's id, for limits.saved events
-- 'limits' or 'limits:<agent>', for settings.* events 'settings', for routine.* and
-- briefing.* events 'routine:<name>'.
CREATE TABLE IF NOT EXISTS domain_events (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  type TEXT NOT NULL,
  card_id TEXT NOT NULL,
  at TEXT NOT NULL,
  body TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS session_lines (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  card_id TEXT NOT NULL,
  task_id TEXT NOT NULL,
  at TEXT NOT NULL,
  raw TEXT NOT NULL,
  summaries TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS lessons (
  id TEXT PRIMARY KEY,
  card_id TEXT NOT NULL REFERENCES cards(id),
  task_id TEXT NOT NULL,
  agent TEXT NOT NULL,
  comment TEXT NOT NULL,
  status TEXT NOT NULL,
  requested_at TEXT NOT NULL,
  requested_seq INTEGER NOT NULL
);
-- One failure analysis per failed task: its request, status and result, as JSON.
CREATE TABLE IF NOT EXISTS failure_analyses (
  id TEXT PRIMARY KEY,
  card_id TEXT NOT NULL REFERENCES cards(id),
  task_id TEXT NOT NULL UNIQUE,
  agent TEXT NOT NULL,
  failure TEXT NOT NULL,
  status TEXT NOT NULL,
  requested_at TEXT NOT NULL,
  result TEXT,
  requested_seq INTEGER NOT NULL
);
-- The limits the user set on the Settings page: scope 'default', or 'agent:<name>' for one agent's own.
CREATE TABLE IF NOT EXISTS limit_settings (
  scope TEXT PRIMARY KEY,
  body TEXT NOT NULL
);
-- Board-wide settings the user set on the Settings page, by key, such as 'auto'.
CREATE TABLE IF NOT EXISTS board_settings (
  key TEXT PRIMARY KEY,
  body TEXT NOT NULL
);
-- Where each routine stands: the last time dealt with, and the briefing being made now, as JSON.
CREATE TABLE IF NOT EXISTS routine_runs (
  routine TEXT PRIMARY KEY,
  handled_at TEXT NOT NULL,
  making TEXT
);
-- Every briefing, whole, as JSON; read_at is empty while it is Unread.
CREATE TABLE IF NOT EXISTS briefings (
  made_seq INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  routine TEXT NOT NULL,
  body TEXT NOT NULL,
  read_at TEXT
);
CREATE INDEX IF NOT EXISTS domain_events_by_card ON domain_events(card_id, seq);
CREATE INDEX IF NOT EXISTS session_lines_by_card ON session_lines(card_id, seq);
CREATE INDEX IF NOT EXISTS session_lines_by_task ON session_lines(task_id, seq);
`;

/** Columns added after a table was first created, so databases from earlier versions gain them on open. */
const ADDED_COLUMNS: readonly { table: string; column: string; definition: string }[] = [
  { table: 'cards', column: 'pull_request_url', definition: 'TEXT' },
  { table: 'tasks', column: 'resumed', definition: 'INTEGER NOT NULL DEFAULT 0' },
  { table: 'cards', column: 'ready_at', definition: 'TEXT' },
  { table: 'cards', column: 'proposal', definition: 'TEXT' },
  { table: 'tasks', column: 'ran_ms', definition: 'INTEGER' },
  { table: 'tasks', column: 'resume_requested_at', definition: 'TEXT' },
  { table: 'lessons', column: 'handoff_note', definition: 'TEXT' },
  { table: 'lessons', column: 'draft', definition: 'TEXT' },
  { table: 'cards', column: 'work', definition: "TEXT NOT NULL DEFAULT 'repo'" },
  { table: 'cards', column: 'schedule', definition: 'TEXT' },
  { table: 'cards', column: 'issue', definition: 'TEXT' },
  { table: 'cards', column: 'webhook', definition: 'TEXT' },
  { table: 'cards', column: 'project_id', definition: 'TEXT' },
  { table: 'tasks', column: 'checkpoint', definition: 'TEXT' },
  { table: 'tasks', column: 'checkpoint_passed', definition: 'TEXT' },
  { table: 'tasks', column: 'fix_asked', definition: 'INTEGER NOT NULL DEFAULT 0' },
  { table: 'cards', column: 'cost_limit_usd', definition: 'REAL' },
  { table: 'cards', column: 'pull_request_merged_at', definition: 'TEXT' },
  { table: 'tasks', column: 'updates_from', definition: 'TEXT' },
  { table: 'tasks', column: 'questions', definition: 'TEXT' },
  { table: 'projects', column: 'issues_on', definition: 'INTEGER NOT NULL DEFAULT 1' },
  { table: 'projects', column: 'issues_chain', definition: "TEXT NOT NULL DEFAULT 'build'" },
  { table: 'cards', column: 'attachments', definition: 'TEXT' },
  { table: 'cards', column: 'away', definition: 'TEXT' },
  { table: 'cards', column: 'prevention', definition: 'TEXT' },
  { table: 'cards', column: 'rules_check', definition: 'TEXT' },
  { table: 'tasks', column: 'send_back_draft', definition: 'TEXT' },
  { table: 'cards', column: 'auto', definition: 'INTEGER' },
  { table: 'projects', column: 'tool_servers', definition: "TEXT NOT NULL DEFAULT '[]'" },
  { table: 'tasks', column: 'tool_servers', definition: 'TEXT' },
  { table: 'cards', column: 'cards_proposal', definition: 'TEXT' },
  { table: 'cards', column: 'ticket', definition: 'TEXT' },
  { table: 'cards', column: 'blocked_by', definition: 'TEXT' },
  { table: 'cards', column: 'auto_merge', definition: 'INTEGER NOT NULL DEFAULT 0' },
  { table: 'tasks', column: 'held_start', definition: 'TEXT' },
  { table: 'projects', column: 'color', definition: 'TEXT' },
  { table: 'tasks', column: 'bumped', definition: 'INTEGER NOT NULL DEFAULT 0' },
  { table: 'projects', column: 'issues_jira', definition: 'TEXT' },
  { table: 'projects', column: 'toolchains', definition: "TEXT NOT NULL DEFAULT '[]'" },
  { table: 'projects', column: 'services', definition: "TEXT NOT NULL DEFAULT '[]'" },
  { table: 'projects', column: 'build_per_task', definition: 'INTEGER NOT NULL DEFAULT 0' },
  {
    table: 'projects',
    column: 'review',
    definition: `TEXT NOT NULL DEFAULT '{"steps":[],"strictness":"normal"}'`,
  },
  { table: 'cards', column: 'strictness', definition: 'TEXT' },
  { table: 'tasks', column: 'review', definition: 'TEXT' },
  { table: 'cards', column: 'sets_up_project', definition: 'INTEGER NOT NULL DEFAULT 0' },
  { table: 'projects', column: 'ready_at_once', definition: "TEXT NOT NULL DEFAULT '[]'" },
  { table: 'projects', column: 'card_limit', definition: 'INTEGER' },
  { table: 'projects', column: 'project_check', definition: 'TEXT' },
];

function addMissingColumns(db: DatabaseSync): void {
  for (const { table, column, definition } of ADDED_COLUMNS) {
    const columns = db
      .prepare(`PRAGMA table_info(${table})`)
      .all()
      .map((row) => row['name']);
    if (!columns.includes(column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

/**
 * A database from a version that had "Run one card at a time" (the `one_at_a_time` column) gives each project that had
 * it on, and no limit yet, a working cards limit of 1, recorded as `project.limit_set` by the server, then drops the
 * column so a limit the user clears later stays cleared.
 */
function limitOneAtATimeProjects(db: DatabaseSync): void {
  const columns = db
    .prepare('PRAGMA table_info(projects)')
    .all()
    .map((row) => row['name']);
  if (!columns.includes('one_at_a_time')) return;
  inTransaction(db, () => {
    const ids = db
      .prepare('SELECT id FROM projects WHERE one_at_a_time = 1 AND card_limit IS NULL')
      .all()
      .map((row) => String(row['id']));
    const at = new Date().toISOString();
    for (const projectId of ids) {
      db.prepare('UPDATE projects SET card_limit = 1 WHERE id = ?').run(projectId);
      const event = { id: randomUUID(), type: 'project.limit_set', at, projectId, actor: { kind: 'server' }, limit: 1 };
      db.prepare('INSERT INTO domain_events (id, type, card_id, at, body) VALUES (?, ?, ?, ?, ?)').run(
        event.id,
        event.type,
        projectId,
        at,
        JSON.stringify(event),
      );
    }
    db.exec('ALTER TABLE projects DROP COLUMN one_at_a_time');
  });
}

/** Opens (and creates, if needed) the board's SQLite file. Pass ":memory:" for a throwaway database. */
export function openDatabase(path: string): DatabaseSync {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  db.exec(SCHEMA);
  addMissingColumns(db);
  limitOneAtATimeProjects(db);
  return db;
}

/** Runs `work` in one transaction: all of it is written, or none of it. */
export function inTransaction<T>(db: DatabaseSync, work: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
