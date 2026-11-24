import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { CardDetailView, CardSummaryView, CardTileView, LiveItem } from '@agent-board/events';
import { addGitHubLikeOrigin } from '../../test-support/test-repo.test.js';
import { bootApp, type BootedApp } from './boot-app.test.js';
import { CardsController, DEFAULT_REPO_PATH } from './cards.controller.js';

let booted: BootedApp;

beforeAll(async () => {
  booted = await bootApp({ FAKE_CLAUDE_DELAY_MS: '40' });
});

afterAll(async () => {
  await booted.app.close();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

/** Makes the fake `claude` write down the arguments of each session it runs; returns a reader for the last one. */
function recordClaudeArgs(): () => string[] {
  const record = join(mkdtempSync(join(tmpdir(), 'claude-rec-')), 'record.json');
  vi.stubEnv('FAKE_CLAUDE_RECORD', record);
  return () => (JSON.parse(readFileSync(record, 'utf8')) as { args: string[] }).args;
}

const flagValue = (args: string[], flag: string): string | undefined =>
  args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined;

/** What `gh pr view --json` prints for an open pull request from `head` into main that GitHub can merge. */
function prView(head: string): string {
  return JSON.stringify({ state: 'OPEN', mergeable: 'MERGEABLE', baseRefName: 'main', headRefName: head });
}

async function send(method: string, path: string, body?: unknown): Promise<Response> {
  return fetch(`${booted.url}${path}`, {
    method,
    headers: { 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

async function createCard(title = 'Add hello route'): Promise<CardSummaryView> {
  const response = await send('POST', '/cards', { title, goal: 'Add GET /hello' });
  expect(response.status).toBe(201);
  return (await response.json()) as CardSummaryView;
}

async function getCard(id: string, url = booted.url): Promise<CardDetailView> {
  return (await (await fetch(`${url}/cards/${id}`)).json()) as CardDetailView;
}

async function waitFor(
  id: string,
  until: (card: CardDetailView) => boolean,
  url = booted.url,
): Promise<CardDetailView> {
  for (let i = 0; i < 200; i += 1) {
    const card = await getCard(id, url);
    if (until(card)) return card;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`card ${id} never reached the expected state`);
}

function waitForReview(id: string): Promise<CardDetailView> {
  return waitFor(id, (card) => card.column === 'needs_review');
}

async function cardInReview(): Promise<CardDetailView> {
  const card = await createCard();
  await send('POST', `/cards/${card.id}/ready`);
  return waitForReview(card.id);
}

/** Collects live items from the card's SSE stream until `until` returns true. */
async function watch(
  id: string,
  until: (items: LiveItem[]) => boolean,
  act: () => Promise<unknown>,
): Promise<LiveItem[]> {
  const controller = new AbortController();
  const response = await fetch(`${booted.url}/cards/${id}/live`, { signal: controller.signal });
  expect(response.headers.get('content-type')).toContain('text/event-stream');
  if (!response.body) throw new Error('no stream body');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const items: LiveItem[] = [];
  void act();
  let buffer = '';
  while (!until(items)) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const frames = buffer.split('\n\n');
    buffer = frames.pop() ?? '';
    for (const frame of frames) {
      const data = frame.split('\n').find((l) => l.startsWith('data: '));
      if (data) items.push(JSON.parse(data.slice(6)) as LiveItem);
    }
  }
  controller.abort();
  return items;
}

describe(CardsController.name, () => {
  it('creates a card in Backlog on the default repo and lists it on the board', async () => {
    const card = await createCard('Listed card');
    expect(card.column).toBe('backlog');
    const board = (await (await send('GET', '/cards')).json()) as CardTileView[];
    expect(board).toContainEqual({
      ...card,
      costUsd: 0,
      costLimitUsd: 5,
      updatedAt: expect.any(String) as string,
    });
    const detail = (await (await send('GET', `/cards/${card.id}`)).json()) as CardDetailView;
    expect(detail.repoPath).toBe(booted.app.get<string>(DEFAULT_REPO_PATH));
    expect(detail.tasks).toMatchObject([{ agent: 'builder', status: 'pending' }]);
  });

  it('runs the card’s task when it moves to Ready and streams the session live until review', async () => {
    const card = await createCard();
    const items = await watch(
      card.id,
      (seen) => seen.some((i) => i.type === 'card_changed' && i.column === 'needs_review'),
      () => send('POST', `/cards/${card.id}/ready`),
    );

    // A change that keeps the card in its column, such as the builder's tool servers being picked, is not a move.
    const columns = items
      .flatMap((i) => (i.type === 'card_changed' ? [i.column] : []))
      .filter((column, n, all) => column !== all[n - 1]);
    expect(columns).toEqual(['ready', 'running', 'needs_review']);
    const kinds = items.flatMap((i) => (i.type === 'session_lines' ? i.lines.map((l) => l.kind) : []));
    expect(kinds).toEqual([
      'init',
      'assistant_text',
      'tool_call',
      'tool_result',
      'tool_call',
      'tool_result',
      'rate_limit',
      'result',
    ]);

    const detail = await waitForReview(card.id);
    expect(detail.sessionLines).toHaveLength(kinds.length);
    expect(detail.tasks[0]).toMatchObject({ status: 'done', branch: `task/${detail.tasks[0]?.id ?? ''}` });
    expect(detail.tasks[0]?.handoffNote?.risks).toBe('None known.');
    const branches = execFileSync('git', ['branch', '--list', 'task/*'], { cwd: booted.repo, encoding: 'utf8' });
    expect(branches).toContain(`task/${detail.tasks[0]?.id ?? ''}`);
  });

  it('answers 409 when the card is not in Backlog and 404 when there is no such card', async () => {
    const card = await createCard();
    expect((await send('POST', `/cards/${card.id}/ready`)).status).toBe(200);
    const again = await send('POST', `/cards/${card.id}/ready`);
    expect(again.status).toBe(409);
    expect(await again.json()).toMatchObject({ message: expect.stringContaining('not backlog') as unknown });
    expect((await send('GET', '/cards/nope')).status).toBe(404);
    expect((await send('POST', '/cards/nope/ready')).status).toBe(404);
    await waitForReview(card.id);
  });

  it('approves a card: pushes its branch, opens a draft pull request and moves it to Done', async () => {
    const remote = addGitHubLikeOrigin(booted.repo);
    vi.stubEnv('FAKE_CLAUDE_COMMIT', '1');
    const card = await cardInReview();
    const task = card.tasks[0];

    const response = await send('POST', `/cards/${card.id}/approve`);

    expect(response.status).toBe(200);
    const detail = await getCard(card.id);
    expect(detail).toMatchObject({ column: 'done', pullRequestUrl: 'https://github.com/owner/repo/pull/7' });
    const pushed = execFileSync('git', ['branch', '--list', 'task/*'], { cwd: remote, encoding: 'utf8' });
    expect(pushed).toContain(task?.branch ?? '?');
    const worktrees = execFileSync('git', ['worktree', 'list'], { cwd: booted.repo, encoding: 'utf8' });
    expect(worktrees).not.toContain(task?.id ?? '?');
    expect((await send('POST', `/cards/${card.id}/approve`)).status).toBe(409);
  });

  it('merges an approved card’s pull request, and answers 409 with GitHub’s reason when it refuses', async () => {
    // The origin from the test above is still there.
    vi.stubEnv('FAKE_CLAUDE_COMMIT', '1');
    const card = await cardInReview();
    expect((await send('POST', `/cards/${card.id}/merge`)).status).toBe(409);
    expect((await send('POST', `/cards/${card.id}/approve`)).status).toBe(200);
    const answers = join(mkdtempSync(join(tmpdir(), 'gh-')), 'answers.json');
    const view = prView(card.tasks[0]?.branch ?? '');
    writeFileSync(
      answers,
      JSON.stringify({ 'pr view': view, 'pr merge': { fail: 'X Pull request #7 is not mergeable: checks failed' } }),
    );
    vi.stubEnv('FAKE_GH_ANSWERS', answers);

    const refused = await send('POST', `/cards/${card.id}/merge`);

    expect(refused.status).toBe(409);
    expect(await refused.json()).toMatchObject({ message: expect.stringContaining('checks failed') as unknown });
    expect(await getCard(card.id)).not.toHaveProperty('pullRequestMerged');
    writeFileSync(answers, JSON.stringify({ 'pr view': view }));
    expect((await send('POST', `/cards/${card.id}/merge`)).status).toBe(200);
    expect(await getCard(card.id)).toMatchObject({ column: 'done', pullRequestMerged: true });
    expect((await send('POST', `/cards/${card.id}/merge`)).status).toBe(409);

    const board = (await (await send('GET', '/cards')).json()) as CardTileView[];
    const check = board.find((c) => c.origin?.kind === 'rules_check');
    expect(check).toMatchObject({ column: 'backlog', origin: { label: '1 merged' } });
    expect(check?.chain.map((t) => t.agent)).toEqual(['builder', 'reviewer']);
    expect((await getCard(check?.id ?? '')).goal).toContain(`(card ${card.id})`);
  });

  it('reads an approved card’s pull request from GitHub, and updates it from its base', async () => {
    // The origin from the tests above is still there.
    vi.stubEnv('FAKE_CLAUDE_COMMIT', '1');
    const card = await cardInReview();
    expect((await send('GET', `/cards/${card.id}/pull-request`)).status).toBe(409);
    expect((await send('POST', `/cards/${card.id}/approve`)).status).toBe(200);
    const answers = join(mkdtempSync(join(tmpdir(), 'gh-')), 'answers.json');
    writeFileSync(answers, JSON.stringify({ 'pr view': prView(card.tasks[0]?.branch ?? '') }));
    vi.stubEnv('FAKE_GH_ANSWERS', answers);

    expect(await (await send('GET', `/cards/${card.id}/pull-request`)).json()).toEqual({
      url: 'https://github.com/owner/repo/pull/7',
      state: 'open',
      mergeable: 'clean',
      base: 'main',
      checks: 'passing',
    });
    const updated = await send('POST', `/cards/${card.id}/update-branch`);
    expect(updated.status).toBe(200);
    expect(await updated.json()).toMatchObject({ outcome: 'up_to_date', base: 'main', card: { column: 'done' } });

    writeFileSync(answers, JSON.stringify({ 'pr view': null }));
    expect((await send('GET', `/cards/${card.id}/pull-request`)).status).toBe(502);
  });

  it('approves a card whose branch has no commits straight to Done, with no pull request', async () => {
    // The origin from the test above is still there.
    const card = await cardInReview();
    expect((await send('POST', `/cards/${card.id}/approve`)).status).toBe(200);
    const detail = await getCard(card.id);
    expect(detail.column).toBe('done');
    expect(detail).not.toHaveProperty('pullRequestUrl');
  });

  it('rejects a card with a comment: the same session continues and the card comes back to review', async () => {
    const lastArgs = recordClaudeArgs();
    const card = await cardInReview();
    const sessionId = flagValue(lastArgs(), '--session-id');
    expect((await send('POST', `/cards/${card.id}/reject`, {})).status).toBe(400);

    const response = await send('POST', `/cards/${card.id}/reject`, { comment: 'Name the route /hi' });

    expect(((await response.json()) as CardSummaryView).column).toBe('running');
    const detail = await waitFor(
      card.id,
      (c) => c.column === 'needs_review' && c.sessionLines.length > card.sessionLines.length,
    );
    expect(detail.tasks).toHaveLength(1);
    expect(detail.tasks[0]?.status).toBe('done');
    expect(flagValue(lastArgs(), '--resume')).toBe(sessionId);
    expect(lastArgs()[1]).toContain('Name the route /hi');
  });

  it('creates general work with its own folder under the data folder', async () => {
    const response = await send('POST', '/cards', { title: 'Trip plan', goal: 'Plan a trip', work: 'general' });
    const card = (await response.json()) as CardSummaryView;
    expect(card.work).toBe('general');
    const detail = await getCard(card.id);
    expect(detail.folder).toBe(join(booted.dataDir, 'work', card.id));
    expect(detail).not.toHaveProperty('repoPath');
    expect(existsSync(detail.folder ?? '')).toBe(true);
  });

  it('runs general work in its folder, fails it without a report, and approves it without publishing', async () => {
    const lastArgs = recordClaudeArgs();
    const response = await send('POST', '/cards', { title: 'Notes', goal: 'Compare note apps', work: 'general' });
    const card = (await response.json()) as CardSummaryView;
    await send('POST', `/cards/${card.id}/ready`);
    const failed = await waitForReview(card.id);
    expect(failed.tasks[0]).toMatchObject({ status: 'failed', failure: { kind: 'no_report' } });
    expect(failed.tasks[0]).not.toHaveProperty('branch');
    const settings = JSON.parse(readFileSync(flagValue(lastArgs(), '--settings') ?? '', 'utf8')) as {
      sandbox: { filesystem: { allowWrite: string[] } };
    };
    expect(settings.sandbox.filesystem.allowWrite).toContain(failed.folder);
    expect(flagValue(lastArgs(), '--tools')?.split(',')).toEqual(expect.arrayContaining(['Write', 'Edit']));

    vi.stubEnv('FAKE_CLAUDE_REPORT', '# Notes\n\nThree apps compared.\n');
    await send('POST', `/cards/${card.id}/reject`, { comment: 'Write the report' });
    const done = await waitFor(card.id, (c) => c.column === 'needs_review' && c.tasks[0]?.status === 'done');
    expect(readFileSync(join(done.folder ?? '', 'REPORT.md'), 'utf8')).toContain('Three apps compared.');
    expect((await send('POST', `/cards/${card.id}/approve`)).status).toBe(200);
    const approved = await getCard(card.id);
    expect(approved.column).toBe('done');
    expect(approved).not.toHaveProperty('pullRequestUrl');
    expect(existsSync(join(approved.folder ?? '', 'REPORT.md'))).toBe(true);

    const files = (await (await send('GET', `/cards/${card.id}/files`)).json()) as unknown;
    expect(files).toEqual([{ path: 'REPORT.md', size: 30 }]);
    const report = await send('GET', `/cards/${card.id}/file?path=REPORT.md`);
    expect(await report.json()).toMatchObject({
      path: 'REPORT.md',
      text: expect.stringContaining('# Notes') as unknown,
    });
    expect((await send('GET', `/cards/${card.id}/file?path=..%2Fsecret`)).status).toBe(404);
    expect((await send('GET', `/cards/${card.id}/file`)).status).toBe(400);
    const repoCard = await createCard('Repo files');
    expect((await send('GET', `/cards/${repoCard.id}/files`)).status).toBe(409);
  });

  it('edits a Backlog card’s title and goal, records it, and refuses an empty goal or a started card', async () => {
    const card = await createCard('Add helo route');

    const edited = await send('PUT', `/cards/${card.id}`, { title: 'Add hello route', goal: 'Add GET /hello!' });
    expect(edited.status).toBe(200);
    const shown = await getCard(card.id);
    expect(shown).toMatchObject({ title: 'Add hello route', goal: 'Add GET /hello!' });
    expect(shown.tasks[0]?.title).toBe('Add hello route');
    const trace = (await (await send('GET', `/cards/${card.id}/trace`)).json()) as { text: string }[];
    expect(trace.map((e) => e.text)).toContain(
      'Edited the title and goal: Add hello route, and the first task took it too',
    );

    expect((await send('PUT', `/cards/${card.id}`, { title: 'T', goal: ' ' })).status).toBe(400);
    const inReview = await cardInReview();
    const refused = await send('PUT', `/cards/${inReview.id}`, { title: 'T', goal: 'G' });
    expect(refused.status).toBe(409);
    expect(await refused.text()).toContain('This card has started, so its title and goal can no longer change');
  });

  it('edits a card’s waiting tasks, records it, and refuses an agent with no folder', async () => {
    const card = await createCard('Add hello route');
    const [first] = (await getCard(card.id)).tasks;
    const kept = { taskId: first?.id, agent: first?.agent, title: first?.title };
    const body = { title: card.title, goal: 'Add GET /hello', tasks: [{ agent: 'reviewer', title: 'Look' }, kept] };

    expect((await send('PUT', `/cards/${card.id}`, body)).status).toBe(200);
    const shown = await getCard(card.id);
    expect(shown.tasks.map((t) => t.agent)).toEqual(['reviewer', 'builder']);
    const trace = (await (await send('GET', `/cards/${card.id}/trace`)).json()) as { text: string }[];
    expect(trace.map((e) => e.text)).toContain('Edited the tasks to come: reviewer → builder; added 1');

    const removed = await send('PUT', `/cards/${card.id}`, { ...body, tasks: [kept] });
    expect(removed.status).toBe(200);
    expect((await getCard(card.id)).tasks.map((t) => t.agent)).toEqual(['builder']);

    const ghost = { ...body, tasks: [{ agent: 'ghost', title: 'Haunt' }] };
    expect((await send('PUT', `/cards/${card.id}`, ghost)).status).toBe(400);
    expect((await send('PUT', `/cards/${card.id}`, { ...body, tasks: [{ agent: 'builder' }] })).status).toBe(400);
  });

  it('answers 400 for a card without a goal', async () => {
    const response = await send('POST', '/cards', { title: 'No goal' });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ message: 'goal is required' });
  });
});

describe('restarting the server', () => {
  it('stops running sessions quietly and resumes each one, in its own session, at the next start', async () => {
    const lastArgs = recordClaudeArgs();
    const first = await bootApp({ FAKE_CLAUDE_HANG: '1' });
    const card = (await (
      await fetch(`${first.url}/cards`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ title: 'Long job', goal: 'Take a while' }),
      })
    ).json()) as CardSummaryView;
    await fetch(`${first.url}/cards/${card.id}/ready`, { method: 'POST' });
    const running = await waitFor(card.id, (c) => c.sessionLines.some((l) => l.kind === 'rate_limit'), first.url);
    const sessionId = flagValue(lastArgs(), '--session-id');
    await first.app.close();

    const second = await bootApp({
      FAKE_CLAUDE_HANG: '0',
      AGENT_BOARD_DATA_DIR: first.dataDir,
      AGENT_BOARD_REPO: first.repo,
    });
    try {
      const resumed = await waitFor(card.id, (c) => c.column === 'needs_review', second.url);
      expect(resumed.tasks[0]?.status).toBe('done');
      expect(flagValue(lastArgs(), '--resume')).toBe(sessionId);
      expect(resumed.sessionLines.length).toBeGreaterThan(running.sessionLines.length);
    } finally {
      await second.app.close();
    }
  });
});

describe('archiving and deleting Done cards', () => {
  it('archives a Done card off the Board, restores it, and deletes it for good', async () => {
    const card = await cardInReview();
    expect((await send('POST', `/cards/${card.id}/archive`)).status).toBe(409);
    expect((await send('POST', `/cards/${card.id}/approve`)).status).toBe(200);
    const onBoard = async () => ((await (await send('GET', '/cards')).json()) as CardTileView[]).map((c) => c.id);
    const archived = async () => (await (await send('GET', '/cards/archived')).json()) as CardTileView[];

    expect((await send('POST', `/cards/${card.id}/archive`)).status).toBe(200);
    expect(await onBoard()).not.toContain(card.id);
    expect(await archived()).toMatchObject([{ id: card.id, archivedAt: expect.any(String) as unknown }]);
    expect((await send('POST', `/cards/${card.id}/restore`)).status).toBe(200);
    expect(await onBoard()).toContain(card.id);
    expect(await archived()).toEqual([]);

    expect((await send('DELETE', `/cards/${card.id}`)).status).toBe(200);
    expect(await onBoard()).not.toContain(card.id);
    expect((await send('GET', `/cards/${card.id}`)).status).toBe(404);
    expect((await send('POST', `/cards/${card.id}/restore`)).status).toBe(404);
  });

  it('deletes a Backlog card for good, and refuses one in Ready', async () => {
    const onBoard = async () => ((await (await send('GET', '/cards')).json()) as CardTileView[]).map((c) => c.id);
    const backlog = await createCard('Made by mistake');

    expect((await send('DELETE', `/cards/${backlog.id}`)).status).toBe(200);
    expect(await onBoard()).not.toContain(backlog.id);
    expect((await send('GET', `/cards/${backlog.id}`)).status).toBe(404);
    expect((await send('POST', `/cards/${backlog.id}/ready`)).status).toBe(404);
    expect((await send('DELETE', `/cards/${backlog.id}`)).status).toBe(404);

    const inReview = await cardInReview();
    const refused = await send('DELETE', `/cards/${inReview.id}`);
    expect(refused.status).toBe(409);
    expect(await refused.text()).toContain('only Done and Backlog cards can be');
    expect(await onBoard()).toContain(inReview.id);
  });
});
