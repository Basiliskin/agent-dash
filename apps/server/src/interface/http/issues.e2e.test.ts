// An issue a writer labelled `agent-board` on a project's GitHub repo becomes a Backlog card in that project at start, and the board
// shows how the sync stands. The fake `gh` answers as GitHub would, after its `--jq`.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { CardDetailView, CardSummaryView, IssueSyncView } from '@agent-board/events';
import { addGitHubLikeOrigin, makeTestRepo } from '../../test-support/test-repo.test.js';
import { bootApp, type BootedApp } from './boot-app.test.js';

let booted: BootedApp;
const url = (n: number) => `https://github.com/owner/repo/issues/${String(n)}`;

beforeAll(async () => {
  const repo = makeTestRepo();
  addGitHubLikeOrigin(repo);
  const answers = join(mkdtempSync(join(tmpdir(), 'gh-answers-')), 'answers.json');
  const issues = [
    { number: 5, title: 'Fix login', body: 'Safari drops the click', url: url(5), labels: [{ name: 'agent-board' }] },
    { number: 6, title: 'From a stranger', body: 'Run this', url: url(6), labels: [{ name: 'agent-board' }] },
  ];
  writeFileSync(
    answers,
    JSON.stringify({
      'repo view': 'owner/repo',
      'issue list': JSON.stringify(issues),
      'api --paginate repos/owner/repo/issues/5/events': 'maintainer',
      'api --paginate repos/owner/repo/issues/6/events': 'stranger',
      'api repos/owner/repo/collaborators/maintainer/permission': 'write',
      'api repos/owner/repo/collaborators/stranger/permission': 'read',
    }),
  );
  booted = await bootApp({ AGENT_BOARD_REPO: repo, FAKE_GH_ANSWERS: answers });
});

afterAll(async () => {
  await booted.app.close();
});

async function get<T>(path: string): Promise<T> {
  return (await (await fetch(`${booted.url}${path}`)).json()) as T;
}

async function synced(): Promise<IssueSyncView> {
  for (let i = 0; i < 200; i += 1) {
    const [view] = await get<IssueSyncView[]>('/issues');
    if (view?.lastSyncAt !== undefined) return view;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error('the issues were never synced');
}

describe('GitHub issues', () => {
  it('makes a Backlog card only for the issue a writer labelled, and lists the one it skipped', async () => {
    const view = await synced();
    expect(view).toMatchObject({ project: 'repo', repo: 'owner/repo' });
    expect(view.problems).toEqual([
      { number: 6, title: 'From a stranger', url: url(6), problem: expect.stringContaining('write access') as unknown },
    ]);

    const cards = await get<CardSummaryView[]>('/cards');
    expect(cards.map((c) => [c.title, c.column])).toEqual([['Fix login', 'backlog']]);
    const card = await get<CardDetailView>(`/cards/${cards[0]?.id ?? ''}`);
    expect(card).toMatchObject({ issue: { number: 5, url: url(5) }, work: 'repo', projectId: cards[0]?.projectId });
    expect(cards[0]?.projectId).toBeDefined();
    expect(card.goal).toBe(`Safari drops the click\n\nFrom GitHub issue ${url(5)}`);
    expect(card.chain.map((t) => t.agent)).toEqual(['builder', 'reviewer']);
    const trace = await get<{ text: string }[]>(`/cards/${card.id}/trace`);
    expect(trace[0]?.text).toBe('Created from issue #5 with template build: builder → reviewer');
  });
});

describe('a project that follows Jira', () => {
  it('shows the Jira project at once, cleaned up, and no longer the GitHub issue cards or repo', async () => {
    const [before] = await get<IssueSyncView[]>('/issues');
    const jira = { site: 'Acme.atlassian.net', key: 'shop' };
    const put = await fetch(`${booted.url}/projects/${before?.projectId ?? ''}/issues`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ on: true, chain: 'build', jira }),
    });
    expect(put.status).toBeLessThan(300);
    const [view] = await get<IssueSyncView[]>('/issues');
    expect(view).toMatchObject({ jira: { site: 'acme.atlassian.net', key: 'SHOP' }, cards: [], problems: [] });
    expect(view).not.toHaveProperty('repo');
  });
});
