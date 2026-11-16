import type { CardDetailView, SessionLineView, TaskView, TraceEntryView } from '@agent-board/events';
import { money } from './board';
import { duration } from './fleet';
import { preventionOrigin } from './prevention';

/** The session filters on a task's Session tab, in the order the chips show them. */
export const SESSION_FILTERS = [
  { key: 'messages', label: 'Messages' },
  { key: 'tools', label: 'Tools' },
  { key: 'errors', label: 'Errors' },
  { key: 'all', label: 'All' },
] as const;

export type SessionFilter = (typeof SESSION_FILTERS)[number]['key'];

/** Whether a session line belongs under a filter: what the agent said, the tools it used, what went wrong, or all. */
function belongs(line: SessionLineView, filter: SessionFilter): boolean {
  switch (filter) {
    case 'messages':
      return line.kind === 'assistant_text' || line.kind === 'result';
    case 'tools':
      return line.kind === 'tool_call' || line.kind === 'tool_result' || line.kind === 'permission_denied';
    case 'errors':
      return line.isError === true || line.kind === 'permission_denied';
    case 'all':
      return true;
  }
}

/** How many of the lines each filter shows, for the counts on the chips. */
export function sessionCounts(lines: readonly SessionLineView[]): Record<SessionFilter, number> {
  const count = (filter: SessionFilter) => lines.filter((line) => belongs(line, filter)).length;
  return { messages: count('messages'), tools: count('tools'), errors: count('errors'), all: lines.length };
}

/** The lines a filter shows, narrowed to those whose text contains the search, ignoring case. */
export function filterSession(
  lines: readonly SessionLineView[],
  filter: SessionFilter,
  search: string,
): SessionLineView[] {
  const wanted = search.trim().toLowerCase();
  return lines.filter((line) => belongs(line, filter) && line.text.toLowerCase().includes(wanted));
}

/** What a task's sessions reported, summed over its runs: a task sent back runs more than once. */
export interface TaskRun {
  readonly turns: number;
  readonly durationMs: number;
  readonly costUsd: number;
}

export function taskRun(trace: readonly TraceEntryView[], taskId: string): TaskRun {
  return trace
    .filter((entry) => entry.type === 'session.result' && entry.taskId === taskId)
    .reduce<TaskRun>(
      (run, entry) => ({
        turns: run.turns + (entry.turns ?? 0),
        durationMs: run.durationMs + (entry.durationMs ?? 0),
        costUsd: run.costUsd + (entry.costUsd ?? 0),
      }),
      { turns: 0, durationMs: 0, costUsd: 0 },
    );
}

/** The line under a task in the rail: its status, then how long it ran and what it cost, as far as its sessions said. */
export function railNote(task: Pick<TaskView, 'status'>, run: TaskRun): string {
  const status = task.status === 'pending' ? 'waiting' : task.status;
  const time = run.durationMs > 0 ? duration(run.durationMs) : undefined;
  const cost = run.costUsd > 0 ? money(run.costUsd) : undefined;
  return [status, time, cost].filter((part) => part !== undefined).join(' · ');
}

/** What the page shows beside the rail: the card's overview, or one of its tasks by id. */
export const OVERVIEW = 'overview';

/**
 * The pane a card opens on: the task that is running or paused, else the failed task it waits on, else the overview,
 * which also holds the questions an asking task waits on.
 */
export function initialPane(card: Pick<CardDetailView, 'column' | 'tasks'>): string {
  const live = card.tasks.find((t) => t.status === 'running' || t.status === 'paused');
  if (live) return live.id;
  if (card.tasks.some((t) => t.status === 'asking')) return OVERVIEW;
  const failed = card.column === 'needs_review' ? card.tasks.findLast((t) => t.status === 'failed') : undefined;
  return failed?.id ?? OVERVIEW;
}

export type TaskTab = 'handoff' | 'session' | 'replay' | 'details';

const TAB_LABELS: Record<TaskTab, string> = {
  handoff: 'Handoff',
  session: 'Session',
  replay: 'Replay',
  details: 'Details',
};

/** A task's tabs: Replay only once it has finished or failed and its session printed something. */
export function taskTabs(task: Pick<TaskView, 'status'>, lineCount: number): { key: TaskTab; label: string }[] {
  const ended = task.status === 'done' || task.status === 'failed';
  const keys: TaskTab[] =
    ended && lineCount > 0 ? ['handoff', 'session', 'replay', 'details'] : ['handoff', 'session', 'details'];
  return keys.map((key) => ({ key, label: TAB_LABELS[key] }));
}

/** The tab a task opens on: its live session while it runs, else its handoff note. */
export function initialTab(task: Pick<TaskView, 'status'>): TaskTab {
  return task.status === 'running' || task.status === 'paused' ? 'session' : 'handoff';
}

/**
 * Where the card came from, in words: "Issue #42", "Schedule nightly-deps", "Webhook build-failed", or
 * "Prevention for <failed card>".
 */
export function originText(
  card: Pick<CardDetailView, 'issue' | 'schedule' | 'webhook' | 'prevention'>,
): string | undefined {
  if (card.issue) return `Issue #${String(card.issue.number)}`;
  if (card.schedule !== undefined) return `Schedule ${card.schedule}`;
  if (card.webhook !== undefined) return `Webhook ${card.webhook}`;
  return preventionOrigin(card)?.text;
}

/** The session lines of one task. */
export function linesOf(card: Pick<CardDetailView, 'sessionLines'>, taskId: string): SessionLineView[] {
  return card.sessionLines.filter((line) => line.taskId === taskId);
}
