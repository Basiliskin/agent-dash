import { describe, expect, it } from 'vitest';
import type { EditedChainStep } from '@agent-board/events';
import { archiveCard } from './archive.js';
import type { Card, Task } from './card.js';
import { chainEditRefusal, editChain } from './edit-chain.js';
import {
  BUILD,
  PROTOTYPE,
  backlogCard,
  checkpointCard,
  finishedChain,
  laterContext,
  reviewCard,
  runningCard,
} from './fixtures.test.js';

/** The card's tasks as the Edit form sends them back unchanged. */
function steps(card: Card): EditedChainStep[] {
  return card.tasks.map((t) => ({
    taskId: t.id,
    agent: t.agent,
    title: t.title,
    ...(t.checkpoint === undefined ? {} : { checkpoint: t.checkpoint }),
  }));
}

/** The card's task at `index`, as the Edit form sends it back. */
function step(card: Card, index: number): EditedChainStep {
  const found = steps(card)[index];
  if (!found) throw new Error(`no task ${String(index)}`);
  return found;
}

function task(card: Card, index: number): Task {
  const found = card.tasks[index];
  if (!found) throw new Error(`no task ${String(index)}`);
  return found;
}

describe('editChain', () => {
  it('reorders a queued card’s tasks, retitles one and records the waiting chain', () => {
    const card = backlogCard(BUILD);
    const build = step(card, 0);
    const review = step(card, 1);
    const ctx = laterContext();
    const change = editChain(card, [{ ...review, title: 'Review first' }, build], ctx);
    expect(change?.card.tasks).toEqual([{ ...task(card, 1), title: 'Review first' }, task(card, 0)]);
    expect(change?.events).toEqual([
      {
        id: 'later-1',
        type: 'card.chain_edited',
        at: ctx.at,
        cardId: card.id,
        actor: { kind: 'user' },
        tasks: [
          { taskId: task(card, 1).id, agent: 'reviewer', title: 'Review first' },
          { taskId: task(card, 0).id, agent: 'builder', title: 'Build it' },
        ],
        addedTaskIds: [],
        removedTaskIds: [],
      },
    ]);
  });

  it('adds a task, removes one and makes a task given another agent a new one', () => {
    const card = backlogCard(BUILD);
    const build = step(card, 0);
    const change = editChain(
      card,
      [
        { agent: 'investigator', title: '  Look first ' },
        { ...build, agent: 'planner', title: 'Plan it' },
      ],
      laterContext(),
    );
    expect(change?.card.tasks).toEqual([
      { id: 'later-1', agent: 'investigator', title: 'Look first', status: 'pending' },
      { id: 'later-2', agent: 'planner', title: 'Plan it', status: 'pending' },
    ]);
    expect(change?.events[0]).toMatchObject({
      addedTaskIds: ['later-1', 'later-2'],
      removedTaskIds: [task(card, 0).id, task(card, 1).id],
    });
  });

  it('cancels a removed task that ran before a send-back, keeping it on the card, and deletes one that never ran', () => {
    const card = runningCard(PROTOTYPE);
    const running = step(card, 0);
    const ran: Task = { ...task(card, 1), branch: 'task/ran' };
    const fresh = task(card, 2);
    const sentBack: Card = { ...card, tasks: [task(card, 0), ran, fresh] };
    const change = editChain(sentBack, [running, { agent: 'checker', title: 'Check it' }], laterContext());
    expect(change?.card.tasks.map((t) => [t.agent, t.status])).toEqual([
      [task(card, 0).agent, 'running'],
      [ran.agent, 'cancelled'],
      ['checker', 'pending'],
    ]);
    expect(change?.card.tasks[1]).toEqual({ ...ran, status: 'cancelled' });
    expect(change?.events[0]).toMatchObject({ removedTaskIds: [ran.id, fresh.id] });
  });

  it('switches a stop on and off, keeping how a kept stop continues', () => {
    const card = backlogCard([{ ...task(backlogCard(PROTOTYPE), 0), checkpoint: 'continue' }, ...BUILD]);
    const proto = step(card, 0);
    const build = step(card, 1);
    const review = step(card, 2);
    const plain = { ...proto };
    delete plain.checkpoint;
    const change = editChain(card, [plain, { ...build, checkpoint: 'fresh' }, review], laterContext());
    expect(change?.card.tasks.map((t) => t.checkpoint)).toEqual([undefined, 'fresh', undefined]);
    expect(change?.card.tasks[0]).not.toHaveProperty('checkpoint');
    const kept = editChain(card, [proto, build], laterContext());
    expect(kept?.card.tasks[0]?.checkpoint).toBe('continue');
  });

  it('is nothing when the chain is already like this, with titles trimmed', () => {
    const card = backlogCard(BUILD);
    const same = steps(card).map((s) => ({ ...s, title: ` ${s.title} ` }));
    expect(editChain(card, same, laterContext())).toBeUndefined();
  });

  it('changes only the waiting tasks of a running card, which run after the started ones', () => {
    const card = runningCard(PROTOTYPE);
    const running = step(card, 0);
    const build = step(card, 1);
    const review = step(card, 2);
    const change = editChain(card, [running, review, build], laterContext());
    expect(change?.card.tasks).toEqual([task(card, 0), task(card, 2), task(card, 1)]);
    expect(change?.events[0]).toMatchObject({ tasks: [{ agent: 'reviewer' }, { agent: 'builder' }] });
  });

  it('changes the tasks after a checkpoint the card stopped at', () => {
    const card = checkpointCard();
    const proto = step(card, 0);
    const review = step(card, 2);
    const change = editChain(card, [proto, review], laterContext());
    expect(change?.card.tasks.map((t) => t.status)).toEqual(['done', 'pending']);
  });

  it('is refused when a started task moved, or one started since the form opened', () => {
    const card = runningCard(BUILD);
    const running = step(card, 0);
    const review = step(card, 1);
    expect(() => editChain(card, [review, running], laterContext())).toThrow('moved on since you opened Edit');
    expect(() => editChain(card, [review], laterContext())).toThrow('moved on since you opened Edit');
  });

  it('is refused when the next task started after its stop or title was changed in the form', () => {
    const card = runningCard([...BUILD, { agent: 'checker', title: 'Check it' }]);
    const form = steps(card);
    const withStop = [step(card, 0), { ...step(card, 1), checkpoint: 'fresh' as const }, step(card, 2)];
    const retitled = [step(card, 0), { ...step(card, 1), title: 'Review it closely' }, step(card, 2)];
    const movedOn: Card = {
      ...card,
      tasks: [{ ...task(card, 0), status: 'done' }, { ...task(card, 1), status: 'running' }, task(card, 2)],
    };
    expect(() => editChain(movedOn, withStop, laterContext())).toThrow('The card has moved on since you opened Edit');
    expect(() => editChain(movedOn, retitled, laterContext())).toThrow('The card has moved on since you opened Edit');
    expect(editChain(movedOn, form, laterContext())).toBeUndefined();
  });

  it('is refused when a step names a task that is not waiting, or a task twice', () => {
    const card = backlogCard(BUILD);
    const build = step(card, 0);
    expect(() => editChain(card, [build, build], laterContext())).toThrow('moved on');
    expect(() => editChain(card, [{ ...build, taskId: 'gone' }], laterContext())).toThrow('moved on');
  });

  it('keeps at least one waiting task, and no stop on the last one', () => {
    const card = runningCard(BUILD);
    const running = step(card, 0);
    const review = step(card, 1);
    expect(() => editChain(card, [running], laterContext())).toThrow('at least one task that has not started');
    expect(() => editChain(card, [running, { ...review, checkpoint: 'fresh' }], laterContext())).toThrow(
      'The last task cannot be a checkpoint',
    );
    expect(() => editChain(card, [running, { ...review, title: ' ' }], laterContext())).toThrow('needs a title');
  });

  it('is refused on a card it cannot edit', () => {
    const done = finishedChain();
    expect(() => editChain(done, steps(done), laterContext())).toThrow('no tasks left to start');
  });
});

describe('chainEditRefusal', () => {
  it('allows a card with a waiting task, queued, running or waiting for review', () => {
    expect(chainEditRefusal(backlogCard())).toBeUndefined();
    expect(chainEditRefusal(runningCard(BUILD))).toBeUndefined();
    expect(chainEditRefusal(checkpointCard())).toBeUndefined();
  });

  it('refuses a Done card, an archived one, one with no task left, or one with plan edits waiting', () => {
    const done = { ...backlogCard(), column: 'done' as const };
    expect(chainEditRefusal(done)).toBe('This card is done, so its chain can no longer change');
    const archived = archiveCard(done, laterContext()).card;
    expect(chainEditRefusal(archived)).toBe('This card cannot be edited: it is archived');
    expect(chainEditRefusal(reviewCard())).toBe('The card has no tasks left to start');
    const proposing: Card = { ...checkpointCard(), proposal: { taskId: 't', agent: 'builder', edits: [] } };
    expect(chainEditRefusal(proposing)).toContain('plan edits wait for you');
  });
});
