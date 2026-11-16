import type { BranchPlace, BranchStatus, BranchView, CardColumn, ProjectBranchesView } from '@agent-board/events';
import { ago } from './board';

/** What the Branches table shows: one status, or every branch. */
export type BranchFilter = BranchStatus | 'all';

/** The table opens on the branches that are safe to delete. */
export const DEFAULT_BRANCH_FILTER: BranchFilter = 'safe';

export const STATUS_LABELS: Record<BranchStatus, string> = {
  safe: 'Safe to delete',
  check: 'Check first',
  keep: 'Keep',
};

/** The chip's tone for each status. */
export const STATUS_TONES: Record<BranchStatus, string> = { safe: 'ok', check: 'warn', keep: 'quiet' };

const ORDER: readonly BranchFilter[] = ['safe', 'check', 'keep', 'all'];

export interface BranchFilterChoice {
  readonly value: BranchFilter;
  readonly label: string;
  readonly count: number;
}

/** The filters in order, each with how many branches it shows. */
export function branchFilters(branches: readonly BranchView[]): BranchFilterChoice[] {
  return ORDER.map((value) => ({
    value,
    label: value === 'all' ? 'All' : STATUS_LABELS[value],
    count: shownBranches(branches, value).length,
  }));
}

export function shownBranches(branches: readonly BranchView[], filter: BranchFilter): BranchView[] {
  return branches.filter((b) => filter === 'all' || b.status === filter);
}

/** A kept branch cannot be ticked. */
export function canTick(branch: Pick<BranchView, 'status'>): boolean {
  return branch.status !== 'keep';
}

/** The ticked names that can still be deleted, after a refresh took some away or changed their status. */
export function keptSelection(selected: ReadonlySet<string>, branches: readonly BranchView[]): Set<string> {
  return new Set(branches.filter((b) => canTick(b) && selected.has(b.name)).map((b) => b.name));
}

/** The ticks after ticking or unticking `names`. */
export function toggled(selected: ReadonlySet<string>, names: readonly string[], on: boolean): Set<string> {
  const next = new Set(selected);
  for (const name of names) {
    if (on) next.add(name);
    else next.delete(name);
  }
  return next;
}

/** Every branch safe to delete, for "Select every safe one". */
export function everySafe(branches: readonly BranchView[]): Set<string> {
  return new Set(branches.filter((b) => b.status === 'safe').map((b) => b.name));
}

/** The short id of a `task/<taskId>` branch: the task id's first part. */
export function shortBranch(branch: Pick<BranchView, 'taskId'>): string {
  return branch.taskId.slice(0, 8);
}

const COLUMN_WORDS: Record<CardColumn, string> = {
  backlog: 'Backlog',
  ready: 'Ready',
  running: 'Running',
  needs_review: 'Needs review',
  done: 'Done',
};

/** The card's title, or that no card has the branch. */
export function branchCardTitle(branch: Pick<BranchView, 'card'>): string {
  return branch.card?.title ?? '(no card)';
}

/** Under the title: the card's column, and whether it is archived or deleted. */
export function branchCardLine(branch: Pick<BranchView, 'card'>): string {
  if (!branch.card) return '';
  const { column, away } = branch.card;
  return away ? `${COLUMN_WORDS[column]} · ${away}` : COLUMN_WORDS[column];
}

/** Where else the branch's work exists, in words, such as "merged PR · GitHub", or "nowhere". */
export function placesLine(places: readonly BranchPlace[], base: string): string {
  const words: Record<BranchPlace, string> = {
    merged_pr: 'merged PR',
    origin: 'GitHub',
    in_base: `in ${base}`,
    later_branch: 'later branch',
  };
  return places.length === 0 ? 'nowhere' : places.map((p) => words[p]).join(' · ');
}

/** How long ago the branch's last commit was made. */
export function commitAge(branch: Pick<BranchView, 'lastCommitAt'>, now: Date): string {
  return ago(branch.lastCommitAt, now);
}

/** Bytes as the table shows them: KB under a megabyte, MB with one decimal under 100 MB. */
export function formatBytes(bytes: number): string {
  const mb = 1024 * 1024;
  if (bytes >= 100 * mb) return `${String(Math.round(bytes / mb))} MB`;
  if (bytes >= mb) return `${(bytes / mb).toFixed(1)} MB`;
  return `${String(Math.max(1, Math.round(bytes / 1024)))} KB`;
}

/** The one line under the heading: what the branches take, beside the whole `.git`, so it reads as clutter. */
export function branchesSizeLine(view: Pick<ProjectBranchesView, 'branches' | 'branchesBytes' | 'gitBytes'>): string {
  const n = view.branches.length;
  if (n === 0) return 'Each task leaves a task/<id> branch. There are none now.';
  const all = n === 1 ? 'The 1 branch takes' : `All ${String(n)} together take`;
  return (
    `Each task leaves a task/<id> branch. ${all} ${formatBytes(view.branchesBytes)} of the ` +
    `${formatBytes(view.gitBytes)} in .git, so deleting them clears clutter, not disk space.`
  );
}

const branches = (n: number) => `${String(n)} ${n === 1 ? 'branch' : 'branches'}`;

/** The footer's delete button. */
export function deleteLabel(count: number): string {
  return count === 0 ? 'Delete branches' : `Delete ${branches(count)}`;
}

/** The footer's count, or how to start. */
export function selectedLine(count: number): string {
  return count === 0 ? 'Tick branches to delete them' : `${String(count)} selected`;
}

/** The ticked branches that need checking first: deleting them needs the confirm said out loud. */
export function checkFirst(selected: ReadonlySet<string>, all: readonly BranchView[]): BranchView[] {
  return all.filter((b) => b.status === 'check' && selected.has(b.name));
}

/** What the confirm step asks, naming any branch whose commits may be nowhere else. */
export function deleteQuestion(selected: ReadonlySet<string>, all: readonly BranchView[]): string {
  const check = checkFirst(selected, all).length;
  const ask = `Delete ${branches(selected.size)}?`;
  if (check === 0) return ask;
  if (selected.size === 1) return `${ask} It needs checking first: its commits may be nowhere else.`;
  const which =
    check === selected.size ? 'They all need' : `${String(check)} of them ${check === 1 ? 'needs' : 'need'}`;
  return `${ask} ${which} checking first: their commits may be nowhere else.`;
}

/** The toast once the server deleted them. */
export function deletedToast(count: number): string {
  return `Deleted ${branches(count)}`;
}
