import type { CardDetailView, SessionLineView, TaskView } from '@agent-board/events';

/** Playback speeds the replay offers. */
export const SPEEDS = [1, 2, 5, 10] as const;

/** Quiet stretches longer than this play as this long, so a replay never sits idle for minutes. */
const MAX_GAP_MS = 3000;

/** Tasks that can be replayed: they finished or failed, and their sessions printed something. */
export function replayableTasks(card: CardDetailView): TaskView[] {
  const withLines = new Set(card.sessionLines.map((l) => l.taskId));
  return card.tasks.filter((t) => (t.status === 'done' || t.status === 'failed') && withLines.has(t.id));
}

/** When each of the task's lines appears in the replay, in ms from its start, with long quiet stretches shortened. */
export function replayTimeline(lines: readonly SessionLineView[], maxGapMs = MAX_GAP_MS): number[] {
  let offset = 0;
  return lines.map((line, i) => {
    const before = lines[i - 1];
    if (before) offset += Math.min(Math.max(0, Date.parse(line.at) - Date.parse(before.at)), maxGapMs);
    return offset;
  });
}

/** How many lines are on screen at `positionMs` into the replay. */
export function shownCount(timeline: readonly number[], positionMs: number): number {
  const next = timeline.findIndex((offset) => offset > positionMs);
  return next === -1 ? timeline.length : next;
}

/** Where the replay is after `stepMs` of wall time at `speed`, never past its end. */
export function advance(positionMs: number, stepMs: number, speed: number, endMs: number): number {
  return Math.min(endMs, positionMs + stepMs * speed);
}
