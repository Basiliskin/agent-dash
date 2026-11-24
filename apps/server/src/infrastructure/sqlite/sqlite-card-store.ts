import type { DatabaseSync, SQLOutputValue } from 'node:sqlite';
import type {
  BoardEvent,
  CardAttachment,
  CardColumn,
  FailureAnalysisResult,
  FailureAnalysisStatus,
  CardId,
  HandoffNote,
  LessonDraft,
  LessonStatus,
  Question,
  SendBackDraft,
  TaskFailureReason,
  TaskStatus,
} from '@agent-board/events';
import { CardStore } from '../../application/ports.js';
import type {
  Card,
  Change,
  CheckpointPassed,
  HeldStart,
  Lesson,
  Proposal,
  Task,
  CardIssue,
  CardSchedule,
  FailureAnalysis,
  TaskToolServers,
} from '../../domain/card.js';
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
    this.saveAll([change]);
  }

  saveAll(changes: readonly Change[]): void {
    inTransaction(this.db, () => {
      for (const change of changes) this.write(change);
    });
  }

  private write(change: Change): void {
    this.writeCard(change.card);
    this.deleteDroppedTasks(change.card);
    change.card.tasks.forEach((task, position) => {
      this.writeTask(change.card.id, task, position);
    });
    for (const event of change.events) {
      this.db
        .prepare('INSERT INTO domain_events (id, type, card_id, at, body) VALUES (?, ?, ?, ?, ?)')
        .run(event.id, event.type, event.cardId, event.at, JSON.stringify(event));
    }
    for (const lesson of change.lessons ?? []) this.writeLesson(lesson);
    for (const analysis of change.analyses ?? []) this.writeAnalysis(analysis);
  }

  analyses(): FailureAnalysis[] {
    return this.db.prepare('SELECT * FROM failure_analyses ORDER BY requested_seq').all().map(toAnalysis);
  }

  private writeAnalysis(analysis: FailureAnalysis): void {
    this.db
      .prepare(
        `INSERT INTO failure_analyses (id, card_id, task_id, agent, failure, status, requested_at, result, requested_seq)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, (SELECT COUNT(*) FROM failure_analyses))
         ON CONFLICT(id) DO UPDATE SET status = excluded.status, result = excluded.result`,
      )
      .run(
        analysis.id,
        analysis.cardId,
        analysis.taskId,
        analysis.agent,
        JSON.stringify(analysis.failure),
        analysis.status,
        analysis.requestedAt,
        jsonOrNull(analysis.result),
      );
  }

  lessons(): Lesson[] {
    return this.db.prepare('SELECT * FROM lessons ORDER BY requested_seq').all().map(toLesson);
  }

  private writeLesson(lesson: Lesson): void {
    this.db
      .prepare(
        `INSERT INTO lessons (id, card_id, task_id, agent, comment, status, requested_at, handoff_note, draft, requested_seq)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, (SELECT COUNT(*) FROM lessons))
         ON CONFLICT(id) DO UPDATE SET status = excluded.status, draft = excluded.draft`,
      )
      .run(
        lesson.id,
        lesson.cardId,
        lesson.taskId,
        lesson.agent,
        lesson.comment,
        lesson.status,
        lesson.requestedAt,
        lesson.handoffNote ? JSON.stringify(lesson.handoffNote) : null,
        lesson.draft ? JSON.stringify(lesson.draft) : null,
      );
  }

  history(id: CardId): BoardEvent[] {
    return this.db
      .prepare('SELECT body FROM domain_events WHERE card_id = ? ORDER BY seq')
      .all(id)
      .map((row) => JSON.parse(String(row['body'])) as BoardEvent);
  }

  private writeCard(card: Card): void {
    this.db
      .prepare(
        `INSERT INTO cards (id, title, goal, work, repo_path, column_id, pull_request_url, ready_at, proposal, schedule,
           issue, webhook, project_id, cost_limit_usd, pull_request_merged_at, attachments, away, prevention, rules_check,
           auto, cards_proposal, ticket, blocked_by, auto_merge, created_seq)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, (SELECT COUNT(*) FROM cards))
         ON CONFLICT(id) DO UPDATE SET title = excluded.title, goal = excluded.goal, column_id = excluded.column_id,
           pull_request_url = excluded.pull_request_url, ready_at = excluded.ready_at, proposal = excluded.proposal,
           schedule = excluded.schedule, issue = excluded.issue, project_id = excluded.project_id,
           cost_limit_usd = excluded.cost_limit_usd, pull_request_merged_at = excluded.pull_request_merged_at,
           attachments = excluded.attachments, away = excluded.away, rules_check = excluded.rules_check,
           auto = excluded.auto, cards_proposal = excluded.cards_proposal, auto_merge = excluded.auto_merge`,
      )
      .run(
        card.id,
        card.title,
        card.goal,
        card.work.kind,
        card.work.kind === 'repo' ? card.work.repoPath : '',
        card.column,
        card.pullRequestUrl ?? null,
        card.readyAt ?? null,
        jsonOrNull(card.proposal),
        jsonOrNull(card.schedule),
        jsonOrNull(card.issue),
        jsonOrNull(card.webhook),
        card.projectId ?? null,
        card.costLimitUsd ?? null,
        card.pullRequestMergedAt ?? null,
        jsonOrNull(card.attachments),
        jsonOrNull(card.away),
        jsonOrNull(card.prevention),
        jsonOrNull(card.rulesCheck),
        card.auto === undefined ? null : Number(card.auto),
        jsonOrNull(card.cardsProposal),
        jsonOrNull(card.ticket),
        jsonOrNull(card.blockedBy),
        card.autoMerge === true ? 1 : 0,
      );
  }

  /** Every change carries the whole card, so a task row it no longer lists left the chain (a chain edit removed it). */
  private deleteDroppedTasks(card: Card): void {
    const ids = card.tasks.map((t) => t.id);
    this.db
      .prepare(`DELETE FROM tasks WHERE card_id = ? AND id NOT IN (${ids.map(() => '?').join(', ')})`)
      .run(card.id, ...ids);
  }

  private writeTask(cardId: CardId, task: Task, position: number): void {
    this.db
      .prepare(
        `INSERT INTO tasks (id, card_id, position, agent, title, status, session_id, worktree_path, branch, handoff_note,
           failure, resumed, ran_ms, resume_requested_at, checkpoint, checkpoint_passed, fix_asked, updates_from,
           questions, send_back_draft, tool_servers, held_start, bumped)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET position = excluded.position, title = excluded.title, status = excluded.status,
           session_id = excluded.session_id, worktree_path = excluded.worktree_path, branch = excluded.branch,
           handoff_note = excluded.handoff_note, failure = excluded.failure, resumed = excluded.resumed,
           ran_ms = excluded.ran_ms, resume_requested_at = excluded.resume_requested_at,
           checkpoint = excluded.checkpoint, checkpoint_passed = excluded.checkpoint_passed,
           fix_asked = excluded.fix_asked, updates_from = excluded.updates_from, questions = excluded.questions,
           send_back_draft = excluded.send_back_draft, tool_servers = excluded.tool_servers,
           held_start = excluded.held_start, bumped = excluded.bumped`,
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
        jsonOrNull(task.handoffNote),
        jsonOrNull(task.failure),
        task.resumed ? 1 : 0,
        task.ranMs ?? null,
        task.resumeRequestedAt ?? null,
        task.checkpoint ?? null,
        jsonOrNull(task.checkpointPassed),
        task.fixAsked ? 1 : 0,
        task.updatesFrom ?? null,
        jsonOrNull(task.questions),
        jsonOrNull(task.sendBackDraft),
        jsonOrNull(task.toolServers),
        jsonOrNull(task.heldStart),
        Number(task.bumped === true),
      );
  }

  private toCard(row: Row): Card {
    const id = String(row['id']);
    const tasks = this.db.prepare('SELECT * FROM tasks WHERE card_id = ? ORDER BY position').all(id).map(toTask);
    return {
      id,
      title: String(row['title']),
      goal: String(row['goal']),
      work: row['work'] === 'general' ? { kind: 'general' } : { kind: 'repo', repoPath: String(row['repo_path']) },
      ...optional('projectId', row['project_id']),
      column: String(row['column_id']) as CardColumn,
      ...optional('pullRequestUrl', row['pull_request_url']),
      ...optional('pullRequestMergedAt', row['pull_request_merged_at']),
      ...optional('readyAt', row['ready_at']),
      ...optionalJson<Proposal>('proposal', row['proposal']),
      ...optionalJson<CardSchedule>('schedule', row['schedule']),
      ...optionalJson<CardIssue>('issue', row['issue']),
      ...optionalJson<NonNullable<Card['webhook']>>('webhook', row['webhook']),
      ...(typeof row['cost_limit_usd'] === 'number' ? { costLimitUsd: row['cost_limit_usd'] } : {}),
      ...optionalJson<readonly CardAttachment[]>('attachments', row['attachments']),
      ...optionalJson<NonNullable<Card['away']>>('away', row['away']),
      ...optionalJson<NonNullable<Card['prevention']>>('prevention', row['prevention']),
      ...optionalJson<NonNullable<Card['rulesCheck']>>('rulesCheck', row['rules_check']),
      ...(row['auto'] === null || row['auto'] === undefined ? {} : { auto: row['auto'] === 1 }),
      ...(row['auto_merge'] === 1 ? { autoMerge: true as const } : {}),
      ...optionalJson<NonNullable<Card['cardsProposal']>>('cardsProposal', row['cards_proposal']),
      ...optionalJson<NonNullable<Card['ticket']>>('ticket', row['ticket']),
      ...optionalJson<NonNullable<Card['blockedBy']>>('blockedBy', row['blocked_by']),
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
    ...(row['resumed'] === 1 ? { resumed: true } : {}),
    ...(row['ran_ms'] === null || row['ran_ms'] === undefined ? {} : { ranMs: Number(row['ran_ms']) }),
    ...optional('resumeRequestedAt', row['resume_requested_at']),
    ...(row['checkpoint'] === 'fresh' || row['checkpoint'] === 'continue' ? { checkpoint: row['checkpoint'] } : {}),
    ...optionalJson<CheckpointPassed>('checkpointPassed', row['checkpoint_passed']),
    ...(row['fix_asked'] === 1 ? { fixAsked: true } : {}),
    ...optional('updatesFrom', row['updates_from']),
    ...optionalJson<readonly Question[]>('questions', row['questions']),
    ...optionalJson<SendBackDraft>('sendBackDraft', row['send_back_draft']),
    ...optionalJson<TaskToolServers>('toolServers', row['tool_servers']),
    ...optionalJson<HeldStart>('heldStart', row['held_start']),
    ...(row['bumped'] === 1 ? { bumped: true } : {}),
  };
}

function toLesson(row: Row): Lesson {
  return {
    id: String(row['id']),
    cardId: String(row['card_id']),
    taskId: String(row['task_id']),
    agent: String(row['agent']),
    comment: String(row['comment']),
    status: String(row['status']) as LessonStatus,
    requestedAt: String(row['requested_at']),
    ...optionalJson<HandoffNote>('handoffNote', row['handoff_note']),
    ...optionalJson<LessonDraft>('draft', row['draft']),
  };
}

function toAnalysis(row: Row): FailureAnalysis {
  return {
    id: String(row['id']),
    cardId: String(row['card_id']),
    taskId: String(row['task_id']),
    agent: String(row['agent']),
    failure: JSON.parse(String(row['failure'])) as TaskFailureReason,
    status: String(row['status']) as FailureAnalysisStatus,
    requestedAt: String(row['requested_at']),
    ...optionalJson<FailureAnalysisResult>('result', row['result']),
  };
}

function optional<K extends string>(key: K, value: SQLOutputValue | undefined): Partial<Record<K, string>> {
  return value === null || value === undefined ? {} : ({ [key]: String(value) } as Record<K, string>);
}

function jsonOrNull(value: object | undefined): string | null {
  return value === undefined ? null : JSON.stringify(value);
}

function optionalJson<T>(key: string, value: SQLOutputValue | undefined): Record<string, T> {
  return value === null || value === undefined ? {} : { [key]: JSON.parse(String(value)) as T };
}
