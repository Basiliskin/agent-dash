import { describe, expect, it } from 'vitest';
import type { TaskView } from '@agent-board/events';
import { canEdit, canSaveEdit, textEditRefusal } from './edit-card';
import { chainDraft, removeAt } from './edit-chain';

const issue = { number: 7, url: 'https://github.com/o/r/issues/7' };
const waiting: TaskView[] = [{ id: 't1', agent: 'builder', title: 'Build', status: 'pending' }];
const done: TaskView[] = [{ id: 't1', agent: 'builder', title: 'Build', status: 'done' }];

describe('textEditRefusal', () => {
  it('lets a Backlog or Ready card’s title and goal change', () => {
    expect(textEditRefusal({ column: 'backlog' })).toBeUndefined();
    expect(textEditRefusal({ column: 'ready' })).toBeUndefined();
  });

  it('refuses a card that has started, and an issue card, which follows its issue', () => {
    expect(textEditRefusal({ column: 'running' })).toBe('Title and goal can change only before the card starts');
    expect(textEditRefusal({ column: 'backlog', issue })).toBe(
      'This card follows its GitHub issue: edit the issue to change its title and goal',
    );
    expect(textEditRefusal({ column: 'backlog', issue: { ...issue, key: 'SHOP-7' } })).toBe(
      'This card follows its Jira issue: edit the issue to change its title and goal',
    );
  });
});

describe('canEdit', () => {
  it('offers Edit while the title and goal or the waiting tasks can change', () => {
    expect(canEdit({ column: 'ready', tasks: waiting })).toBe(true);
    expect(canEdit({ column: 'running', tasks: waiting })).toBe(true);
    expect(canEdit({ column: 'backlog', issue, tasks: waiting })).toBe(true);
  });

  it('offers no Edit on a Done card, or one with no task left to start', () => {
    expect(canEdit({ column: 'done', tasks: waiting })).toBe(false);
    expect(canEdit({ column: 'needs_review', tasks: done })).toBe(false);
  });
});

describe('canSaveEdit', () => {
  const card = { title: 'T', goal: 'G', tasks: waiting };

  it('saves a changed title or goal', () => {
    expect(canSaveEdit(card, 'T2', 'G')).toBe(true);
    expect(canSaveEdit(card, 'T', 'G2')).toBe(true);
  });

  it('does not save an empty title or goal, or a draft that changes nothing once trimmed', () => {
    expect(canSaveEdit(card, ' ', 'G2')).toBe(false);
    expect(canSaveEdit(card, 'T2', '')).toBe(false);
    expect(canSaveEdit(card, ' T ', 'G\n')).toBe(false);
    expect(canSaveEdit(card, 'T', 'G', chainDraft(card))).toBe(false);
  });

  it('saves a changed chain, unless it keeps no task to start', () => {
    const steps = [...chainDraft(card), { key: 'new-2', agent: 'reviewer', title: 'Review' }];
    expect(canSaveEdit(card, 'T', 'G', steps)).toBe(true);
    expect(canSaveEdit(card, 'T2', 'G', removeAt(chainDraft(card), 0))).toBe(false);
  });
});
