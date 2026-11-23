import { describe, expect, it } from 'vitest';
import type { CardSummaryView, PullRequestView } from '@agent-board/events';
import { canUpdate, mergeBlocked, pullRequestLine, shouldAskAgain, updateLabel, updateMessage } from './pull-request';

const pr = (fields: Partial<PullRequestView> = {}): PullRequestView => ({
  url: 'https://github.com/o/r/pull/1',
  state: 'open',
  mergeable: 'clean',
  base: 'main',
  checks: 'passing',
  ...fields,
});

describe('pullRequestLine', () => {
  it('says whether GitHub can merge it, and what to do when it cannot', () => {
    expect(pullRequestLine(undefined)).toEqual({ text: 'Checking the pull request on GitHub…', tone: 'quiet' });
    expect(pullRequestLine(pr())).toEqual({ text: 'Merges cleanly into main', tone: 'ok' });
    expect(pullRequestLine(pr({ mergeable: 'conflicts' }))).toEqual({
      text: 'Conflicts with main: update it from main before merging',
      tone: 'bad',
    });
    expect(pullRequestLine(pr({ mergeable: 'unknown' })).tone).toBe('quiet');
    expect(pullRequestLine(pr({ state: 'merged' })).text).toContain('Merged on GitHub');
    expect(pullRequestLine(pr({ state: 'closed' })).tone).toBe('bad');
  });

  it('says so when it merges cleanly but a check failed or is still running', () => {
    expect(pullRequestLine(pr({ checks: 'failing' }))).toEqual({
      text: 'Merges cleanly into main, but a check failed',
      tone: 'bad',
    });
    expect(pullRequestLine(pr({ checks: 'pending' }))).toEqual({
      text: 'Merges cleanly into main; checks are still running',
      tone: 'quiet',
    });
  });
});

describe('mergeBlocked and canUpdate', () => {
  it('blocks merging on conflicts or a closed pull request, and updating once it is merged or closed', () => {
    expect(mergeBlocked(pr())).toBe(false);
    expect(mergeBlocked(undefined)).toBe(false);
    expect(mergeBlocked(pr({ mergeable: 'conflicts' }))).toBe(true);
    expect(mergeBlocked(pr({ state: 'closed' }))).toBe(true);
    expect(canUpdate(pr({ mergeable: 'conflicts' }))).toBe(true);
    expect(canUpdate(undefined)).toBe(true);
    expect(canUpdate(pr({ state: 'merged' }))).toBe(false);
    expect(canUpdate(pr({ state: 'closed' }))).toBe(false);
  });
});

describe('updateLabel and updateMessage', () => {
  it('names the base, and says what updating did', () => {
    expect(updateLabel(pr({ base: 'develop' }))).toBe('Update from develop');
    expect(updateLabel(undefined)).toBe('Update from main');
    const card: CardSummaryView = { id: 'c', title: 'T', column: 'done', work: 'repo', chain: [] };
    expect(updateMessage({ outcome: 'up_to_date', base: 'main', card })).toBe('Already up to date with main.');
    expect(updateMessage({ outcome: 'updated', base: 'main', card })).toContain('Merged main in and pushed it');
    expect(updateMessage({ outcome: 'conflicts', base: 'main', card })).toContain('back in Running');
  });
});

describe('shouldAskAgain', () => {
  it('asks again only while GitHub has not worked out an open pull request', () => {
    expect(shouldAskAgain(pr({ mergeable: 'unknown' }))).toBe(true);
    expect(shouldAskAgain(pr())).toBe(false);
    expect(shouldAskAgain(pr({ state: 'merged', mergeable: 'unknown' }))).toBe(false);
    expect(shouldAskAgain(undefined)).toBe(false);
  });
});
