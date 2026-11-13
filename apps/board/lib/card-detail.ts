import type { CardDetailView, LiveItem, SessionLineKind, SessionLineView } from '@agent-board/events';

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
  /** Reject with a comment: the card's agent continues its session. */
  readonly canReject: boolean;
  /** Approve: the server pushes the branch and opens a draft pull request. Only when the last task finished well. */
  readonly canApprove: boolean;
}

/** What the user can do with the card from its page. Both actions need the card in Needs review. */
export function reviewActions(card: CardDetailView): ReviewActions {
  const inReview = card.column === 'needs_review';
  return { canReject: inReview, canApprove: inReview && card.tasks.at(-1)?.status === 'done' };
}
