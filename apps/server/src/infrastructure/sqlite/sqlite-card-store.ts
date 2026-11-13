import type { DatabaseSync, SQLOutputValue } from 'node:sqlite';
import type { CardColumn, CardId, HandoffNote, TaskFailureReason, TaskStatus } from '@agent-board/events';
import { CardStore } from '../../application/ports.js';
import type { Card, Change, Task } from '../../domain/card.js';
import { inTransaction } from './database.js';

type Row = Record<string, SQLOutputValue>;

/** Cards and tasks as state tables, with every domain event appended in the same transaction (ADR 0001). */
export class SqliteCardStore extends CardStore {
  constructor(private readonly db: DatabaseSync) {
    super();
  }

  get(id: CardId): Card | undefined {
    const row = this.db.prepare('SELECT * FROM cards WHERE id = ?').get(id);
    return row ? this.toCard(row) : undefined;
  }

  list(): Card[] {
    return this.db
      .prepare('SELECT * FROM cards ORDER BY created_seq')
      .all()
      .map((row) => this.toCard(row));
  }

  save(change: Change): void {
    inTransaction(this.db, () => {
      this.writeCard(change.card);
      change.card.tasks.forEach((task, position) => {
        this.writeTask(change.card.id, task, position);
      });
      for (const event of change.events) {
        this.db
          .prepare('INSERT INTO domain_events (id, type, card_id, at, body) VALUES (?, ?, ?, ?, ?)')
          .run(event.id, event.type, event.cardId, event.at, JSON.stringify(event));
      }
    });
  }

  private writeCard(card: Card): void {
    this.db
      .prepare(
        `INSERT INTO cards (id, title, goal, repo_path, column_id, created_seq)
         VALUES (?, ?, ?, ?, ?, (SELECT COUNT(*) FROM cards))
         ON CONFLICT(id) DO UPDATE SET title = excluded.title, goal = excluded.goal, column_id = excluded.column_id`,
      )
      .run(card.id, card.title, card.goal, card.repoPath, card.column);
  }

  private writeTask(cardId: CardId, task: Task, position: number): void {
    this.db
      .prepare(
        `INSERT INTO tasks (id, card_id, position, agent, title, status, session_id, worktree_path, branch, handoff_note, failure)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET position = excluded.position, status = excluded.status,
           session_id = excluded.session_id, worktree_path = excluded.worktree_path, branch = excluded.branch,
           handoff_note = excluded.handoff_note, failure = excluded.failure`,
      )
      .run(
        task.id,
        cardId,
        position,
        task.agent,
        task.title,
        task.status,
        task.sessionId ?? null,
        task.worktreePath ?? null,
        task.branch ?? null,
        task.handoffNote ? JSON.stringify(task.handoffNote) : null,
        task.failure ? JSON.stringify(task.failure) : null,
      );
  }

  private toCard(row: Row): Card {
    const id = String(row['id']);
    const tasks = this.db.prepare('SELECT * FROM tasks WHERE card_id = ? ORDER BY position').all(id).map(toTask);
    return {
      id,
      title: String(row['title']),
      goal: String(row['goal']),
      repoPath: String(row['repo_path']),
      column: String(row['column_id']) as CardColumn,
      tasks,
    };
  }
}

function toTask(row: Row): Task {
  return {
    id: String(row['id']),
    agent: String(row['agent']),
    title: String(row['title']),
    status: String(row['status']) as TaskStatus,
    ...optional('sessionId', row['session_id']),
    ...optional('worktreePath', row['worktree_path']),
    ...optional('branch', row['branch']),
    ...optionalJson<HandoffNote>('handoffNote', row['handoff_note']),
    ...optionalJson<TaskFailureReason>('failure', row['failure']),
  };
}

function optional<K extends string>(key: K, value: SQLOutputValue | undefined): Partial<Record<K, string>> {
  return value === null || value === undefined ? {} : ({ [key]: String(value) } as Record<K, string>);
}

function optionalJson<T>(key: string, value: SQLOutputValue | undefined): Record<string, T> {
  return value === null || value === undefined ? {} : { [key]: JSON.parse(String(value)) as T };
}
