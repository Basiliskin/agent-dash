import type { IsoTimestamp } from '@agent-board/events';
import { SERVER, type Card, type Change, type EventContext } from './card.js';
import { latestRun, type Cron } from './cron.js';

/** A missed run counts at the next start only if it was due within this long. */
export const CATCH_UP_MS = 24 * 60 * 60_000;
/** A schedule with no cards yet counts only a run due this recently, so a new file does not fire for the past day. */
export const FIRST_RUN_MS = 2 * 60_000;

/** What to do about a schedule now: nothing, make its card, or skip because its previous card is still open. */
export type ScheduleDecision =
  | { readonly kind: 'none' }
  | { readonly kind: 'run'; readonly dueAt: IsoTimestamp }
  | { readonly kind: 'skip'; readonly dueAt: IsoTimestamp; readonly openCard: Card };

/**
 * Finds the latest due run not yet handled, made or skipped, and no older than a day; however many were missed,
 * only that one counts. It runs unless one of the schedule's cards is not Done yet; a deleted card never holds it
 * back, though its run still counts as handled.
 */
export function decideRun(name: string, cron: Cron, cards: readonly Card[], now: Date): ScheduleDecision {
  const own = cards.filter((card) => card.schedule?.name === name);
  const handled = own.flatMap((card) => [card.schedule?.dueAt, card.schedule?.skippedAt]).filter(isTime);
  const latest = handled.map((at) => Date.parse(at)).reduce((a, b) => Math.max(a, b), Number.NEGATIVE_INFINITY);
  const window = own.length === 0 ? FIRST_RUN_MS : CATCH_UP_MS;
  const due = latestRun(cron, new Date(Math.max(latest, now.getTime() - window)), now);
  if (!due) return { kind: 'none' };
  const dueAt = due.toISOString();
  const openCard = own.find((card) => card.column !== 'done' && card.away?.kind !== 'deleted');
  return openCard ? { kind: 'skip', dueAt, openCard } : { kind: 'run', dueAt };
}

function isTime(value: IsoTimestamp | undefined): value is IsoTimestamp {
  return value !== undefined;
}

/** Records on the schedule's open card that a run was due and no card was made. */
export function skipRun(card: Card, dueAt: IsoTimestamp, ctx: EventContext): Change {
  const schedule = card.schedule;
  if (!schedule) throw new Error(`Card ${card.id} was not made by a schedule`);
  return {
    card: { ...card, schedule: { ...schedule, skippedAt: dueAt } },
    events: [
      {
        id: ctx.nextId(),
        type: 'card.schedule_skipped',
        at: ctx.at,
        cardId: card.id,
        actor: SERVER,
        schedule: schedule.name,
        dueAt,
      },
    ],
  };
}
