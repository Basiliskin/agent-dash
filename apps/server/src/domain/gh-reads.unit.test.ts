import { describe, expect, it } from 'vitest';
import { GH_READS, ghReadProblem } from './gh-reads.js';

describe('ghReadProblem', () => {
  it('allows only the seven reading commands', () => {
    expect(Object.keys(GH_READS)).toEqual([
      ...['pr list', 'pr view', 'pr diff', 'pr checks', 'search prs', 'search issues', 'issue view'],
    ]);
  });

  it.each([
    [['pr', 'list', '--repo', 'o/r', '--limit=5', '--json', 'title,url']],
    [['pr', 'view', 'https://github.com/o/r/pull/7', '--comments']],
    [['pr', 'diff', '7', '--repo', 'o/r', '--name-only']],
    [['pr', 'checks', '7', '--repo', 'o/r']],
    [['search', 'prs', '--review-requested=@me', '--state', 'open']],
    [['search', 'issues', 'is:open assignee:@me']],
    [['issue', 'view', '3', '--repo', 'o/r']],
  ])('allows gh %j', (args) => {
    expect(ghReadProblem(args)).toBeUndefined();
  });

  it.each([
    [[]],
    [['api', 'user']],
    [['pr', 'merge', '7']],
    [['pr', 'comment', '7', '--body', 'hi']],
    [['issue', 'list']],
    [['search', 'code', 'token']],
    [['auth', 'token']],
    [['--repo', 'o/r', 'pr', 'merge', '7']],
    [['pr list', '']],
    [['constructor', '']],
  ])('refuses gh %j', (args) => {
    expect(ghReadProblem(args)).toContain('may only run');
  });

  it.each([
    [['pr', 'view', '7', '--web'], '--web'],
    [['pr', 'view', '7', '-w'], '-w'],
    [['pr', 'list', '-dw'], '-dw'],
    [['pr', 'checks', '7', '--watch'], '--watch'],
    [['pr', 'list', '--json', 'url', '--jq', 'env'], '--jq'],
    [['pr', 'list', '--template={{.}}'], '--template={{.}}'],
    [['pr', 'list', '--author', '--', '--web'], '--'],
    [['pr', 'list', '--repo\n--web'], '--repo'],
  ])('refuses the flag in gh %j', (args, flag) => {
    expect(ghReadProblem(args)).toContain(`may not get ${flag}`);
  });
});
