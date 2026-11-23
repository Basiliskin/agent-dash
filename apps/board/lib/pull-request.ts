import type { BranchUpdateView, PullRequestView } from '@agent-board/events';
import type { Tone } from './board';

/** A line about a Done card's pull request: whether GitHub can merge it, and what to do when it cannot. */
export interface PullRequestLine {
  readonly text: string;
  readonly tone: Tone;
}

/** What the board says about the pull request, checks included; nothing read yet while GitHub answers. */
export function pullRequestLine(pr: PullRequestView | undefined): PullRequestLine {
  if (pr === undefined) return { text: 'Checking the pull request on GitHub…', tone: 'quiet' };
  if (pr.state === 'merged') return { text: 'Merged on GitHub already: Merge PR records it here', tone: 'ok' };
  if (pr.state === 'closed') return { text: 'Closed on GitHub: reopen it there to merge it', tone: 'bad' };
  if (pr.mergeable === 'conflicts') {
    return { text: `Conflicts with ${pr.base}: update it from ${pr.base} before merging`, tone: 'bad' };
  }
  if (pr.mergeable === 'unknown') return { text: `GitHub is still checking it against ${pr.base}…`, tone: 'quiet' };
  if (pr.checks === 'failing') return { text: `Merges cleanly into ${pr.base}, but a check failed`, tone: 'bad' };
  if (pr.checks === 'pending')
    return { text: `Merges cleanly into ${pr.base}; checks are still running`, tone: 'quiet' };
  return { text: `Merges cleanly into ${pr.base}`, tone: 'ok' };
}

/** Merge PR is refused for a pull request with conflicts, or one closed on GitHub. */
export function mergeBlocked(pr: PullRequestView | undefined): boolean {
  return pr?.mergeable === 'conflicts' || pr?.state === 'closed';
}

/** Updating applies only to a pull request still open on GitHub. */
export function canUpdate(pr: PullRequestView | undefined): boolean {
  return pr?.state !== 'merged' && pr?.state !== 'closed';
}

/** The button that merges the base into the pull request's branch. */
export function updateLabel(pr: PullRequestView | undefined): string {
  return `Update from ${pr?.base ?? 'main'}`;
}

/** What updating did, in a sentence. */
export function updateMessage(update: BranchUpdateView): string {
  if (update.outcome === 'up_to_date') return `Already up to date with ${update.base}.`;
  if (update.outcome === 'updated')
    return `Merged ${update.base} in and pushed it. GitHub checks the pull request again.`;
  return (
    `${update.base} conflicts with this work, so the card is back in Running: an agent merges it in and resolves ` +
    'the conflicts. Approve the card again to push that to the same pull request.'
  );
}

/** GitHub works out whether a pull request can merge in the background: ask again while it has not answered. */
export function shouldAskAgain(pr: PullRequestView | undefined): boolean {
  return pr?.state === 'open' && pr.mergeable === 'unknown';
}
