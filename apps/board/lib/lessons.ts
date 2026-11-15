import type { LessonView } from '@agent-board/events';

/** One line of a role.md diff: kept, added by the proposal, or removed by it. */
export interface DiffLine {
  kind: 'same' | 'added' | 'removed';
  text: string;
}

function linesOf(text: string): string[] {
  const lines = text.split('\n');
  return lines.at(-1) === '' ? lines.slice(0, -1) : lines;
}

/** The number of lines in a role.md, not counting the empty one after a final newline. */
export function lineCount(text: string): number {
  return linesOf(text).length;
}

/** The longest common run of lines between a[i..] and b[j..], for every i and j, in one flat table. */
function commonRuns(a: readonly string[], b: readonly string[]): (i: number, j: number) => number {
  const width = b.length + 1;
  const table = new Array<number>((a.length + 1) * width).fill(0);
  // Every read is inside the table, so Number() only narrows the type.
  const cell = (i: number, j: number) => Number(table[i * width + j]);
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      table[i * width + j] = a[i] === b[j] ? cell(i + 1, j + 1) + 1 : Math.max(cell(i + 1, j), cell(i, j + 1));
    }
  }
  return cell;
}

/** A line-by-line diff from `before` to `after`, through their longest common run of lines; removals before additions. */
export function lineDiff(before: string, after: string): DiffLine[] {
  const a = linesOf(before);
  const b = linesOf(after);
  const common = commonRuns(a, b);
  const diff: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    const kind = nextKind({ a, b, common }, i, j);
    diff.push({ kind, text: String(kind === 'added' ? b[j] : a[i]) });
    if (kind !== 'added') i += 1;
    if (kind !== 'removed') j += 1;
  }
  return diff;
}

interface DiffInput {
  a: readonly string[];
  b: readonly string[];
  common: (i: number, j: number) => number;
}

function nextKind({ a, b, common }: DiffInput, i: number, j: number): DiffLine['kind'] {
  if (i === a.length) return 'added';
  if (j === b.length) return 'removed';
  if (a[i] === b[j]) return 'same';
  // On a tie, removed lines come first, as in a usual diff.
  return common(i + 1, j) >= common(i, j + 1) ? 'removed' : 'added';
}

/** A lesson the user has yet to decide on, or one still being drafted. */
export function isOpen(lesson: LessonView): boolean {
  return lesson.status !== 'accepted' && lesson.status !== 'discarded';
}

/** A lesson waiting for the user: a proposal, "no change", or a failed draft. */
export function waitsForUser(lesson: LessonView): boolean {
  return isOpen(lesson) && lesson.status !== 'drafting';
}

/** The top bar's link to the Agents page, or nothing when no lesson waits. */
export function lessonsToReview(lessons: readonly LessonView[]): string | undefined {
  const count = lessons.filter(waitsForUser).length;
  if (count === 0) return undefined;
  return count === 1 ? '1 agent change to review' : `${String(count)} agent changes to review`;
}

export type LessonAction = 'accept' | 'discard' | 'dismiss' | 'redraft';

/**
 * What the user can do with a lesson. A proposal is accepted or discarded, and drafted again once accepting was
 * refused because role.md changed. "No change" is only dismissed; a failed draft is drafted again or dismissed.
 */
export function lessonActions(lesson: LessonView, acceptRefused: boolean): LessonAction[] {
  switch (lesson.status) {
    case 'proposed':
      return acceptRefused ? ['redraft', 'discard'] : ['accept', 'discard'];
    case 'no_change':
      return ['dismiss'];
    case 'draft_failed':
      return ['redraft', 'dismiss'];
    case 'drafting':
    case 'accepted':
    case 'discarded':
      return [];
  }
}

export const ACTION_LABELS: Record<LessonAction, string> = {
  accept: 'Accept',
  discard: 'Discard',
  dismiss: 'Dismiss',
  redraft: 'Draft again',
};

/** What each button says while the server takes the choice. */
export const BUSY_LABELS: Record<LessonAction, string> = {
  accept: 'Accepting…',
  discard: 'Discarding…',
  dismiss: 'Dismissing…',
  redraft: 'Drafting again…',
};

/** What the drafting session said, its note, cost and the line counts, for the lesson's header. */
export function lessonSummary(lesson: LessonView): { said?: string; note?: string; cost?: string; lines?: string } {
  const { draft } = lesson;
  if (lesson.status === 'drafting' || !draft) return { said: 'Drafting…' };
  if (draft.kind === 'failed') return { said: `The draft failed: ${draft.message}` };
  const cost = `$${draft.costUsd.toFixed(3)}`;
  const note = draft.note === undefined ? {} : { note: draft.note };
  if (draft.kind === 'no_change') return { said: `No change: ${draft.reason}`, cost, ...note };
  return {
    said: draft.why,
    cost,
    lines: `${String(lineCount(draft.baseRole))} → ${String(lineCount(draft.role))} lines`,
    ...note,
  };
}
