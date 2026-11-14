import { afterEach, describe, expect, it, vi } from 'vitest';
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { addGitHubLikeOrigin, makeTestRepo } from '../test-support/test-repo.test.js';
import { GhIssueTracker } from './gh-issue-tracker.js';

const FAKE_GH = join(import.meta.dirname, '../test-support/fake-gh.mjs');
chmodSync(FAKE_GH, 0o755);

/** A repo with a GitHub-like origin, and a fake `gh` that gives these answers (after its `--jq`) and logs each call. */
function tracker(answers: Record<string, string | null>): { issues: GhIssueTracker; calls: () => string[][] } {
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
  return { issues: new GhIssueTracker(FAKE_GH, repo), calls };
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
      },
      { number: 6, title: 'No text', body: null, url: 'https://github.com/owner/repo/issues/6', labels: [] },
    ];
    const { issues: gh, calls } = tracker({ [REPO_VIEW]: 'owner/repo', 'issue list': JSON.stringify(issues) });

    expect(await gh.repo()).toBe('owner/repo');
    expect(await gh.repo()).toBe('owner/repo');
    expect(await gh.labelled()).toEqual([
      {
        number: 5,
        title: 'Fix login',
        body: 'Steps',
        url: 'https://github.com/owner/repo/issues/5',
        labels: ['agent-board'],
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
        'number,title,body,url,labels',
      ],
    ]);
  });

  it('reads whether an issue is open and its labels, and comments on it', async () => {
    const { issues: gh, calls } = tracker({
      'issue view 5': JSON.stringify({ state: 'CLOSED', labels: [{ name: 'bug' }] }),
      'issue comment 5': 'https://github.com/owner/repo/issues/5#issuecomment-9',
    });
    expect(await gh.state(5)).toEqual({ open: false, labels: ['bug'] });
    expect(await gh.comment(5, 'Pull request: https://pr/1')).toBe(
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
    expect(await tracker(answers('stranger\nmaintainer', 'write')).issues.labelledByWriter(5)).toBe(true);
    expect(await tracker(answers('stranger', 'read')).issues.labelledByWriter(5)).toBe(false);
    expect(await tracker(answers('stranger', null)).issues.labelledByWriter(5)).toBe(false);
    expect(await tracker({ [REPO_VIEW]: 'owner/repo', [EVENTS]: '' }).issues.labelledByWriter(5)).toBe(false);
  });

  it('says why issues cannot be read: no GitHub origin, or gh cannot reach the repo', async () => {
    await expect(new GhIssueTracker(FAKE_GH, makeTestRepo()).repo()).rejects.toThrow('has no GitHub origin');
    await expect(tracker({ [REPO_VIEW]: null }).issues.repo()).rejects.toThrow('gh cannot read the repo');
  });
});
