import { describe, expect, it } from 'vitest';
import type { CardTileView } from '@agent-board/events';
import {
  autoHandles,
  autoMergeAnswer,
  autoMergeSwitchText,
  autoNote,
  autoSwitchText,
  showsAutoMergeSwitch,
  withAuto,
} from './auto';

const tile = { id: 'c1', title: 'T' } as CardTileView;
const NOW = new Date('2026-11-16T10:00:00.000Z');

describe('withAuto', () => {
  it('adds to each card what Auto does with it, and leaves cards Auto does not know as they are', () => {
    const other = { ...tile, id: 'c2' };
    const view = { on: true, cards: { c1: { on: false, own: false } } };
    expect(withAuto([tile, other], view)).toEqual([{ ...tile, auto: { on: false, own: false } }, other]);
    expect(withAuto([tile], undefined)).toEqual([tile]);
  });
});

describe('autoHandles', () => {
  it('holds while Auto’s reply waits or Auto waits for something, not when it left the stop to you', () => {
    expect(autoHandles({ auto: { on: true, pending: { reply: 'Approve', dueAt: 'x' } } })).toBe(true);
    expect(autoHandles({ auto: { on: true, waiting: 'Waiting for the send-back draft' } })).toBe(true);
    expect(autoHandles({ auto: { on: true, held: 'You pressed Undo' } })).toBe(false);
    expect(autoHandles({})).toBe(false);
  });
});

describe('autoNote', () => {
  it('counts down to Auto’s reply in whole seconds', () => {
    const pending = { on: true, pending: { reply: 'Approve', dueAt: '2026-11-16T10:00:03.200Z' } };
    expect(autoNote(pending, NOW)).toEqual({ kind: 'pending', text: 'Approve', seconds: 4 });
    const late = { on: true, pending: { reply: 'Approve', dueAt: '2026-11-16T09:59:58.000Z' } };
    expect(autoNote(late, NOW)).toMatchObject({ seconds: 0 });
    const early = { on: true, pending: { reply: 'Approve', dueAt: '2026-11-16T10:01:00.000Z' } };
    expect(autoNote(early, NOW)).toMatchObject({ seconds: 5 });
  });

  it('says what Auto waits for, or why the stop is yours while Auto is on', () => {
    expect(autoNote({ on: true, waiting: 'Waiting for the send-back draft' }, NOW)).toEqual({
      kind: 'waiting',
      text: 'Waiting for the send-back draft',
    });
    expect(autoNote({ on: true, held: 'You pressed Undo' }, NOW)).toEqual({ kind: 'held', text: 'You pressed Undo' });
    expect(autoNote({ on: false, held: 'Auto is off for this card' }, NOW)).toBeUndefined();
    expect(autoNote({ on: true }, NOW)).toBeUndefined();
    expect(autoNote({ on: false, autoMerge: true, mergeWaits: 'A check failed' }, NOW)).toEqual({
      kind: 'merge',
      text: 'A check failed',
    });
    expect(autoNote({ on: false, mergeStopped: 'GitHub did not merge it' }, NOW)).toEqual({
      kind: 'merge_stopped',
      text: 'GitHub did not merge it',
    });
    expect(autoNote(undefined, NOW)).toBeUndefined();
  });
});

describe('showsAutoMergeSwitch', () => {
  it('shows on repo work until its pull request is merged', () => {
    expect(showsAutoMergeSwitch({ work: 'repo' })).toBe(true);
    expect(showsAutoMergeSwitch({ work: 'repo', pullRequestMerged: true })).toBe(false);
    expect(showsAutoMergeSwitch({ work: 'general' })).toBe(false);
  });
});

describe('autoMergeSwitchText', () => {
  it('says whether Auto merge is on', () => {
    expect(autoMergeSwitchText({ autoMerge: true })).toBe('Auto merge on');
    expect(autoMergeSwitchText({})).toBe('Auto merge off');
  });
});

describe('autoSwitchText', () => {
  it('says whether Auto is on and whose setting that is', () => {
    expect(autoSwitchText({ on: true })).toBe('Auto on · follows Settings');
    expect(autoSwitchText({ on: false, own: false })).toBe('Auto off · this card only');
  });
});

describe('autoMergeAnswer', () => {
  it('changes when what Auto merge waits for, why it stopped, or the reply about to go changes, and only then', () => {
    const waits = autoMergeAnswer({ on: true, autoMerge: true, mergeWaits: 'Checks are still running' });
    expect(autoMergeAnswer({ on: false, autoMerge: true, mergeWaits: 'Checks are still running' })).toBe(waits);
    expect(autoMergeAnswer({ on: true, autoMerge: true, mergeWaits: 'A check failed' })).not.toBe(waits);
    const pending = autoMergeAnswer({ on: true, pending: { reply: 'Merge the pull request', dueAt: 'x' } });
    expect(pending).not.toBe(waits);
    expect(autoMergeAnswer({ on: true, mergeStopped: 'GitHub did not merge' })).not.toBe(pending);
    expect(autoMergeAnswer(undefined)).toBe(autoMergeAnswer({ on: true }));
  });
});
