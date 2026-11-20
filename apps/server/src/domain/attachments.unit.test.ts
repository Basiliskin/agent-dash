import { describe, expect, it } from 'vitest';
import type { Attachment } from '@agent-board/events';
import {
  MAX_ATTACHMENTS,
  MAX_ATTACHMENT_BYTES,
  attach,
  attachmentFileName,
  attachmentLines,
  attachmentPaths,
  goalAttachments,
  isImage,
  placeholder,
} from './attachments.js';
import { createCard, moveCardToReady } from './card.js';
import { finishTask } from './chain.js';
import { editCard } from './edit-card.js';
import { passCheckpoint, stopAtCheckpoint } from './checkpoint.js';
import { RULES, backlogCard, checkpointCard, context, laterContext, reviewCard, runningCard } from './fixtures.test.js';
import { answerQuestions } from './questions.js';
import { rejectCard } from './review.js';

const SHOT: Attachment = { number: 1, name: 'shot.png', mediaType: 'image/png', size: 2048 };
const LOG: Attachment = { number: 2, name: 'server.log', mediaType: 'text/plain', size: 300 };
const canChangeFiles = () => true;
const ASK = '## Questions\n1. Slim sidebar?\n   Recommended: No';
const TASKS = [{ agent: 'builder', title: 'Fix' }];

function created(attachments: readonly Attachment[]) {
  const change = createCard(
    { title: 'Fix', goal: 'G', work: { kind: 'repo', repoPath: '/repo' }, tasks: TASKS },
    context(),
  );
  return attach(change, attachments);
}

describe('attach', () => {
  it('puts a goal’s files on the card, with no task, and on its card.created event', () => {
    const change = created([SHOT, LOG]);
    expect(change.card.attachments).toEqual([SHOT, LOG]);
    expect(change.events[0]).toMatchObject({ type: 'card.created', attachments: [SHOT, LOG] });
  });

  it('puts an edit’s files on the goal, with no task, numbered after the card’s, and on its card.edited event', () => {
    const card = { ...created([SHOT]).card };
    const next = { ...LOG, number: 2 };
    const { card: after, events } = attach(editCard(card, { title: 'Fix', goal: 'G [file 2]' }, laterContext()), [
      next,
    ]);
    expect(after.attachments).toEqual([SHOT, next]);
    expect(goalAttachments(after)).toEqual([SHOT, next]);
    expect(events[0]).toMatchObject({ type: 'card.edited', attachments: [next] });
  });

  it('gives a send-back’s files to the task the comment goes back to, numbered after the goal’s', () => {
    const card = { ...reviewCard(), attachments: [SHOT] };
    const rejection = rejectCard(card, 'Still off, see [image 2]', laterContext(), canChangeFiles);
    const next = { ...SHOT, number: 2 };
    const { card: after, events } = attach(rejection, [next]);
    const taskId = String(card.tasks[0]?.id);
    expect(after.attachments).toEqual([SHOT, { ...next, taskId }]);
    expect(events[0]).toMatchObject({ type: 'card.rejected', attachments: [next] });
    expect(events[1]).not.toHaveProperty('attachments');
  });

  it('gives answers’ files to the task that asked', () => {
    const { card } = finishTask(runningCard(), { kind: 'succeeded', resultText: ASK }, laterContext(), RULES);
    const answering = answerQuestions(card, ['Yes'], laterContext());
    const { card: after, events } = attach(answering, [SHOT]);
    expect(after.attachments).toEqual([{ ...SHOT, taskId: answering.task.id }]);
    expect(events[0]).toMatchObject({ type: 'card.questions_answered', attachments: [SHOT] });
  });

  it('gives a checkpoint note’s files to the checkpoint task, which keeps them with the note', () => {
    const card = checkpointCard();
    const workspace = { sessionId: 's', worktreePath: '/wt', branch: 'task/n' };
    const passing = passCheckpoint(card, { note: 'See [image 1]' }, workspace, laterContext());
    const { card: after, events } = attach(passing, [SHOT]);
    const checkpoint = after.tasks[0];
    expect(after.attachments).toEqual([{ ...SHOT, taskId: checkpoint?.id }]);
    expect(checkpoint?.checkpointPassed).toEqual({ note: 'See [image 1]', attachments: [SHOT] });
    expect(after.tasks[1]?.checkpointPassed).toBeUndefined();
    expect(events.find((e) => e.type === 'card.checkpoint_passed')).toMatchObject({ attachments: [SHOT] });

    const stopping = attach(stopAtCheckpoint(card, { note: 'No, see [file 2]' }, laterContext()), [LOG]);
    expect(stopping.card.tasks[0]?.checkpointPassed?.attachments).toEqual([LOG]);
    expect(stopping.events[0]).toMatchObject({ type: 'card.stopped_at_checkpoint', attachments: [LOG] });
  });

  it('changes nothing without files', () => {
    const change = moveCardToReady(backlogCard(), context());
    expect(attach(change, [])).toBe(change);
  });

  it('refuses files on a change whose message cannot carry them', () => {
    expect(() => attach(moveCardToReady(backlogCard(), context()), [SHOT])).toThrow('only with a goal');
  });

  it('refuses more files than one message takes', () => {
    const many = Array.from({ length: MAX_ATTACHMENTS + 1 }, (_, i) => ({ ...LOG, number: i + 1 }));
    expect(() => created(many)).toThrow(`At most ${String(MAX_ATTACHMENTS)} files`);
    expect(() => created(many.slice(0, MAX_ATTACHMENTS))).not.toThrow();
  });

  it('refuses a file over 10 MB, and one without a name', () => {
    expect(() => created([{ ...SHOT, size: MAX_ATTACHMENT_BYTES + 1 }])).toThrow('shot.png is over 10 MB');
    expect(() => created([{ ...SHOT, size: MAX_ATTACHMENT_BYTES }])).not.toThrow();
    expect(() => created([{ ...SHOT, name: ' ' }])).toThrow('needs a name');
  });

  it('refuses a number already used, repeated, at or below the last, or not a whole number', () => {
    const card = { ...reviewCard(), attachments: [{ ...SHOT, number: 3 }] };
    const rejection = rejectCard(card, 'Again', laterContext(), canChangeFiles);
    expect(() => attach(rejection, [{ ...LOG, number: 3 }])).toThrow('cannot be number 3');
    expect(() => attach(rejection, [{ ...LOG, number: 2 }])).toThrow('cannot be number 2');
    expect(() => created([SHOT, { ...LOG, number: 1 }])).toThrow('cannot be number 1');
    expect(() => created([{ ...SHOT, number: 1.5 }])).toThrow('cannot be number 1.5');
    expect(() => created([{ ...SHOT, number: 0 }])).toThrow('cannot be number 0');
    // A gap is fine: the user removed a file before sending.
    expect(attach(rejection, [{ ...LOG, number: 5 }]).card.attachments).toHaveLength(2);
  });
});

describe('placeholder', () => {
  it('names a picture an image and anything else a file', () => {
    expect(placeholder(SHOT)).toBe('[image 1]');
    expect(placeholder(LOG)).toBe('[file 2]');
    expect(isImage(SHOT)).toBe(true);
    expect(isImage(LOG)).toBe(false);
  });
});

describe('attachmentFileName', () => {
  it('starts with the number and keeps only safe characters of the name', () => {
    expect(attachmentFileName(SHOT)).toBe('1-shot.png');
    expect(attachmentFileName({ number: 4, name: '../../etc/pass wd' })).toBe('4-..-..-etc-pass-wd');
    expect(attachmentFileName({ number: 5, name: `${'a'.repeat(100)}.png` })).toHaveLength(82);
  });
});

describe('goalAttachments', () => {
  it('lists only the files that came with the goal', () => {
    const card = { ...backlogCard(), attachments: [SHOT, { ...LOG, taskId: 't1' }] };
    expect(goalAttachments(card)).toEqual([SHOT]);
    expect(goalAttachments(backlogCard())).toEqual([]);
  });
});

describe('attachmentPaths', () => {
  it('gives each file’s label, name and path', () => {
    expect(attachmentPaths([SHOT], '/a')).toEqual(['[image 1] shot.png: /a/1-shot.png']);
  });
});

describe('attachmentLines', () => {
  it('lists each file by its label and path, for the agent to open', () => {
    const lines = attachmentLines([SHOT, LOG], '/data/attachments/c1');
    expect(lines[0]).toBe('# Attachments');
    expect(lines).toContain('[image 1] shot.png: /data/attachments/c1/1-shot.png');
    expect(lines).toContain('[file 2] server.log: /data/attachments/c1/2-server.log');
    expect(lines.join('\n')).toContain('Read');
  });

  it('is empty without files', () => {
    expect(attachmentLines([], '/data')).toEqual([]);
  });
});
