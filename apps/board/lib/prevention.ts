import type { CardDetailView, PreventionView } from '@agent-board/events';
import { money } from './board';
import { columnLabel } from './board-columns';

/** A card link as the page shows it. */
export interface CardLink {
  href: string;
  text: string;
}

/** One prevention card an analysis made, with where it is now. */
interface MadeRow {
  link: CardLink;
  key: string;
  column: string;
}

/** One idea an analysis left out, and why; a duplicate links the card it duplicates. */
interface DroppedRow {
  text: string;
  why: string;
  duplicateOf?: CardLink;
}

/** One failure analysis on a failed card: what it came to, what it cost, the cards made and the ideas dropped. */
export interface PreventionRow {
  id: string;
  heading: string;
  cost?: string;
  made: MadeRow[];
  dropped: DroppedRow[];
}

const cardHref = (cardId: string) => `/cards/${cardId}`;

function heading(view: PreventionView): string {
  const failed = `${view.agent}'s failed task`;
  switch (view.status) {
    case 'analysing':
      return `Analysing ${failed}…`;
    case 'failed':
      return `The analysis of ${failed} failed: ${view.message ?? 'no reason given'}`;
    case 'done':
      return `${madeText(view.made.length)} from ${failed}`;
  }
}

function madeText(count: number): string {
  if (count === 0) return 'No prevention card made';
  return count === 1 ? 'Made 1 prevention card' : `Made ${String(count)} prevention cards`;
}

function droppedRow(idea: PreventionView['dropped'][number]): DroppedRow {
  const row: DroppedRow = { text: idea.key === undefined ? idea.idea : `${idea.idea} (${idea.key})`, why: idea.why };
  if (idea.duplicateOf !== undefined)
    row.duplicateOf = { href: cardHref(idea.duplicateOf), text: 'duplicate of this card' };
  return row;
}

/** Each failure analysis on a failed card, as rows for its Prevention section; oldest first. */
export function preventionList(card: Pick<CardDetailView, 'preventions'>): PreventionRow[] {
  return (card.preventions ?? []).map((view) => {
    const row: PreventionRow = {
      id: view.analysisId,
      heading: heading(view),
      made: view.made.map((made) => ({
        link: { href: cardHref(made.cardId), text: made.title },
        key: made.key,
        column: columnLabel(made.column),
      })),
      dropped: view.dropped.map(droppedRow),
    };
    if (view.costUsd !== undefined && view.costUsd > 0) row.cost = `analysis cost ${money(view.costUsd)}`;
    return row;
  });
}

/**
 * Where a prevention card came from, as a link to the failed card: "Prevention for <title>". A failed card that was
 * deleted since has no title and no page, so it shows without a link.
 */
export function preventionOrigin(card: Pick<CardDetailView, 'prevention'>): CardLink | { text: string } | undefined {
  const origin = card.prevention;
  if (!origin) return undefined;
  if (origin.cardTitle === '') return { text: 'Prevention for a deleted card' };
  return { href: cardHref(origin.cardId), text: `Prevention for ${origin.cardTitle}` };
}
