import type { CardReviewView, CardTileView, Question, ReplyAction, SuggestedReply } from '@agent-board/events';
import { costRoom } from './card-detail';

/** What sending a suggested reply asks the server for: the same calls the card's own boxes and buttons make. */
export type ReplyCall =
  | { readonly kind: 'answer'; readonly answers: readonly string[] }
  /** At a checkpoint the note passes it; elsewhere approving takes no words. */
  | { readonly kind: 'approve'; readonly note?: string }
  /** The card's agents committed nothing, and the user finishes it as it is. */
  | { readonly kind: 'finish_without_changes' }
  | { readonly kind: 'stop'; readonly note: string }
  | { readonly kind: 'send_back'; readonly comment: string };

/** One whole reply the user can send with a click, and where it came from. */
export interface Reply {
  /** The words it sends, or for an approval what it means. */
  readonly text: string;
  /** What it does, on the button before the words: "Pass", "Send back", "Answer". */
  readonly tag: string;
  /** The card's agent wrote it, or the board keeps it for this kind of stop. */
  readonly from: 'agent' | 'board';
  /** The first reply: the agent's, when it gave any. */
  readonly recommended: boolean;
  readonly call: ReplyCall;
  /** The toast once the server has done it. */
  readonly toast: string;
}

/** How long a sent reply waits before it reaches the server, so a slip can be undone. Approving cannot be. */
export const UNDO_MS = 5000;

/** How many replies a tile on the board shows; the card's panel and page show them all. */
export const TILE_REPLIES = 2;

type ReplyCard = Pick<CardTileView, 'review' | 'work' | 'costUsd' | 'costLimitUsd' | 'pullRequestUrl'>;

/** The board's own reply for a question round: the agent decides each question itself. */
const DECIDE_YOURSELF = 'Decide this yourself and say what you chose in your handoff note.';

/** The board's fixed replies for each kind of stop after a task's work, in the order shown. */
const BOARD_REPLIES: Record<Exclude<CardReviewView['reason'], 'questions'>, readonly SuggestedReply[]> = {
  chain_finished: [
    { action: 'approve', text: 'Approve as is' },
    { action: 'send_back', text: 'Fix what your handoff note lists under Risks, then hand off again' },
    { action: 'send_back', text: 'Finish what your handoff note lists under Left, then hand off again' },
  ],
  checkpoint: [
    { action: 'approve', text: 'Looks right, go on' },
    { action: 'stop', text: 'Not what I wanted, stop here' },
  ],
  plan_edit: [
    { action: 'approve', text: 'Apply the plan edits' },
    { action: 'send_back', text: 'Keep the plan as it was and finish your task' },
  ],
  task_failed: [
    { action: 'send_back', text: 'Keep going from where you stopped' },
    { action: 'send_back', text: 'Get the checks green, then stop and write your handoff note' },
  ],
  resume_failed: [
    { action: 'send_back', text: 'Start again from what is already in the worktree' },
    { action: 'send_back', text: 'Keep going from where you stopped' },
  ],
  // The send-back with the findings comes first, from the card's own findings; see `suggestedReplies`.
  blocking_findings: [{ action: 'approve', text: 'The findings are not blocking: go on as is' }],
  review_notes: [
    { action: 'approve', text: 'Noted: go on as is' },
    { action: 'send_back', text: 'Fix the review notes, then hand off again' },
  ],
};

/** Takes the place of every approval on a card that made no changes, after the send-backs, so it is a last choice. */
const FINISH_WITHOUT_CHANGES: Reply = {
  text: 'Nothing needs to change: move it to Done',
  tag: 'Finish without changes',
  from: 'board',
  recommended: false,
  call: { kind: 'finish_without_changes' },
  toast: 'Finished without changes',
};

/**
 * The whole replies a card waiting on the user can be sent with one click: the agent's first, then the board's
 * for this kind of stop, without repeats. Replies the server would refuse are left out: sending back or answering
 * past the cost limit, stopping anywhere but a checkpoint. Nothing unless the card waits in Needs review.
 */
export function suggestedReplies(card: ReplyCard): Reply[] {
  const { review } = card;
  if (!review) return [];
  const replies =
    review.reason === 'questions'
      ? questionReplies(review.questions ?? [])
      : [
          ...(review.replies ?? []).map((r) => noteReply(card, review, r, 'agent')),
          ...findingsReply(card, review),
          ...BOARD_REPLIES[review.reason].map((r) => noteReply(card, review, r, 'board')),
        ];
  const { over } = costRoom(card);
  const fitting = review.noChanges
    ? [...replies.filter((r) => r.call.kind !== 'approve'), FINISH_WITHOUT_CHANGES]
    : replies;
  const allowed = fitting.filter(
    (r) => r.tag !== '' && !(over && (r.call.kind === 'send_back' || r.call.kind === 'answer')),
  );
  // Two replies that send the same thing are one: an approval without words, say, however it is worded.
  const seen = new Set<string>();
  const unique = allowed.filter((r) => {
    const key = JSON.stringify(r.call).toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return unique.map((r, i) => ({ ...r, recommended: i === 0 }));
}

/**
 * A question round's replies: all the recommended answers, then each other answer the agent gave with the rest
 * as recommended, then the board's: let the agent decide each question itself.
 */
function questionReplies(questions: readonly Question[]): Reply[] {
  if (questions.length === 0) return [];
  const recommended = questions.map((q) => q.recommended);
  const one = questions.length === 1;
  const answer = (text: string, from: Reply['from'], answers: readonly string[]): Reply => ({
    text,
    tag: one ? 'Answer' : 'Answers',
    from,
    recommended: false,
    call: { kind: 'answer', answers },
    toast: 'Answers sent',
  });
  const others = questions.flatMap((q, i) =>
    (q.alternatives ?? []).map((alternative) =>
      answer(
        one ? alternative : `Q${String(i + 1)}: ${alternative}; the rest as recommended`,
        'agent',
        recommended.map((r, j) => (j === i ? alternative : r)),
      ),
    ),
  );
  return [
    answer(one ? String(recommended[0]) : 'All the recommended answers', 'agent', recommended),
    ...others,
    answer(
      'Decide for yourself and say what you chose',
      'board',
      questions.map(() => DECIDE_YOURSELF),
    ),
  ];
}

/**
 * A reply about a task's work: approving, sending back with the words as the comment, or at a checkpoint passing
 * or stopping with them as the note. A reply with no meaning at this stop gets no tag and is left out.
 */
function noteReply(card: ReplyCard, review: CardReviewView, reply: SuggestedReply, from: Reply['from']): Reply {
  const base = { text: reply.text.trim(), from, recommended: false } as const;
  const checkpoint = review.checkpoint !== undefined;
  const target = review.rejectsTo ?? 'the agent';
  const kinds: Record<ReplyAction, () => Pick<Reply, 'tag' | 'call' | 'toast'>> = {
    approve: () =>
      checkpoint
        ? { tag: 'Pass', call: { kind: 'approve', note: base.text }, toast: 'Checkpoint passed' }
        : { ...approveWords(card, review), call: { kind: 'approve' } },
    send_back: () => ({
      tag: 'Send back',
      call: { kind: 'send_back', comment: base.text },
      toast: `Sent back to ${target}`,
    }),
    stop: () => ({
      tag: checkpoint ? 'Stop here' : '',
      call: { kind: 'stop', note: base.text },
      toast: 'Stopped at the checkpoint',
    }),
  };
  // Failed tasks cannot be approved: the server refuses it.
  const failed = review.reason === 'task_failed' || review.reason === 'resume_failed';
  const done = kinds[reply.action]();
  return { ...base, ...done, tag: failed && reply.action !== 'send_back' ? '' : done.tag };
}

/** At blocking findings: the send-back that carries them all, the one Auto sends. */
function findingsReply(card: ReplyCard, review: CardReviewView): Reply[] {
  if (review.blocking === undefined) return [];
  return [noteReply(card, review, { action: 'send_back', text: review.blocking.comment }, 'board')];
}

/** What approving says it does: applies plan edits, goes on past blocking findings, or publishes the work. */
function approveWords(card: ReplyCard, review: CardReviewView): { tag: string; toast: string } {
  if (review.reason === 'plan_edit') return { tag: 'Approve plan edits', toast: 'Plan edits applied' };
  if (review.reason === 'blocking_findings') return { tag: 'Approve anyway', toast: 'Approved despite the findings' };
  if (review.reason === 'review_notes') return { tag: 'Approve, notes noted', toast: 'Approved past the notes' };
  if (card.pullRequestUrl !== undefined) return { tag: 'Approve & update PR', toast: 'Pull request updated' };
  return card.work === 'repo'
    ? { tag: 'Approve & open PR', toast: 'Pull request opened' }
    : { tag: 'Approve', toast: 'Approved' };
}
