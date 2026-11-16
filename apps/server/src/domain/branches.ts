import type { BranchPlace, BranchStatus, BranchView, CardColumn, DeletedBranch } from '@agent-board/events';
import { DomainError, USER, type Card, type EventContext, type Task } from './card.js';
import type { Project, ProjectChange } from './project.js';

/** The only branches the board lists or deletes: the ones tasks leave. */
export const TASK_BRANCH_PREFIX = 'task/';

/** What git says of one local `task/*` branch, read fresh each time. */
export interface BranchFacts {
  readonly name: string;
  /** The commit the branch points at. */
  readonly sha: string;
  readonly lastCommitAt: string;
  /** A worktree has the branch checked out. */
  readonly checkedOut: boolean;
  /** How many commits it has beyond the base. */
  readonly ahead: number;
  /** Every one of those commits is in the base by patch id (`git cherry`), so squash merges count. */
  readonly inBase: boolean;
  /** origin has a branch of the same name that contains this one's tip. */
  readonly onOrigin: boolean;
  /** The other local task branches that contain this one's tip. */
  readonly containedBy: readonly string[];
}

/** A branch's status and the reason for it, in words. */
export interface BranchVerdict {
  readonly status: BranchStatus;
  readonly reason: string;
}

/** The card and task that made a branch. */
export interface BranchOwner {
  readonly card: Card;
  readonly task: Task;
}

const COLUMN_WORDS: Record<CardColumn, string> = {
  backlog: 'Backlog',
  ready: 'Ready',
  running: 'Running',
  needs_review: 'Needs review',
  done: 'Done',
};

const keep = (reason: string): BranchVerdict => ({ status: 'keep', reason });
const safe = (reason: string): BranchVerdict => ({ status: 'safe', reason });
const check = (reason: string): BranchVerdict => ({ status: 'check', reason });

/** The card and task that made the branch, if any card in the database has a task on it. */
export function branchOwner(name: string, cards: readonly Card[]): BranchOwner | undefined {
  for (const card of cards) {
    const task = card.tasks.find((t) => t.branch === name);
    if (task) return { card, task };
  }
  return undefined;
}

/** Whether a later task of the same card has a branch that contains this one. */
function laterBranchHasIt(facts: BranchFacts, owner: BranchOwner): boolean {
  const later = owner.card.tasks.slice(owner.card.tasks.indexOf(owner.task) + 1);
  return later.some((t) => t.branch !== undefined && facts.containedBy.includes(t.branch));
}

/** What a rule sees of one branch. */
interface RuleInput {
  readonly facts: BranchFacts;
  readonly owner: BranchOwner | undefined;
  readonly base: string;
}

type Rule = (input: RuleInput) => BranchVerdict | undefined;

function orphanVerdict({ facts, base }: RuleInput): BranchVerdict {
  if (facts.ahead === 0) return safe(`No card, and no commits beyond ${base}`);
  if (facts.onOrigin) return safe('No card, and it is on GitHub');
  return check('No card, and its commits are nowhere else');
}

/** The rules in the order they apply; the first that answers decides. */
const RULES: readonly Rule[] = [
  ({ facts }) => (facts.checkedOut ? keep('A worktree has it checked out: a task may be in it') : undefined),
  ({ owner }) =>
    owner && owner.card.column !== 'done'
      ? keep(`The card is in ${COLUMN_WORDS[owner.card.column]}: a reject reruns from it`)
      : undefined,
  (input) => (input.owner ? undefined : orphanVerdict(input)),
  ({ facts, owner }) =>
    owner?.task.checkpointPassed?.recordBranch === facts.name && !facts.onOrigin
      ? check('A checkpoint’s record, and not on GitHub')
      : undefined,
  ({ owner }) => (owner?.card.pullRequestMergedAt === undefined ? undefined : safe('Card done, pull request merged')),
  ({ facts, base }) => (facts.inBase ? safe(`Card done, every commit already in ${base}`) : undefined),
  ({ facts, owner }) =>
    owner && laterBranchHasIt(facts, owner) ? safe('Card done, a later task’s branch has it') : undefined,
  ({ facts }) => (facts.onOrigin ? safe('Card done, and it is on GitHub') : undefined),
];

/**
 * Whether a task branch can be deleted, by the first rule that applies: a checked-out branch and an open card's
 * branch are kept; a branch whose work exists somewhere else is safe; any other is checked first.
 */
export function branchStatus(facts: BranchFacts, owner: BranchOwner | undefined, base: string): BranchVerdict {
  const input = { facts, owner, base };
  for (const rule of RULES) {
    const verdict = rule(input);
    if (verdict) return verdict;
  }
  return check('Its commits are nowhere else');
}

/** Where else the branch's work exists, for the table. */
export function branchPlaces(facts: BranchFacts, owner: BranchOwner | undefined): BranchPlace[] {
  const places: BranchPlace[] = [];
  if (owner?.card.pullRequestMergedAt !== undefined) places.push('merged_pr');
  if (facts.onOrigin) places.push('origin');
  if (facts.inBase) places.push('in_base');
  if (owner && laterBranchHasIt(facts, owner)) places.push('later_branch');
  return places;
}

/** One branch as the Projects page shows it. */
export function branchView(facts: BranchFacts, cards: readonly Card[], base: string): BranchView {
  const owner = branchOwner(facts.name, cards);
  const away = owner?.card.away?.kind;
  return {
    name: facts.name,
    taskId: facts.name.slice(TASK_BRANCH_PREFIX.length),
    ...(owner
      ? {
          card: {
            id: owner.card.id,
            title: owner.card.title,
            column: owner.card.column,
            ...(away ? { away } : {}),
          },
          agent: owner.task.agent,
        }
      : {}),
    lastCommitAt: facts.lastCommitAt,
    places: branchPlaces(facts, owner),
    ...branchStatus(facts, owner, base),
  };
}

/**
 * Checks a request to delete branches against what the server reads now, never the board's list: each must be a
 * task branch that exists and is not kept, and branches to check first need `confirmed`. Refuses the whole request
 * before anything is deleted.
 */
export function checkDeletion(names: readonly string[], views: readonly BranchView[], confirmed: boolean): void {
  if (names.length === 0) throw new DomainError('Pick at least one branch to delete');
  for (const name of names) {
    if (!name.startsWith(TASK_BRANCH_PREFIX)) throw new DomainError(`Only task branches can be deleted, not ${name}`);
    const view = views.find((v) => v.name === name);
    if (!view) throw new DomainError(`There is no branch ${name}`);
    if (view.status === 'keep') throw new DomainError(`${name} is kept: ${view.reason}`);
    if (view.status === 'check' && !confirmed) {
      throw new DomainError(`${name} needs a confirm before it is deleted: ${view.reason}`);
    }
  }
}

/** The record of branches the user deleted, filed under their project; the project itself does not change. */
export function branchesDeleted(
  project: Project,
  branches: readonly DeletedBranch[],
  ctx: EventContext,
): ProjectChange {
  if (branches.length === 0) throw new DomainError('No branch was deleted');
  return {
    project,
    event: {
      id: ctx.nextId(),
      type: 'project.branches_deleted',
      at: ctx.at,
      projectId: project.id,
      actor: USER,
      branches: [...branches],
    },
  };
}
