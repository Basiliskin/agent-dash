import { afterEach, describe, expect, it, vi } from 'vitest';
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { addGitHubLikeOrigin, makeTestRepo } from '../test-support/test-repo.test.js';
import { NotOnGitHubError } from '../application/ports.js';
import { GhIssueTracker } from './gh-issue-tracker.js';

const FAKE_GH = join(import.meta.dirname, '../test-support/fake-gh.mjs');
chmodSync(FAKE_GH, 0o755);

/** A repo with a GitHub-like origin, and a fake `gh` that gives these answers (after its `--jq`) and logs each call. */
function tracker(answers: Record<string, string | null>): {
  issues: GhIssueTracker;
  repo: string;
  calls: () => string[][];
} {
  const repo = makeTestRepo();
  addGitHubLikeOrigin(repo);
  const dir = mkdtempSync(join(tmpdir(), 'gh-issues-'));
  writeFileSync(join(dir, 'answers.json'), JSON.stringify(answers));
  writeFileSync(join(dir, 'log'), '');
  vi.stubEnv('FAKE_GH_ANSWERS', join(dir, 'answers.json'));
  vi.stubEnv('FAKE_GH_LOG', join(dir, 'log'));
  const calls = () =>
    readFileSync(join(dir, 'log'), 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line) as string[]);
  return { issues: new GhIssueTracker(FAKE_GH), repo, calls };
}

const REPO_VIEW = 'repo view --json nameWithOwner';
const EVENTS = 'api --paginate repos/owner/repo/issues/5/events';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe(GhIssueTracker.name, () => {
  it('names the repo once, and lists open labelled issues with their text and labels', async () => {
    const issues = [
      {
        number: 5,
        title: 'Fix login',
        body: 'Steps',
        url: 'https://github.com/owner/repo/issues/5',
        labels: [{ name: 'agent-board' }],
        author: { login: 'octo' },
      },
      {
        number: 6,
        title: 'No text',
        body: null,
        url: 'https://github.com/owner/repo/issues/6',
        labels: [],
        author: null,
      },
    ];
    const { issues: gh, repo, calls } = tracker({ [REPO_VIEW]: 'owner/repo', 'issue list': JSON.stringify(issues) });

    expect(await gh.repo(repo)).toBe('owner/repo');
    expect(await gh.repo(repo)).toBe('owner/repo');
    expect(await gh.labelled(repo)).toEqual([
      {
        number: 5,
        title: 'Fix login',
        body: 'Steps',
        url: 'https://github.com/owner/repo/issues/5',
        labels: ['agent-board'],
        author: 'octo',
      },
      { number: 6, title: 'No text', body: '', url: 'https://github.com/owner/repo/issues/6', labels: [] },
    ]);
    expect(calls()).toEqual([
      ['repo', 'view', '--json', 'nameWithOwner', '--jq', '.nameWithOwner'],
      [
        'issue',
        'list',
        '--label',
        'agent-board',
        '--state',
        'open',
        '--limit',
        '200',
        '--json',
        'number,title,body,url,labels,author',
      ],
    ]);
  });

  it('reads whether an issue is open and its labels, and comments on it', async () => {
    const {
      issues: gh,
      repo,
      calls,
    } = tracker({
      'issue view 5': JSON.stringify({ state: 'CLOSED', labels: [{ name: 'bug' }] }),
      'issue comment 5': 'https://github.com/owner/repo/issues/5#issuecomment-9',
    });
    expect(await gh.state(repo, 5)).toEqual({ open: false, labels: ['bug'] });
    expect(await gh.comment(repo, 5, 'Pull request: https://pr/1')).toBe(
      'https://github.com/owner/repo/issues/5#issuecomment-9',
    );
    expect(calls()[1]).toEqual(['issue', 'comment', '5', '--body', 'Pull request: https://pr/1']);
  });

  it('trusts the label only when the account that last added it can write to the repo', async () => {
    const answers = (labeller: string, permission: string | null) => ({
      [REPO_VIEW]: 'owner/repo',
      [EVENTS]: labeller,
      [`api repos/owner/repo/collaborators/${labeller.split('\n').at(-1) ?? ''}/permission`]: permission,
    });
    const byWriter = (given: Record<string, string | null>) => {
      const { issues, repo } = tracker(given);
      return issues.labelledByWriter(repo, 5);
    };
    expect(await byWriter(answers('stranger\nmaintainer', 'write'))).toBe(true);
    expect(await byWriter(answers('stranger', 'read'))).toBe(false);
    expect(await byWriter(answers('stranger', null))).toBe(false);
    expect(await byWriter({ [REPO_VIEW]: 'owner/repo', [EVENTS]: '' })).toBe(false);
    const author = tracker({
      [REPO_VIEW]: 'owner/repo',
      'api repos/owner/repo/collaborators/octo/permission': 'maintain',
    });
    expect(await author.issues.canWrite(author.repo, 'octo')).toBe(true);
    expect(await author.issues.canWrite(author.repo, 'nobody')).toBe(false);
    // Four test repos and up to three fake-gh runs each: past 5 s when the full run keeps every core busy.
  }, 20_000);

  it('says why issues cannot be read: no GitHub origin, or gh cannot reach the repo', async () => {
    await expect(new GhIssueTracker(FAKE_GH).repo(makeTestRepo())).rejects.toBeInstanceOf(NotOnGitHubError);
    const unreachable = tracker({ [REPO_VIEW]: null });
    await expect(unreachable.issues.repo(unreachable.repo)).rejects.toThrow('gh cannot read the repo');
  });
});
