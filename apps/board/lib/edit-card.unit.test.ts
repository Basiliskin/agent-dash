import { describe, expect, it } from 'vitest';
import { canEdit, canSaveEdit, editRefusal } from './edit-card';

const issue = { number: 7, url: 'https://github.com/o/r/issues/7' };

describe('editRefusal', () => {
  it('lets a Backlog or Ready card be edited', () => {
    expect(editRefusal({ column: 'backlog' })).toBeUndefined();
    expect(editRefusal({ column: 'ready' })).toBeUndefined();
    expect(canEdit({ column: 'ready' })).toBe(true);
  });

  it('refuses a card that has started', () => {
    expect(editRefusal({ column: 'running' })).toBe('Only a card in Backlog or Ready can be edited');
    expect(canEdit({ column: 'done' })).toBe(false);
  });

  it('refuses an issue card, which follows its issue', () => {
    expect(editRefusal({ column: 'backlog', issue })).toBe(
      'This card follows its GitHub issue: edit the issue instead',
    );
    expect(canEdit({ column: 'backlog', issue })).toBe(false);
  });
});

describe('canSaveEdit', () => {
  const card = { title: 'T', goal: 'G' };

  it('saves a changed title or goal', () => {
    expect(canSaveEdit(card, 'T2', 'G')).toBe(true);
    expect(canSaveEdit(card, 'T', 'G2')).toBe(true);
  });

  it('does not save an empty title or goal, or a draft that changes nothing once trimmed', () => {
    expect(canSaveEdit(card, ' ', 'G2')).toBe(false);
    expect(canSaveEdit(card, 'T2', '')).toBe(false);
    expect(canSaveEdit(card, ' T ', 'G\n')).toBe(false);
  });
});
