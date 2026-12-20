import type { DatabaseSync, SQLOutputValue } from 'node:sqlite';
import type { CardId, SessionLineSummary, SessionLineView, TaskId } from '@agent-board/events';
import { SessionLog, type SessionLineInput } from '../../application/ports.js';
import type { PlanUsage } from '../../domain/scheduling.js';
import { summarizeSessionLine } from '../../domain/session-line.js';

type Row = Record<string, SQLOutputValue>;

/** Every raw line a session printed, kept verbatim, with the readable entries extracted from it. */
export class SqliteSessionLog extends SessionLog {
  constructor(private readonly db: DatabaseSync) {
    super();
  }

  append(input: SessionLineInput): SessionLineView[] {
    const { lastInsertRowid } = this.db
      .prepare('INSERT INTO session_lines (card_id, task_id, at, raw, summaries) VALUES (?, ?, ?, ?, ?)')
      .run(input.cardId, input.taskId, input.at, input.raw, JSON.stringify(input.summaries));
    return toViews({ seq: lastInsertRowid, task_id: input.taskId, at: input.at }, input.summaries);
  }

  listForCard(cardId: CardId): SessionLineView[] {
    return this.db
      .prepare('SELECT seq, task_id, at, summaries FROM session_lines WHERE card_id = ? ORDER BY seq')
      .all(cardId)
      .flatMap((row) => toViews(row, parseSummaries(row)));
  }

  lastResult(taskId: TaskId): SessionLineSummary | undefined {
    const rows = this.db
      .prepare(
        `SELECT summaries FROM session_lines WHERE task_id = ? AND summaries LIKE '%"kind":"result"%' ORDER BY seq DESC LIMIT 1`,
      )
      .all(taskId);
    return rows.flatMap(parseSummaries).find((summary) => summary.kind === 'result');
  }

  resultsForCard(cardId: CardId): SessionLineView[] {
    return this.db
      .prepare(
        `SELECT seq, task_id, at, summaries FROM session_lines WHERE card_id = ? AND summaries LIKE '%"kind":"result"%' ORDER BY seq`,
      )
      .all(cardId)
      .flatMap((row) => toViews(row, parseSummaries(row)))
      .filter((line) => line.kind === 'result');
  }

  /**
   * The plan usage in the latest line that reported it. The raw line is read again, so a figure the board learned to
   * read after the line was stored (such as the weekly window) shows without waiting for a new session.
   */
  latestUsage(): PlanUsage | undefined {
    const rows = this.db
      .prepare(
        `SELECT raw, summaries FROM session_lines WHERE summaries LIKE '%"fiveHourUtilization"%' ORDER BY seq DESC LIMIT 1`,
      )
      .all();
    const summary = rows
      .flatMap((row) => [...summarizeSessionLine(String(row['raw'])), ...parseSummaries(row)])
      .find((s) => s.fiveHourUtilization !== undefined);
    if (summary?.fiveHourUtilization === undefined) return undefined;
    const { fiveHourUtilization, fiveHourResetsAt, sevenDayUtilization, sevenDayResetsAt } = summary;
    return {
      fiveHourUtilization,
      ...(fiveHourResetsAt === undefined ? {} : { fiveHourResetsAt }),
      ...(sevenDayUtilization === undefined ? {} : { sevenDayUtilization }),
      ...(sevenDayResetsAt === undefined ? {} : { sevenDayResetsAt }),
    };
  }
}

function parseSummaries(row: Row): SessionLineSummary[] {
  return JSON.parse(String(row['summaries'])) as SessionLineSummary[];
}

function toViews(row: Row, summaries: readonly SessionLineSummary[]): SessionLineView[] {
  const seq = String(row['seq']);
  return summaries.map((summary, index) => ({
    ...summary,
    id: `${seq}.${String(index)}`,
    taskId: String(row['task_id']),
    at: String(row['at']),
  }));
}
