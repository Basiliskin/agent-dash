import { describe, expect, it } from 'vitest';
import type { CardColumn } from '@agent-board/events';
import type { Card, Task } from './card.js';
import {
  branchesDeleted,
  branchOwner,
  branchPlaces,
  branchStatus,
  branchView,
  checkDeletion,
  TASK_BRANCH_PREFIX,
  type BranchFacts,
  type BranchOwner,
} from './branches.js';
import { backlogCard, context } from './fixtures.test.js';
import { createProject } from './project.js';

/** A branch with one commit beyond main that is nowhere else. */
const FACTS: BranchFacts = {
  name: 'task/t1',
  sha: 'a'.repeat(40),
  lastCommitAt: '2026-11-15T10:00:00+02:00',
  checkedOut: false,
  ahead: 1,
  inBase: false,
  onOrigin: false,
  containedBy: [],
};

const task = (id: string, extra: Partial<Task> = {}): Task => ({
  id,
  agent: 'builder',
  title: 'Build it',
  status: 'done',
  branch: `task/${id}`,
  ...extra,
});

/** A Done card with two tasks, t1 then t2. */
function card(extra: Partial<Card> = {}, first: Partial<Task> = {}): Card {
  return { ...backlogCard(), column: 'done', tasks: [task('t1', first), task('t2', { agent: 'reviewer' })], ...extra };
}

function owner(c: Card = card()): BranchOwner {
  const found = branchOwner('task/t1', [c]);
  if (!found) throw new Error('no owner');
  return found;
}

const status = (facts: Partial<BranchFacts>, own: BranchOwner | 'no card' = owner()) =>
  branchStatus({ ...FACTS, ...facts }, own === 'no card' ? undefined : own, 'main');

describe('branchStatus', () => {
  it('1. keeps a branch a worktree has checked out, before any other rule', () => {
    expect(status({ checkedOut: true, inBase: true, ahead: 0 }, 'no card')).toEqual({
      status: 'keep',
      reason: 'A worktree has it checked out: a task may be in it',
    });
  });

  it.each<[CardColumn, string]>([
    ['backlog', 'Backlog'],
    ['ready', 'Ready'],
    ['running', 'Running'],
    ['needs_review', 'Needs review'],
  ])('2. keeps a branch whose card is in %s, since a reject reruns from it', (column, words) => {
    expect(status({ inBase: true }, owner(card({ column, pullRequestMergedAt: '2026-11-15T00:00:00Z' })))).toEqual({
      status: 'keep',
      reason: `The card is in ${words}: a reject reruns from it`,
    });
  });

  it('3. with no card: safe with no commits beyond the base, or on origin; else check first', () => {
    expect(status({ ahead: 0 }, 'no card')).toEqual({ status: 'safe', reason: 'No card, and no commits beyond main' });
    expect(status({ onOrigin: true }, 'no card')).toEqual({ status: 'safe', reason: 'No card, and it is on GitHub' });
    expect(status({ inBase: true }, 'no card')).toEqual({
      status: 'check',
      reason: 'No card, and its commits are nowhere else',
    });
  });

  it('4. checks first a checkpoint record branch that is not on origin, even when its work is in the base', () => {
    const record = owner(card({}, { checkpointPassed: { note: 'ok', recordBranch: 'task/t1' } }));
    expect(status({ inBase: true }, record)).toEqual({
      status: 'check',
      reason: 'A checkpoint’s record, and not on GitHub',
    });
    expect(status({ onOrigin: true }, record).status).toBe('safe');
  });

  it('5. is safe when the card’s pull request is merged', () => {
    expect(status({}, owner(card({ pullRequestMergedAt: '2026-11-15T00:00:00Z' })))).toEqual({
      status: 'safe',
      reason: 'Card done, pull request merged',
    });
  });

  it('6. is safe when every commit is already in the base', () => {
    expect(status({ inBase: true })).toEqual({ status: 'safe', reason: 'Card done, every commit already in main' });
  });

  it('7. is safe when a later task’s branch on the same card has it, not an earlier one or another card’s', () => {
    expect(status({ containedBy: ['task/t2'] })).toEqual({
      status: 'safe',
      reason: 'Card done, a later task’s branch has it',
    });
    expect(status({ containedBy: ['task/other'] }).status).toBe('check');
    const second = branchOwner('task/t2', [card()]);
    expect(branchStatus({ ...FACTS, name: 'task/t2', containedBy: ['task/t1'] }, second, 'main').status).toBe('check');
  });

  it('8. is safe when the branch is on origin', () => {
    expect(status({ onOrigin: true })).toEqual({ status: 'safe', reason: 'Card done, and it is on GitHub' });
  });

  it('9. otherwise checks first, since its commits are nowhere else', () => {
    expect(status({})).toEqual({ status: 'check', reason: 'Its commits are nowhere else' });
  });
});

describe('branchOwner', () => {
  it('finds the card and task on the branch, or nothing', () => {
    const c = card();
    expect(branchOwner('task/t2', [c])).toEqual({ card: c, task: c.tasks[1] });
    expect(branchOwner('task/none', [c])).toBeUndefined();
  });
});

describe('branchPlaces', () => {
  it('lists where else the work is, and nothing for a branch only it has', () => {
    expect(branchPlaces({ ...FACTS, onOrigin: true, inBase: true }, undefined)).toEqual(['origin', 'in_base']);
    expect(branchPlaces({ ...FACTS, containedBy: ['task/t2'] }, owner())).toEqual(['later_branch']);
    expect(branchPlaces(FACTS, owner())).toEqual([]);
  });
});

describe('branchView', () => {
  it('shows the card, its agent, where else the work is and the status', () => {
    const c = card({ pullRequestMergedAt: '2026-11-15T00:00:00Z', away: { kind: 'archived', at: '2026-11-15' } });
    const facts = { ...FACTS, onOrigin: true, inBase: true, containedBy: ['task/t2'] };
    expect(branchView(facts, [c], 'main')).toEqual({
      name: 'task/t1',
      taskId: 't1',
      card: { id: c.id, title: 'Add route', column: 'done', away: 'archived' },
      agent: 'builder',
      lastCommitAt: FACTS.lastCommitAt,
      places: ['merged_pr', 'origin', 'in_base', 'later_branch'],
      status: 'safe',
      reason: 'Card done, pull request merged',
    });
  });

  it('shows a branch with no card, and a card that is not away, without those fields', () => {
    expect(branchView(FACTS, [], 'main')).toEqual({
      name: 'task/t1',
      taskId: 't1',
      lastCommitAt: FACTS.lastCommitAt,
      places: [],
      status: 'check',
      reason: 'No card, and its commits are nowhere else',
    });
    expect(branchView(FACTS, [card()], 'main').card).not.toHaveProperty('away');
  });
});

describe('checkDeletion', () => {
  const views = [
    branchView({ ...FACTS, name: 'task/safe', ahead: 0 }, [], 'main'),
    branchView({ ...FACTS, name: 'task/check' }, [], 'main'),
    branchView({ ...FACTS, name: 'task/keep', checkedOut: true }, [], 'main'),
  ];

  it('lets safe branches go, and check-first ones only when confirmed', () => {
    expect(() => {
      checkDeletion(['task/safe'], views, false);
    }).not.toThrow();
    expect(() => {
      checkDeletion(['task/safe', 'task/check'], views, true);
    }).not.toThrow();
    expect(() => {
      checkDeletion(['task/safe', 'task/check'], views, false);
    }).toThrow('task/check needs a confirm before it is deleted: No card, and its commits are nowhere else');
  });

  it('only ever takes task branches', () => {
    expect(TASK_BRANCH_PREFIX).toBe('task/');
  });

  it('refuses kept branches even when confirmed, other branches, missing ones and an empty request', () => {
    expect(() => {
      checkDeletion(['task/keep'], views, true);
    }).toThrow('task/keep is kept: A worktree has it checked out');
    expect(() => {
      checkDeletion(['main'], views, true);
    }).toThrow('Only task branches can be deleted, not main');
    expect(() => {
      checkDeletion(['task/gone'], views, true);
    }).toThrow('There is no branch task/gone');
    expect(() => {
      checkDeletion([], views, true);
    }).toThrow('Pick at least one branch to delete');
  });
});

describe('branchesDeleted', () => {
  const { project } = createProject({ name: 'shop', description: '', folder: '/code/shop' }, context());

  it('records each deleted branch with its tip under the project, which stays as it was', () => {
    const deleted = [{ name: 'task/t1', sha: FACTS.sha }];
    const change = branchesDeleted(project, deleted, context());
    expect(change.project).toBe(project);
    expect(change.event).toEqual({
      id: 'id-1',
      type: 'project.branches_deleted',
      at: context().at,
      projectId: project.id,
      actor: { kind: 'user' },
      branches: deleted,
    });
  });

  it('records nothing when no branch was deleted', () => {
    expect(() => branchesDeleted(project, [], context())).toThrow('No branch was deleted');
  });
});
