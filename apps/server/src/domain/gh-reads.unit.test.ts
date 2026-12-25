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
    [['issue', 'view', '--json', 'title,url', '--repo=github.com/o/r.js', '3']],
    [['issue', 'view', 'https://github.com/o/r/issues/3#issuecomment-1']],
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

  it.each([
    [['pr', 'list', '--repo', 'private-words.evil.example/a/b']],
    [['pr', 'diff', '1', '--repo', 'private-words.evil.example/a/b']],
    [['pr', 'checks', '1', '--repo=private-words.evil.example/a/b']],
    [['pr', 'list', '--repo', 'o/r', '--repo', 'evil.example/a/b']],
    [['pr', 'list', '--repo', 'https://evil.example/a/b']],
    [['pr', 'list', '--repo', 'git@evil.example:a/b']],
    [['pr', 'list', '--repo', 'github.com.evil.example/a/b']],
    [['search', 'prs', '--repo', 'evil.example/a/b']],
    [['pr', 'list', '--repo']],
    [['pr', 'list', '--repo=']],
  ])('refuses a repo that is not on github.com in gh %j', (args) => {
    expect(ghReadProblem(args)).toContain('--repo may not be');
  });

  it.each([
    [['pr', 'view', 'https://private-words.evil.example/a/b/pull/1']],
    [['issue', 'view', 'https://private-words.evil.example/a/b/issues/1']],
    [['pr', 'diff', 'https://evil.example/a/b/pull/1']],
    [['pr', 'checks', 'https://evil.example/a/b/pull/1']],
    [['pr', 'view', 'http://github.com/a/b/pull/1']],
    [['pr', 'view', 'https://github.com@evil.example/a/b/pull/1']],
    [['pr', 'view', 'https://github.com.evil.example/a/b/pull/1']],
    [['pr', 'view', '--json', 'https://evil.example/a/b/pull/1']],
    [['pr', 'view', '--json', '--comments', 'https://evil.example/a/b/pull/1']],
    [['pr', 'view', 'some-branch']],
  ])('refuses an item that is not a number or on github.com in gh %j', (args) => {
    expect(ghReadProblem(args)).toContain('may not be read here');
  });

  it.each([
    [['pr', 'list']],
    [['pr', 'list', '--state', 'open']],
    [['pr', 'list', '--search', 'https://github.com/o/r/pull/7']],
    [['pr', 'view']],
    [['pr', 'view', '7']],
    [['pr', 'diff', '7']],
    [['pr', 'checks', '7']],
    [['issue', 'view', '3']],
  ])('refuses gh %j, which names no repo, and allows it with one', (args) => {
    expect(ghReadProblem(args)).toContain(`gh ${args.slice(0, 2).join(' ')} must name its repo here; add --repo`);
    expect(ghReadProblem([...args, '--repo', 'o/r'])).toBeUndefined();
  });

  it.each([
    [['pr', 'view', 'https://github.com/o/r/pull/7']],
    [['pr', 'diff', 'https://github.com/o/r/pull/7']],
    [['pr', 'checks', 'https://github.com/o/r/pull/7']],
    [['issue', 'view', 'https://github.com/o/r/issues/3']],
    [['search', 'prs', 'cart']],
    [['search', 'issues', 'cart']],
    [['search', 'prs', 'cart', '--repo', 'o/r']],
    [['search', 'issues', 'cart', '--repo', 'o/r']],
  ])('needs no --repo in gh %j', (args) => {
    expect(ghReadProblem(args)).toBeUndefined();
  });
});
