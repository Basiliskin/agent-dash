import type { AutoBoardView, AutoView, CardTileView, IsoTimestamp } from '@agent-board/events';

/** The board's cards with what Auto does with each, from `GET /auto`. A card Auto does not know keeps none. */
export function withAuto(cards: readonly CardTileView[], auto: AutoBoardView | undefined): CardTileView[] {
  return cards.map((card) => {
    const view = auto?.cards[card.id];
    return view === undefined ? card : { ...card, auto: view };
  });
}

/** Auto is answering the card's stop: its reply waits to be sent, or it waits for something it needs first. */
export function autoHandles(card: Pick<CardTileView, 'auto'>): boolean {
  return card.auto?.pending !== undefined || card.auto?.waiting !== undefined;
}

/** What the card shows about Auto: its reply and how long until it goes, what it waits for, or why the stop is yours. */
export type AutoNote =
  | { readonly kind: 'pending'; readonly text: string; readonly seconds: number }
  | { readonly kind: 'waiting' | 'held' | 'merge' | 'merge_stopped'; readonly text: string };

export function autoNote(auto: AutoView | undefined, now: Date): AutoNote | undefined {
  if (auto?.pending) {
    return { kind: 'pending', text: auto.pending.reply, seconds: secondsUntil(auto.pending.dueAt, now) };
  }
  if (auto?.waiting !== undefined) return { kind: 'waiting', text: auto.waiting };
  // A card whose Auto is off says so on its switch; the stop's line would only repeat it.
  if (auto?.held !== undefined && auto.on) return { kind: 'held', text: auto.held };
  return auto && mergeNote(auto);
}

/** What Auto merge waits for, or why it turned itself off. */
function mergeNote(auto: AutoView): AutoNote | undefined {
  if (auto.mergeWaits !== undefined) return { kind: 'merge', text: auto.mergeWaits };
  if (auto.mergeStopped !== undefined) return { kind: 'merge_stopped', text: auto.mergeStopped };
  return undefined;
}

/** How long Auto waits before it sends a reply, so the countdown never shows more. */
const AUTO_WAIT_SECONDS = 5;

/** Whole seconds until `at`, from zero up to Auto's wait, so a clock read a moment early never shows a longer wait. */
function secondsUntil(at: IsoTimestamp, now: Date): number {
  const seconds = Math.ceil((Date.parse(at) - now.getTime()) / 1000);
  return Math.min(AUTO_WAIT_SECONDS, Math.max(0, seconds));
}

/**
 * What Auto says about merging the card's pull request now: what Auto merge waits for, why it turned off, or the reply
 * about to go. When this changes, GitHub said something new, so the pull request line is read again to match it.
 */
export function autoMergeAnswer(auto: AutoView | undefined): string {
  return JSON.stringify([auto?.mergeWaits, auto?.mergeStopped, auto?.pending?.reply]);
}

/** Only repo work opens a pull request, and once it is merged there is nothing left for Auto merge to do. */
export function showsAutoMergeSwitch(card: Pick<CardTileView, 'work' | 'pullRequestMerged'>): boolean {
  return card.work === 'repo' && card.pullRequestMerged !== true;
}

/** What the card's Auto merge switch says. */
export function autoMergeSwitchText(auto: Pick<AutoView, 'autoMerge'>): string {
  return `Auto merge ${auto.autoMerge === true ? 'on' : 'off'}`;
}

/** What the card's Auto switch says: on or off, and whether that is the card's own setting or Settings'. */
export function autoSwitchText(auto: Pick<AutoView, 'on' | 'own'>): string {
  const where = auto.own === undefined ? 'follows Settings' : 'this card only';
  return `Auto ${auto.on ? 'on' : 'off'} · ${where}`;
}
