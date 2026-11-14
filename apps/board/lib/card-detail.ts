import type {
  CardDetailView,
  LiveItem,
  SessionLineKind,
  SessionLineView,
  TaskFailureReason,
} from '@agent-board/events';

/** Adds live session lines to the ones already shown, skipping any the card already has. */
export function mergeSessionLines(
  shown: readonly SessionLineView[],
  incoming: readonly SessionLineView[],
): SessionLineView[] {
  const seen = new Set(shown.map((line) => line.id));
  return [...shown, ...incoming.filter((line) => !seen.has(line.id))];
}

/** The card after one live item. A column change also means the tasks changed, so the caller reloads the card. */
export function applyLiveItem(card: CardDetailView, item: LiveItem): { card: CardDetailView; reload: boolean } {
  if (item.type === 'session_lines') {
    return { card: { ...card, sessionLines: mergeSessionLines(card.sessionLines, item.lines) }, reload: false };
  }
  return { card: { ...card, column: item.column }, reload: true };
}

const LABELS: Record<SessionLineKind, string> = {
  init: 'Start',
  assistant_text: 'Agent',
  tool_call: 'Tool',
  tool_result: 'Output',
  permission_denied: 'Denied',
  rate_limit: 'Usage',
  result: 'Result',
  other: 'Other',
  unparsed: 'Raw',
};

export interface LineDisplay {
  readonly label: string;
  readonly tone: 'normal' | 'quiet' | 'error';
}

/** How one session line looks on the card: a short label, and red when it is an error. */
export function describeLine(line: SessionLineView): LineDisplay {
  if (line.isError === true) return { label: LABELS[line.kind], tone: 'error' };
  const quiet = line.kind === 'other' || line.kind === 'tool_result' || line.kind === 'rate_limit';
  return { label: LABELS[line.kind], tone: quiet ? 'quiet' : 'normal' };
}

/** Housekeeping Claude Code prints in the background, such as thinking-token counts and task notifications. */
export function isBackgroundLine(line: SessionLineView): boolean {
  return line.kind === 'other' && line.isError !== true;
}

/** The session lines to show: background lines only when the viewer asks for them. */
export function visibleLines(lines: readonly SessionLineView[], showBackground: boolean): SessionLineView[] {
  return showBackground ? [...lines] : lines.filter((line) => !isBackgroundLine(line));
}

export interface ReviewActions {
  /** Reject with a comment: the last task that can change files continues its session, and the tasks after it run again. */
  readonly canReject: boolean;
  /** Approve: plan edits are applied and the chain goes on, or the server pushes and opens a draft pull request. */
  readonly canApprove: boolean;
  /** What the approve button says. */
  readonly approveLabel: string;
}

/**
 * What the user can do with the card from its page. Both actions need the card in Needs review, and approving
 * also needs the last task that ran to have finished well.
 */
/** What the user can do to the card's running or paused task, and a note while a resume waits for a slot. */
export interface ControlActions {
  canPause: boolean;
  canResume: boolean;
  canKill: boolean;
  note?: string;
}

export function controlActions(card: CardDetailView): ControlActions {
  const task =
    card.column === 'running' ? card.tasks.find((t) => t.status === 'running' || t.status === 'paused') : undefined;
  const waiting = task?.resumeRequested === true;
  return {
    canPause: task?.status === 'running',
    canResume: task?.status === 'paused' && !waiting,
    canKill: task !== undefined,
    ...(waiting ? { note: 'Resumes when a slot is free' } : {}),
  };
}

/** The reject form's box for asking for a lesson, naming the agent the comment goes back to. */
export function lessonLabel(card: CardDetailView): string | undefined {
  return card.rejectsTo === undefined ? undefined : `Also suggest a change to ${card.rejectsTo}'s instructions`;
}

export function reviewActions(card: CardDetailView): ReviewActions {
  const inReview = card.column === 'needs_review';
  const lastRun = card.tasks.findLast((t) => t.status === 'done' || t.status === 'failed');
  return {
    canReject: inReview,
    canApprove: inReview && lastRun?.status === 'done',
    approveLabel: card.proposal ? 'Approve plan edits' : 'Approve',
  };
}

/** Where the card works: its repo, or for general work its own folder, where input files can be dropped. */
export function workPlace(card: CardDetailView): { label: string; path: string } | undefined {
  if (card.folder !== undefined) return { label: 'Folder', path: card.folder };
  if (card.repoPath !== undefined) return { label: 'Repo', path: card.repoPath };
  return undefined;
}

/** Why a task failed, in words. */
export function failureText(failure: TaskFailureReason): string {
  switch (failure.kind) {
    case 'turn_limit':
      return `it reached its turn limit (${String(failure.limit)})`;
    case 'time_limit':
      return 'it ran out of time';
    case 'handoff_note_incomplete':
      return `its handoff note lacks ${failure.missing.join(', ')}`;
    case 'cost_limit':
      return `the card reached its cost limit (${failure.limitUsd.toFixed(2)} USD)`;
    case 'stopped_by_user':
      return 'you stopped it';
    case 'no_report':
      return 'the chain ended without a report: REPORT.md is missing or empty';
    case 'resume_failed':
    case 'plan_edit_invalid':
    case 'session_error':
      return failure.message;
  }
}
