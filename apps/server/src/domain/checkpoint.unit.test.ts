import { describe, expect, it } from 'vitest';
import type { Card } from './card.js';
import { baseBranch } from './chain.js';
import {
  atCheckpoint,
  checkpointNote,
  checkpointThen,
  finishedCheckpoint,
  passCheckpoint,
  stopAtCheckpoint,
  taskAfterCheckpoint,
  tryItCommand,
  wallIndex,
} from './checkpoint.js';
import {
  HANDOFF,
  PROTOTYPE,
  checkpointCard,
  finished,
  finishedChain,
  generalRunningCard,
  laterContext,
  runningCard,
} from './fixtures.test.js';

const NEXT = { sessionId: 's-next', worktreePath: '/wt/next', branch: 'task/next' };
const KEPT = { recordBranch: 'task/t', recordUrl: 'https://github.com/o/r/tree/task/t' };

function passed(card: Card = checkpointCard()): Card {
  return passCheckpoint(card, { note: '  Go with B  ', ...KEPT }, NEXT, laterContext()).card;
}

describe('atCheckpoint', () => {
  it('is the finished checkpoint task while tasks are left, and nothing once it is decided', () => {
    const card = checkpointCard();
    expect(card).toMatchObject({ column: 'needs_review' });
    expect(atCheckpoint(card)).toMatchObject({ title: 'Prototype it', status: 'done', checkpoint: 'fresh' });
    expect(atCheckpoint(passed(card))).toBeUndefined();
    expect(atCheckpoint(runningCard(PROTOTYPE))).toBeUndefined();
    expect(atCheckpoint(finishedChain())).toBeUndefined();
  });

  it('is nothing when the checkpoint failed, is the last task, or its plan edits leave nothing to run', () => {
    expect(atCheckpoint(checkpointCard(PROTOTYPE, 'no note'))).toBeUndefined();
    expect(atCheckpoint(checkpointCard([{ agent: 'builder', title: 'Only', checkpoint: 'fresh' }]))).toBeUndefined();
    const cancelling = checkpointCard(
      PROTOTYPE.slice(0, 2),
      `${HANDOFF}\n## Plan edits\n- cancel 2. Reason: the prototype is enough`,
    );
    expect(atCheckpoint(cancelling)).toBeUndefined();
  });
});

describe('finishedCheckpoint', () => {
  const cancellingAll = () =>
    checkpointCard(
      PROTOTYPE,
      `${HANDOFF}\n## Plan edits\n- cancel 2. Reason: no code here\n- cancel 3. Reason: nothing to review`,
    );

  it('is the checkpoint task when its plan edits cancel everything after it', () => {
    expect(finishedCheckpoint(cancellingAll())).toMatchObject({ title: 'Prototype it', status: 'done' });
  });

  it('is nothing when the card waits at the checkpoint, it was passed, or the card is not in Needs review', () => {
    expect(finishedCheckpoint(checkpointCard())).toBeUndefined();
    expect(finishedCheckpoint(passed())).toBeUndefined();
    expect(finishedCheckpoint(runningCard(PROTOTYPE))).toBeUndefined();
    expect(finishedCheckpoint({ ...cancellingAll(), column: 'done' })).toBeUndefined();
    expect(finishedCheckpoint(finishedChain())).toBeUndefined();
  });
});

describe('checkpointThen', () => {
  it('is what the template says for repo work, always continue for general work, and nothing elsewhere', () => {
    const card = checkpointCard();
    const [checkpoint, build] = card.tasks;
    if (!checkpoint || !build) throw new Error('no tasks');
    expect(checkpointThen(card, checkpoint)).toBe('fresh');
    expect(checkpointThen({ ...card, work: { kind: 'general' } }, checkpoint)).toBe('continue');
    expect(checkpointThen(card, build)).toBeUndefined();
  });
});

describe('passCheckpoint', () => {
  it('keeps the note and record on the checkpoint task and starts the next task in its workspace', () => {
    const before = checkpointCard();
    expect(taskAfterCheckpoint(before)).toMatchObject({ title: 'Build it' });
    const { card, events } = passCheckpoint(before, { note: '  Go with B  ', ...KEPT }, NEXT, laterContext());
    expect(card.column).toBe('running');
    expect(card.tasks.map((t) => `${t.title}:${t.status}`)).toEqual([
      'Prototype it:done',
      'Build it:running',
      'Review it:pending',
    ]);
    expect(card.tasks[0]?.checkpointPassed).toEqual({ note: 'Go with B', ...KEPT });
    expect(card.tasks[1]).toMatchObject(NEXT);
    expect(events).toMatchObject([
      {
        type: 'card.checkpoint_passed',
        from: 'needs_review',
        to: 'running',
        taskId: before.tasks[0]?.id,
        note: 'Go with B',
        ...KEPT,
        appliedPlanEditEventIds: [],
        nextTaskId: before.tasks[1]?.id,
      },
      { type: 'task.started', taskId: before.tasks[1]?.id },
    ]);
  });

  it('applies the plan edits the checkpoint proposed, and keeps no record for general work', () => {
    const general = finished(
      generalRunningCard(PROTOTYPE),
      `${HANDOFF}\n## Plan edits\n- add builder after 1: Write docs. Reason: x`,
    );
    expect(atCheckpoint(general)).toBeDefined();
    const { card, events } = passCheckpoint(general, { note: 'Fine' }, NEXT, laterContext());
    expect(card.proposal).toBeUndefined();
    expect(card.tasks.map((t) => t.title)).toEqual(['Prototype it', 'Write docs', 'Build it', 'Review it']);
    expect(card.tasks[0]?.checkpointPassed).toEqual({ note: 'Fine' });
    expect(events[0]).toMatchObject({ type: 'card.checkpoint_passed', appliedPlanEditEventIds: [expect.any(String)] });
  });

  it('refuses an empty note and a card that does not wait at a checkpoint', () => {
    expect(() => passCheckpoint(checkpointCard(), { note: ' ' }, NEXT, laterContext())).toThrow('needs a note');
    expect(() => passCheckpoint(finishedChain(), { note: 'x' }, NEXT, laterContext())).toThrow('does not wait at one');
    expect(checkpointNote(' x ')).toBe('x');
    expect(() => checkpointNote(undefined)).toThrow('needs a note');
  });
});

describe('stopAtCheckpoint', () => {
  it('keeps the note and record, cancels the tasks left and moves the card to Done', () => {
    const before = checkpointCard();
    const { card, events } = stopAtCheckpoint(before, { note: 'Not worth it', ...KEPT }, laterContext());
    expect(card.column).toBe('done');
    expect(card.tasks.map((t) => t.status)).toEqual(['done', 'cancelled', 'cancelled']);
    expect(card.tasks[0]?.checkpointPassed).toEqual({ note: 'Not worth it', ...KEPT });
    const [stop, ...cancels] = events;
    expect(stop).toMatchObject({ type: 'card.stopped_at_checkpoint', to: 'done', note: 'Not worth it', ...KEPT });
    expect(cancels).toMatchObject([
      { type: 'task.cancelled', taskId: before.tasks[1]?.id, stopEventId: stop?.id },
      { type: 'task.cancelled', taskId: before.tasks[2]?.id, stopEventId: stop?.id },
    ]);
    expect(() => stopAtCheckpoint(finishedChain(), { note: 'x' }, laterContext())).toThrow('Cannot stop at');
  });
});

describe('after a checkpoint', () => {
  it('starts the next task from the default branch when fresh, and from the checkpoint’s branch when continuing', () => {
    const fresh = passed();
    const build = fresh.tasks[1];
    if (!build) throw new Error('no task');
    expect(baseBranch(fresh, build)).toBeUndefined();
    const continuing = passed(
      checkpointCard(PROTOTYPE.map((t, i) => (i === 0 ? { ...t, checkpoint: 'continue' } : t))),
    );
    const next = continuing.tasks[1];
    if (!next) throw new Error('no task');
    expect(baseBranch(continuing, next)).toBe('task/t');
  });

  it('puts the wall at the last passed checkpoint', () => {
    expect(wallIndex(checkpointCard())).toBe(-1);
    expect(wallIndex(passed())).toBe(0);
  });
});

describe('tryItCommand', () => {
  const note = (done: string) => ({ done, found: '', left: '', risks: '' });

  it('reads the command from the Try it line of the handoff note, however it is marked up', () => {
    expect(tryItCommand(note('Built a demo.\nTry it: `open demo.html`'))).toBe('open demo.html');
    expect(tryItCommand(note('- **Try it:** ` npm run demo `'))).toBe('npm run demo');
  });

  it('is nothing without a note, a Try it line, or a command in it', () => {
    expect(tryItCommand(undefined)).toBeUndefined();
    expect(tryItCommand(note('Run `open demo.html`'))).toBeUndefined();
    expect(tryItCommand(note('Try it: ` `'))).toBeUndefined();
  });
});
