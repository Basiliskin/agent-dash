import type { SessionLineView, TraceEntryView } from '@agent-board/events';
import { money } from './board';

/** One Claude Code session of a task: its first start, a fresh send-back, or a rerun, and every resume of it. */
export interface TaskSession {
  readonly sessionId: string;
  /** When the trace first named it; empty when the trace names none yet. */
  readonly at: string;
  /** 1 for the task's first session. */
  readonly number: number;
  /** A send-back started it, rather than the task's own start or rerun. */
  readonly fromSendBack: boolean;
  /** How many send-backs resumed it. */
  readonly sendBacks: number;
  readonly lines: SessionLineView[];
  /** Summed over the session's runs, as each run's result said. */
  readonly turns: number;
  readonly costUsd: number;
}

interface SessionStart {
  readonly sessionId: string;
  readonly at: string;
  readonly fromSendBack: boolean;
}

/** Every line of a task whose sessions the trace does not name (yet). */
const WHOLE: SessionStart = { sessionId: 'all', at: '', fromSendBack: false };

/**
 * The task's sessions in the order they began, each with the lines that arrived while it was the task's session:
 * from the first trace entry naming it to the first naming the next. Lines before any session began go to the first.
 * Until the trace has loaded, or when it could not be read, every line is one session, so the lines still show.
 */
export function taskSessions(
  trace: readonly TraceEntryView[],
  lines: readonly SessionLineView[],
  taskId: string,
): TaskSession[] {
  const entries = trace.filter((e) => e.taskId === taskId && e.sessionId !== undefined);
  const named = entries.reduce<SessionStart[]>((found, e) => {
    if (e.sessionId === undefined || found.some((s) => s.sessionId === e.sessionId)) return found;
    return [...found, { sessionId: e.sessionId, at: e.at, fromSendBack: e.type === 'task.reopened' }];
  }, []);
  const starts = named.length === 0 && lines.length > 0 ? [WHOLE] : named;
  return starts.map((start, i) => {
    const end = starts[i + 1]?.at;
    const own = lines.filter((l) => (i === 0 || l.at >= start.at) && (end === undefined || l.at < end));
    const results = own.filter((l) => l.kind === 'result');
    return {
      ...start,
      number: i + 1,
      sendBacks:
        entries.filter((e) => e.type === 'task.reopened' && e.sessionId === start.sessionId).length -
        (start.fromSendBack ? 1 : 0),
      lines: own,
      turns: results.reduce((sum, l) => sum + (l.turns ?? 0), 0),
      costUsd: results.reduce((sum, l) => sum + (l.costUsd ?? 0), 0),
    };
  });
}

/** A session in a few words for its picker: "Session 2 · fresh send-back · sent back 1× · 6 turns · $1.20". */
export function sessionLabel(session: TaskSession): string {
  const parts = [`Session ${String(session.number)}`];
  if (session.fromSendBack) parts.push('fresh send-back');
  if (session.sendBacks > 0) parts.push(`sent back ${String(session.sendBacks)}×`);
  if (session.turns > 0) parts.push(`${String(session.turns)} turns`);
  if (session.costUsd > 0) parts.push(money(session.costUsd));
  return parts.join(' · ');
}

/** The session a run happened in: the last one begun at or before the run's start. */
export function sessionAt(sessions: readonly TaskSession[], at: string): TaskSession | undefined {
  return sessions.findLast((s) => s.at <= at) ?? sessions[0];
}
