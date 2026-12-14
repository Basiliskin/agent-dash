import { describe, expect, it } from 'vitest';
import type { PlanEdit } from '@agent-board/events';
import { withoutProposal, type Card, type Task } from './card.js';
import type { WrittenEdit } from './plan-edits.js';
import {
  applyProposal,
  CHECK_AGAIN_REASON,
  checksAgain,
  describePlanEdit,
  proposedChain,
  requireProposal,
  resolvePlanEdits,
} from './plan.js';
import { context } from './fixtures.test.js';

const task = (id: string, status: Task['status'], agent = 'builder'): Task => ({ id, agent, title: `T${id}`, status });

/** A chain whose first task is done, second is running, and the last three are pending. */
function card(edits: readonly PlanEdit[] = []): Card {
  return {
    id: 'c',
    title: 'Card',
    goal: 'g',
    work: { kind: 'repo', repoPath: '/r' },
    column: 'needs_review',
    tasks: [
      task('a', 'done'),
      task('b', 'running'),
      task('c1', 'pending'),
      task('d', 'pending'),
      task('e', 'pending', 'reviewer'),
    ],
    proposal: {
      taskId: 'b',
      agent: 'builder',
      edits: edits.map((edit, i) => ({ eventId: `e${String(i)}`, edit, reason: 'r' })),
    },
  };
}

function resolve(edits: WrittenEdit[]): ReturnType<typeof resolvePlanEdits> {
  let n = 0;
  return resolvePlanEdits(card(), edits, {
    proposer: 'b',
    isAgent: (name) => name !== 'ghost',
    nextId: () => `new-${String(++n)}`,
  });
}

describe('resolvePlanEdits', () => {
  it('names tasks by id and gives new tasks ids', () => {
    expect(
      resolve([
        { kind: 'add', task: { agent: 'builder', title: 'X' }, after: 2, reason: 'r' },
        { kind: 'add', task: { agent: 'builder', title: 'Y' }, reason: 'r' },
        { kind: 'split', position: 3, into: [{ agent: 'builder', title: 'P' }], reason: 'r' },
        { kind: 'reorder', order: [5, 4], reason: 'r' },
        { kind: 'cancel', position: 4, reason: 'r' },
      ]),
    ).toEqual({
      ok: true,
      edits: [
        { kind: 'add_task', task: { agent: 'builder', title: 'X' }, newTaskId: 'new-1', after: 'b' },
        { kind: 'add_task', task: { agent: 'builder', title: 'Y' }, newTaskId: 'new-2' },
        { kind: 'split_task', taskId: 'c1', into: [{ task: { agent: 'builder', title: 'P' }, newTaskId: 'new-3' }] },
        { kind: 'reorder', order: ['e', 'd'] },
        { kind: 'cancel_task', taskId: 'd' },
      ],
    });
  });

  it('refuses to cancel or split one of the project’s review steps, and lets it be moved', () => {
    const stepped = {
      ...card(),
      tasks: card().tasks.map((t) => (t.id === 'e' ? { ...t, projectStep: true as const } : t)),
    };
    const ctx = { proposer: 'b', isAgent: () => true, nextId: () => 'n' };
    const refusal = "Task 5 is one of the project's review steps: it cannot be cancelled or split";
    expect(resolvePlanEdits(stepped, [{ kind: 'cancel', position: 5, reason: 'r' }], ctx)).toEqual({
      ok: false,
      message: refusal,
    });
    expect(
      resolvePlanEdits(
        stepped,
        [{ kind: 'split', position: 5, into: [{ agent: 'builder', title: 'P' }], reason: 'r' }],
        ctx,
      ),
    ).toEqual({ ok: false, message: refusal });
    expect(resolvePlanEdits(stepped, [{ kind: 'reorder', order: [5, 4], reason: 'r' }], ctx)).toMatchObject({
      ok: true,
    });
  });

  it('makes a new task a checkpoint when its agent stops by default', () => {
    let n = 0;
    const result = resolvePlanEdits(
      card(),
      [
        { kind: 'add', task: { agent: 'prototyper', title: 'X' }, after: 2, reason: 'r' },
        { kind: 'add', task: { agent: 'builder', title: 'Y' }, reason: 'r' },
        {
          kind: 'split',
          position: 3,
          into: [
            { agent: 'prototyper', title: 'P' },
            { agent: 'builder', title: 'Q' },
          ],
          reason: 'r',
        },
      ],
      {
        proposer: 'b',
        isAgent: () => true,
        checkpointOf: (agent) => (agent === 'prototyper' ? 'fresh' : undefined),
        nextId: () => `new-${String(++n)}`,
      },
    );
    expect(result).toEqual({
      ok: true,
      edits: [
        {
          kind: 'add_task',
          task: { agent: 'prototyper', title: 'X', checkpoint: 'fresh' },
          newTaskId: 'new-1',
          after: 'b',
        },
        { kind: 'add_task', task: { agent: 'builder', title: 'Y' }, newTaskId: 'new-2' },
        {
          kind: 'split_task',
          taskId: 'c1',
          into: [
            { task: { agent: 'prototyper', title: 'P', checkpoint: 'fresh' }, newTaskId: 'new-3' },
            { task: { agent: 'builder', title: 'Q' }, newTaskId: 'new-4' },
          ],
        },
      ],
    });
  });

  it.each<[WrittenEdit, string]>([
    [{ kind: 'cancel', position: 1, reason: 'r' }, 'Task 1 has already started'],
    [
      { kind: 'cancel', position: 9, reason: 'r' },
      'The chain has no task 9: number tasks as the chain was before your edits',
    ],
    [{ kind: 'add', task: { agent: 'ghost', title: 'X' }, reason: 'r' }, 'There is no agent "ghost"'],
    [{ kind: 'split', position: 3, into: [{ agent: 'ghost', title: 'X' }], reason: 'r' }, 'There is no agent "ghost"'],
    [
      { kind: 'add', task: { agent: 'builder', title: 'X' }, after: 1, reason: 'r' },
      'can only be added after this task',
    ],
    [{ kind: 'reorder', order: [3, 3], reason: 'r' }, 'names a task twice'],
  ])('refuses %o', (edit, message) => {
    const result = resolve([edit]);
    expect(result.ok).toBe(false);
    expect(result).toMatchObject({ message: expect.stringContaining(message) as unknown });
  });

  it('lets errors that are not rule breaks through', () => {
    expect(() =>
      resolvePlanEdits(card(), [{ kind: 'add', task: { agent: 'x', title: 'X' }, reason: 'r' }], {
        proposer: 'b',
        isAgent: () => {
          throw new Error('disk');
        },
        nextId: () => 'n',
      }),
    ).toThrow('disk');
  });
});

describe('proposedChain and applyProposal', () => {
  const edits: PlanEdit[] = [
    { kind: 'add_task', task: { agent: 'builder', title: 'X' }, newTaskId: 'x', after: 'b' },
    { kind: 'add_task', task: { agent: 'planner', title: 'Z' }, newTaskId: 'z', after: 'gone' },
    { kind: 'split_task', taskId: 'c1', into: [{ task: { agent: 'builder', title: 'P' }, newTaskId: 'p' }] },
    { kind: 'reorder', order: ['e', 'd', 'missing'] },
    { kind: 'cancel_task', taskId: 'e' },
  ];

  it('applies the edits in order', () => {
    expect(proposedChain(card(edits)).map((t) => `${t.id}:${t.status}`)).toEqual([
      'a:done',
      'b:running',
      'x:pending',
      'c1:cancelled',
      'p:pending',
      'e:cancelled',
      'd:pending',
      'z:pending',
    ]);
  });

  it('keeps tasks added after the same one in the order they were written', () => {
    const adds: PlanEdit[] = [
      { kind: 'add_task', task: { agent: 'builder', title: 'Fix' }, newTaskId: 'f', after: 'e' },
      { kind: 'add_task', task: { agent: 'reviewer', title: 'Check' }, newTaskId: 'g', after: 'e' },
      { kind: 'add_task', task: { agent: 'builder', title: 'Then' }, newTaskId: 'h', after: 'b' },
    ];
    expect(proposedChain(card(adds)).map((t) => t.id)).toEqual(['a', 'b', 'h', 'c1', 'd', 'e', 'f', 'g']);
  });

  it('records each task an edit cancelled, pointing at the edit', () => {
    const { events } = applyProposal(card(edits), context());
    expect(events).toMatchObject([
      {
        type: 'task.cancelled',
        taskId: 'c1',
        agent: 'builder',
        from: 'pending',
        to: 'cancelled',
        planEditEventId: 'e2',
        actor: { kind: 'user' },
      },
      { type: 'task.cancelled', taskId: 'e', agent: 'reviewer', planEditEventId: 'e4' },
    ]);
  });

  it('names an unknown task without an agent', () => {
    const { events } = applyProposal(card([{ kind: 'cancel_task', taskId: 'nope' }]), context());
    expect(events[0]).toMatchObject({ agent: '' });
  });

  it('refuses a card without a proposal', () => {
    expect(() => requireProposal(withoutProposal(card()))).toThrow('has no plan edits to approve');
  });
});

describe('describePlanEdit', () => {
  it('says each edit in words', () => {
    const c = card();
    expect(
      describePlanEdit(c, { kind: 'add_task', task: { agent: 'builder', title: 'X' }, newTaskId: 'x', after: 'b' }),
    ).toBe('Add builder: X, after task 2 (builder: Tb)');
    expect(describePlanEdit(c, { kind: 'add_task', task: { agent: 'builder', title: 'X' }, newTaskId: 'x' })).toBe(
      'Add builder: X, at the end',
    );
    expect(
      describePlanEdit(c, {
        kind: 'split_task',
        taskId: 'c1',
        into: [
          { task: { agent: 'builder', title: 'P' }, newTaskId: 'p' },
          { task: { agent: 'builder', title: 'Q' }, newTaskId: 'q' },
        ],
      }),
    ).toBe('Split task 3 (builder: Tc1) into builder: P; builder: Q');
    expect(describePlanEdit(c, { kind: 'reorder', order: ['e', 'd'] })).toBe(
      'Run task 5 (reviewer: Te), then task 4 (builder: Td)',
    );
    expect(describePlanEdit(c, { kind: 'cancel_task', taskId: 'gone' })).toBe('Cancel a task');
  });
});

describe('checksAgain', () => {
  const add = (agent: string, after?: string): PlanEdit => ({
    kind: 'add_task',
    task: { agent, title: 'New' },
    newTaskId: `n-${agent}`,
    ...(after ? { after } : {}),
  });
  /** builder done, reviewer and checker ran after it; only the builder changes files. */
  const checked: Card = {
    ...card(),
    tasks: [task('a', 'done'), task('r', 'done', 'reviewer'), task('k', 'running', 'checker')],
  };
  let n = 0;
  const rules = {
    changesFiles: (agent: string) => agent === 'builder',
    checkpointOf: (agent: string) => (agent === 'checker' ? ('continue' as const) : undefined),
    nextId: () => `again-${String(++n)}`,
  };

  it('runs every check after the last work again, in order, when new work lands behind them', () => {
    n = 0;
    expect(checksAgain(checked, [add('builder', 'k')], rules)).toEqual([
      { kind: 'add_task', task: { agent: 'reviewer', title: 'Tr' }, newTaskId: 'again-1' },
      { kind: 'add_task', task: { agent: 'checker', title: 'Tk', checkpoint: 'continue' }, newTaskId: 'again-2' },
    ]);
    expect(CHECK_AGAIN_REASON).toMatch(/checks again/);
  });

  it('runs a review step again as a review step, at its own strictness', () => {
    n = 0;
    const stepped: Card = {
      ...checked,
      tasks: [task('a', 'done'), { ...task('r', 'done', 'reviewer'), projectStep: true, strictness: 'strict' }],
    };
    expect(checksAgain(stepped, [add('builder', 'r')], rules)).toEqual([
      {
        kind: 'add_task',
        task: { agent: 'reviewer', title: 'Tr', projectStep: true, strictness: 'strict' },
        newTaskId: 'again-1',
      },
    ]);
  });

  it('adds nothing when the checks still follow the new work', () => {
    const ahead: Card = { ...checked, tasks: [task('a', 'running'), task('r', 'pending', 'reviewer')] };
    expect(checksAgain(ahead, [add('builder', 'a')], rules)).toEqual([]);
  });

  it('adds nothing when the edits add no work, or there are none', () => {
    expect(checksAgain(checked, [add('reviewer')], rules)).toEqual([]);
    expect(checksAgain(checked, [], rules)).toEqual([]);
  });

  it('adds nothing when the chain had no checks after its work, or no work at all', () => {
    const unchecked: Card = { ...checked, tasks: [task('a', 'running')] };
    expect(checksAgain(unchecked, [add('builder')], rules)).toEqual([]);
    const onlyChecks: Card = { ...checked, tasks: [task('r', 'running', 'reviewer')] };
    expect(checksAgain(onlyChecks, [add('builder')], rules)).toEqual([]);
  });

  it('skips cancelled tasks and general work', () => {
    const withCancelled: Card = {
      ...checked,
      tasks: [...checked.tasks, task('x', 'cancelled')],
    };
    expect(checksAgain(withCancelled, [add('builder')], rules)).toHaveLength(2);
    expect(checksAgain({ ...checked, work: { kind: 'general' } }, [add('builder')], rules)).toEqual([]);
  });
});
