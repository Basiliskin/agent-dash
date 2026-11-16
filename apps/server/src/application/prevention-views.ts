import type { CardDetailView, PreventionView } from '@agent-board/events';
import type { Card, FailureAnalysis } from '../domain/card.js';

/**
 * What a card page shows of prevention: the failure a prevention card was made for, and on a card whose task failed,
 * each failure analysis with the cards it made (where they are now) and the ideas it dropped. Deleted cards are left
 * out.
 */
export function preventionOf(
  card: Card,
  analyses: readonly FailureAnalysis[],
  cards: ReadonlyMap<string, Card>,
): Pick<CardDetailView, 'prevention' | 'preventions'> {
  const link = card.prevention;
  const failed = link && shown(cards.get(link.cardId));
  const views = analyses.filter((a) => a.cardId === card.id).map((a) => analysisView(a, cards));
  return {
    ...(link ? { prevention: { ...link, cardTitle: failed?.title ?? '' } } : {}),
    ...(views.length === 0 ? {} : { preventions: views }),
  };
}

function shown(card: Card | undefined): Card | undefined {
  return card?.away?.kind === 'deleted' ? undefined : card;
}

function analysisView(analysis: FailureAnalysis, cards: ReadonlyMap<string, Card>): PreventionView {
  const { id, taskId, agent, status, requestedAt, result } = analysis;
  const base = { analysisId: id, taskId, agent, status, requestedAt, made: [], dropped: [] };
  if (result?.kind === 'failed') {
    return { ...base, message: result.message, ...(result.costUsd === undefined ? {} : { costUsd: result.costUsd }) };
  }
  if (result === undefined) return base;
  const made = result.made.flatMap((m) => {
    const now = shown(cards.get(m.cardId));
    return now ? [{ ...m, title: now.title, column: now.column }] : [];
  });
  return { ...base, made, dropped: result.dropped, costUsd: result.costUsd };
}
