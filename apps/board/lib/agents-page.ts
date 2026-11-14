import type { AgentRecordView, AgentView, LessonStatus, LessonView, TaskStatus } from '@agent-board/events';
import { money, type Tone } from './board';
import { isOpen, lineDiff, waitsForUser, type DiffLine } from './lessons';

/** A role.md diff line, or a run of unchanged lines folded into one. */
export type Hunk = DiffLine | { kind: 'gap'; count: number };

/** The diff with only the changed lines and `context` unchanged lines around each; the rest folds into gaps. */
export function focusedDiff(before: string, after: string, context = 2): Hunk[] {
  const diff = lineDiff(before, after);
  const changed = diff.flatMap((line, i) => (line.kind === 'same' ? [] : [i]));
  const near = (i: number) => changed.some((c) => Math.abs(c - i) <= context);
  return diff.reduce<Hunk[]>((hunks, line, i) => {
    const last = hunks.at(-1);
    if (near(i)) return [...hunks, line];
    if (last?.kind === 'gap') return [...hunks.slice(0, -1), { kind: 'gap', count: last.count + 1 }];
    return [...hunks, { kind: 'gap', count: 1 }];
  }, []);
}

/** How many lines a diff adds and removes. */
export function diffCounts(lines: readonly Hunk[]): { added: number; removed: number } {
  return {
    added: lines.filter((l) => l.kind === 'added').length,
    removed: lines.filter((l) => l.kind === 'removed').length,
  };
}

/** The lessons the Lessons pane shows: those waiting for the user, then those still being drafted. */
export function inboxLessons(lessons: readonly LessonView[]): LessonView[] {
  return [...lessons.filter(waitsForUser), ...lessons.filter((l) => l.status === 'drafting')];
}

/** How many of one agent's lessons wait for the user. */
export function waitingCount(lessons: readonly LessonView[], agent: string): number {
  return lessons.filter((l) => l.agent === agent && waitsForUser(l)).length;
}

/** One agent's lessons: open ones first, then those decided, newest first. */
export function agentLessons(lessons: readonly LessonView[], agent: string): LessonView[] {
  const own = lessons.filter((l) => l.agent === agent);
  return [...own.filter(isOpen), ...own.filter((l) => !isOpen(l)).reverse()];
}

/** How each lesson state reads on its chip. */
export const LESSON_STATE: Record<LessonStatus, { label: string; tone: Tone }> = {
  proposed: { label: 'Change proposed', tone: 'plan' },
  no_change: { label: 'No change suggested', tone: 'quiet' },
  draft_failed: { label: 'Draft failed', tone: 'bad' },
  drafting: { label: 'Drafting…', tone: 'info' },
  accepted: { label: 'Accepted', tone: 'ok' },
  discarded: { label: 'Discarded', tone: 'quiet' },
};

/** What the rail selects: the Lessons inbox, or an agent by name. */
export const LESSONS = 'lessons';

/** The page opens on the lessons when any wait for the user, else on the first agent. */
export function initialPane(agents: readonly AgentView[], lessons: readonly LessonView[]): string {
  if (lessons.some(waitsForUser)) return LESSONS;
  return agents[0]?.name ?? LESSONS;
}

export type AgentTab = 'lessons' | 'role' | 'runs' | 'settings';

export const AGENT_TABS: readonly { key: AgentTab; label: string }[] = [
  { key: 'lessons', label: 'Lessons' },
  { key: 'role', label: 'Role' },
  { key: 'runs', label: 'Runs' },
  { key: 'settings', label: 'Settings' },
];

/** An agent opens on its lessons when one waits for the user, else on its runs. */
export function initialTab(lessons: readonly LessonView[], agent: string): AgentTab {
  return waitingCount(lessons, agent) > 0 ? 'lessons' : 'runs';
}

/** An agent's record in one line: "22 tasks · 77% done · 3 failed · 5 sent back · $14.08". */
export function recordLine(record: AgentRecordView): string {
  if (record.tasks === 0) return 'No tasks yet';
  return [
    `${String(record.tasks)} ${record.tasks === 1 ? 'task' : 'tasks'}`,
    `${String(Math.round((record.done / record.tasks) * 100))}% done`,
    record.failed > 0 ? `${String(record.failed)} failed` : undefined,
    record.sentBack > 0 ? `${String(record.sentBack)} sent back` : undefined,
    record.costUsd > 0 ? money(record.costUsd) : undefined,
  ]
    .filter((part) => part !== undefined)
    .join(' · ');
}

/** The widths of the record bar's parts, in percent of the agent's tasks: done, failed, and the rest still open. */
export function recordShares(record: AgentRecordView): { done: number; failed: number; open: number } {
  if (record.tasks === 0) return { done: 0, failed: 0, open: 0 };
  const share = (n: number) => (n / record.tasks) * 100;
  return {
    done: share(record.done),
    failed: share(record.failed),
    open: share(record.tasks - record.done - record.failed),
  };
}

/** A run's status in words. A pending task has run before and waits to run again. */
export function runStatus(status: TaskStatus): string {
  return status === 'pending' ? 'waiting to rerun' : status;
}
