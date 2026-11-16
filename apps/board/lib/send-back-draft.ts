import type { SendBackDraft } from '@agent-board/events';

/**
 * What the comment box does with the server's send-back draft for a failed task.
 * - `none`: there is no draft to offer.
 * - `writing`: the draft is still being written.
 * - `fill`: put `comment` in the empty box now; it happens once per draft.
 * - `suggested`: the box holds the draft as written; `cost` is what writing it cost.
 * - `offer`: the box holds other text, or the user emptied it; `comment` replaces it only when they ask.
 */
export type DraftNote =
  | { readonly kind: 'none' | 'writing' }
  | { readonly kind: 'fill'; readonly comment: string }
  | { readonly kind: 'suggested'; readonly cost: string }
  | { readonly kind: 'offer'; readonly comment: string; readonly label: string };

/**
 * The note for the comment box. `handled` is the id of a draft the box already took, or one the user wrote in the box
 * while it was coming: the box is filled only once per draft, and never over the user's text, even text they deleted.
 */
export function draftNote(draft: SendBackDraft | undefined, comment: string, handled: string | undefined): DraftNote {
  if (draft?.status === 'drafting') return comment.trim() === '' ? { kind: 'writing' } : { kind: 'none' };
  if (draft?.status !== 'written') return { kind: 'none' };
  if (comment === draft.comment) return { kind: 'suggested', cost: `$${draft.costUsd.toFixed(2)}` };
  const empty = comment.trim() === '';
  if (empty && handled !== draft.id) return { kind: 'fill', comment: draft.comment };
  const label = empty ? 'Use the suggested comment' : 'Replace my text with the suggested comment';
  return { kind: 'offer', comment: draft.comment, label };
}
