/**
 * Rule check cards: each pull request merged from the Board is collected into one open Backlog card per project, which
 * asks whether a deterministic rule should now enforce what the merged card settled. Types only.
 */
import type { CardId } from './base.js';

/** A card whose pull request was merged from the Board, as a rule check card lists it. */
export interface RulesCheckMerge {
  cardId: CardId;
  title: string;
  pullRequestUrl: string;
}

/** What a rule check card asks about: the merged cards it collected, oldest first. */
export interface RulesCheckLink {
  merged: RulesCheckMerge[];
}

/** What a merge from the Board did about rule checks: the rule check card it went to, or why it went to none. */
export type RulesCheckOutcome = { cardId: CardId } | { skipped: string };
