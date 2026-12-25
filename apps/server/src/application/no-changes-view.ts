import type { CardReviewView } from '@agent-board/events';
import type { Card } from '../domain/card.js';
import { firstLine } from './card-views.js';

/**
 * The review of a card whose agents committed nothing: its line says so first, with what the agent a send-back goes to
 * left to do, such as wait for another card.
 */
export function withNoChanges(card: Card, review: CardReviewView): CardReviewView {
  const agent = review.rejectsTo;
  const left = firstLine(card.tasks.filter((t) => t.agent === agent).at(-1)?.handoffNote?.left ?? '').replace(
    /^[-*] /,
    '',
  );
  const nothing = `${agent ?? 'The agent'} committed nothing${left === '' ? '' : `. Left to do: ${left}`}`;
  const summary = review.reason === 'chain_finished' ? nothing : `${nothing} (${review.summary})`;
  return { ...review, noChanges: true, summary };
}
