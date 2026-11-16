// Ports for the short sessions the server runs outside the slots: lesson drafts, send-back drafts and failure
// analyses.
// Infrastructure implements them.

/** What a one-turn drafting session answered, and what it cost. */
export interface DraftAnswer {
  readonly text: string;
  readonly costUsd: number;
}

/** Runs the short session that drafts a lesson. Rejects when the session fails. */
export abstract class LessonDrafter {
  abstract draft(prompt: string): Promise<DraftAnswer>;
}

/** Runs the short session that writes a failed task's send-back comment. Rejects when the session fails. */
export abstract class SendBackDrafter {
  abstract draft(prompt: string): Promise<DraftAnswer>;
}

/** A read-only checkout of a project's current main, made for one failure analysis. */
export interface Checkout {
  readonly path: string;
  /** The branch checked out, such as "main", and the commit it is at. */
  readonly base: string;
  readonly commit: string;
  /** Removes the checkout. */
  close(): Promise<void>;
}

/** Checks out a repo's default branch fresh from its origin, or the local one when it has none. Rejects on failure. */
export abstract class MainCheckout {
  abstract open(input: { readonly repoPath: string; readonly analysisId: string }): Promise<Checkout>;
}

/** Runs the read-only failure analysis session in a checkout. Rejects when the session fails. */
export abstract class FailureAnalyser {
  abstract analyse(input: {
    readonly analysisId: string;
    readonly prompt: string;
    readonly checkoutPath: string;
  }): Promise<DraftAnswer>;
}
