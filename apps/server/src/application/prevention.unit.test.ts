import { describe, expect, it } from 'vitest';
import type { BoardEvent, TaskFailureReason } from '@agent-board/events';
import { createCard, moveCardToReady, startCard, type Card, type FailureAnalysis } from '../domain/card.js';
import { DEFAULT_ISSUE_SETTINGS, type Project } from '../domain/project.js';
import { FakeAnalyser, FakeCheckout, fakeApp, settle } from './fakes.test.js';
import { AnalysisSession, FailureEvidence, Prevention } from './prevention.js';

function proposal(key: string, line = '1.0') {
  return {
    key,
    title: `Fix ${key}`,
    goal: `Do ${key}.`,
    evidence: [{ line, why: 'Blocked call' }],
    changes: [{ file: 'tools/playwright.json', lines: '3', what: 'Allow the server port' }],
    whyMainLacksIt: 'Main allows one port.',
    proof: { kind: 'test', how: 'A unit test' },
  };
}

const WORKED_EXAMPLE = [
  'checker-browser-one-origin',
  'checker-role-file-inputs',
  'sandbox-background-servers',
  'checker-tasks-browser-only',
];

function answer(keys: string[], line = '1.0'): string {
  const dropped = [{ idea: 'Allow browser_run_code_unsafe', why: 'It runs any code outside the sandbox' }];
  return `<analysis>${JSON.stringify({ proposals: keys.map((k) => proposal(k, line)), dropped })}</analysis>`;
}

function preventionApp() {
  const app = fakeApp();
  const checkout = new FakeCheckout();
  const analyser = new FakeAnalyser();
  analyser.answer = { text: answer(WORKED_EXAMPLE), costUsd: 0.6 };
  app.agents.servers.set('builder', ['playwright', 'broken', 'docs']);
  app.toolServers.files = [
    {
      name: 'playwright',
      server: {
        name: 'playwright',
        kind: 'local',
        perProject: false,
        command: 'npx',
        args: ['--port', '{{port}}'],
        env: { TOKEN: 'secret-value' },
        tools: ['browser_click'],
      },
    },
    { name: 'broken', problem: 'unreadable' },
    {
      name: 'docs',
      server: {
        name: 'docs',
        kind: 'remote',
        perProject: true,
        type: 'http',
        url: 'https://docs.dev/mcp',
        headers: { Authorization: 'Bearer header-secret' },
        tools: ['search'],
      },
    },
  ];
  const evidence = new FailureEvidence(app.log, app.agents, app.toolServers, app.chains);
  const make = () => new Prevention(app.cards, evidence, new AnalysisSession(checkout, analyser), app.projectStore);
  return { ...app, checkout, analyser, prevention: make(), make };
}

type App = ReturnType<typeof preventionApp>;

function running(app: App, extra: Partial<Card> = {}): Card {
  const { cards } = app;
  const made = createCard(
    {
      title: 'Attach files',
      goal: 'G',
      work: { kind: 'repo', repoPath: '/repo' },
      tasks: [{ agent: 'builder', title: 'Check it' }],
    },
    cards.context(),
  );
  const created = cards.save({ ...made, card: { ...made.card, ...extra } });
  const ready = cards.save(moveCardToReady(created, cards.context()));
  return cards.save(startCard(ready, { sessionId: 's', worktreePath: '/wt', branch: 'task/x' }, cards.context()));
}

/** Runs the card's task to a failure: a blocked call, then its turn limit. */
async function failOnTurns(app: App, card: Card): Promise<string> {
  const taskId = card.tasks[0]?.id ?? '';
  app.log.append({
    cardId: card.id,
    taskId,
    at: 'now',
    raw: '{}',
    summaries: [{ kind: 'tool_result', text: 'net::ERR_BLOCKED_BY_CLIENT', isError: false }],
  });
  const listener = app.session.listener(card.id, taskId, 60);
  listener.onLine(JSON.stringify({ type: 'result', subtype: 'error_max_turns', is_error: true, num_turns: 61 }));
  listener.onExit({ code: 1 });
  await idle();
  return taskId;
}

/** Lets queued analyses run to the end. */
async function idle(): Promise<void> {
  for (let i = 0; i < 20; i += 1) await settle();
}

function ofType<T extends BoardEvent['type']>(app: App, type: T): Extract<BoardEvent, { type: T }>[] {
  return app.store.events.filter((e): e is Extract<BoardEvent, { type: T }> => e.type === type);
}

describe(Prevention.name, () => {
  it('analyses a task that failed on its turn limit and makes at most three Backlog cards linked to it', async () => {
    const app = preventionApp();
    const card = running(app);
    const taskId = await failOnTurns(app, card);

    expect(app.checkout.opened).toEqual([{ repoPath: '/repo', analysisId: expect.any(String) as string }]);
    expect(app.checkout.closed).toHaveLength(1);
    const [prompt] = app.analyser.prompts;
    expect(prompt).toContain('[1.0] tool_result net::ERR_BLOCKED_BY_CLIENT');
    expect(prompt).toContain('Role of builder.');
    expect(prompt).toContain('"TOKEN"');
    expect(prompt).not.toContain('secret-value');
    expect(prompt).toContain('"Authorization"');
    expect(prompt).toContain('https://docs.dev/mcp');
    expect(prompt).not.toContain('header-secret');
    expect(prompt).toContain('"problem": "unreadable"');
    expect(prompt).toContain('read-only checkout of main at abc123');

    const made = app.store.list().filter((c) => c.prevention !== undefined);
    expect(made.map((c) => c.prevention?.key)).toEqual(WORKED_EXAMPLE.slice(0, 3));
    for (const c of made) {
      expect(c).toMatchObject({ column: 'backlog', prevention: { cardId: card.id, taskId } });
      expect(c.tasks.map((t) => t.agent)).toEqual(['builder', 'reviewer']);
      expect(c.goal).toContain('npm run check:full');
    }
    const [analysed] = ofType(app, 'prevention.analysed');
    expect(analysed).toMatchObject({ cardId: card.id, taskId, costUsd: 0.6, base: 'main', commit: 'abc123' });
    expect(analysed?.dropped.map((d) => d.why)).toEqual([
      'It runs any code outside the sandbox',
      'Over the cap of 3 cards per failure',
    ]);
    expect(app.store.analyses()).toEqual([expect.objectContaining({ taskId, status: 'done' })]);
    expect(app.store.get(card.id)?.tasks[0]?.status).toBe('failed');
  });

  it('runs once per task, never for a prevention card, a kill or general work', async () => {
    const app = preventionApp();
    const card = running(app);
    const taskId = await failOnTurns(app, card);
    await app.prevention.request(card.id, taskId);
    expect(ofType(app, 'prevention.requested')).toHaveLength(1);

    const guarded = running(app, { prevention: { cardId: card.id, taskId, key: 'k' } });
    await failOnTurns(app, guarded);
    expect(ofType(app, 'prevention.requested')).toHaveLength(1);

    const stillRunning = running(app);
    await app.prevention.request(stillRunning.id, stillRunning.tasks[0]?.id ?? '');
    await app.prevention.request(stillRunning.id, 'no-such-task');
    expect(ofType(app, 'prevention.requested')).toHaveLength(1);
    expect(app.analyser.prompts).toHaveLength(1);
  });

  it('records why when the checkout, the session, its answer or the build chain fails, and closes the checkout', async () => {
    const noCheckout = preventionApp();
    noCheckout.checkout.fail = true;
    await failOnTurns(noCheckout, running(noCheckout));
    expect(ofType(noCheckout, 'prevention.failed')).toEqual([
      expect.objectContaining({ message: 'git fetch failed: no network' }),
    ]);
    expect(ofType(noCheckout, 'prevention.failed')[0]).not.toHaveProperty('costUsd');

    const failing = preventionApp();
    failing.analyser.fail = true;
    await failOnTurns(failing, running(failing));
    expect(ofType(failing, 'prevention.failed')[0]?.message).toBe('claude exited with 1');
    expect(failing.checkout.closed).toHaveLength(1);

    const unreadable = preventionApp();
    unreadable.analyser.answer = { text: 'Sorry.', costUsd: 0.2 };
    await failOnTurns(unreadable, running(unreadable));
    expect(ofType(unreadable, 'prevention.failed')[0]).toMatchObject({ costUsd: 0.2 });
    expect(unreadable.store.analyses()[0]?.status).toBe('failed');

    const noTemplate = preventionApp();
    noTemplate.templates.templates.length = 0;
    await failOnTurns(noTemplate, running(noTemplate));
    expect(ofType(noTemplate, 'prevention.failed')[0]?.message).toContain('build');
    expect(noTemplate.store.list().filter((c) => c.prevention)).toEqual([]);

    const odd = preventionApp();
    // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- a dependency may reject with plain text
    odd.analyser.analyse = () => Promise.reject('plain text');
    await failOnTurns(odd, running(odd));
    expect(ofType(odd, 'prevention.failed')[0]?.message).toBe('plain text');

    const unclosed = preventionApp();
    unclosed.checkout.failClose = true;
    await failOnTurns(unclosed, running(unclosed));
    expect(unclosed.store.analyses()[0]?.status).toBe('done');

    const unsaved = preventionApp();
    unsaved.store.failSaveAll = true;
    await failOnTurns(unsaved, running(unsaved));
    expect(ofType(unsaved, 'prevention.failed')[0]?.message).toBe('disk full');
  });

  it('fails the analysis and makes no card in an archived project', async () => {
    const app = preventionApp();
    const project: Project = {
      id: 'p1',
      name: 'shop',
      description: '',
      folder: '/repo',
      archived: false,
      issues: DEFAULT_ISSUE_SETTINGS,
      toolServers: [],
      toolchains: [],
      buildPerTask: false,
      services: [],
      readyAtOnce: [],
      review: { steps: [], strictness: 'normal' },
    };
    app.projectStore.projects.set('p1', { ...project, archived: true });
    await failOnTurns(app, running(app, { projectId: 'p1' }));
    expect(ofType(app, 'prevention.failed')[0]).toMatchObject({
      message: 'Project shop is archived, so no prevention card is made',
      costUsd: 0.6,
    });
    expect(app.store.list().filter((c) => c.prevention)).toEqual([]);

    const active = preventionApp();
    active.projectStore.projects.set('p1', project);
    await failOnTurns(active, running(active, { projectId: 'p1' }));
    expect(active.store.list().filter((c) => c.prevention)).toHaveLength(3);
    expect(active.store.list().find((c) => c.prevention)?.projectId).toBe('p1');
  });

  it('keeps running later analyses when one could not even record its failure', async () => {
    const app = preventionApp();
    app.store.failSaveAll = true;
    const save = app.store.save.bind(app.store);
    let refused = 0;
    app.store.save = (change) => {
      if (change.events.some((e) => e.type === 'prevention.failed') && refused === 0) {
        refused += 1;
        throw new Error('database locked');
      }
      save(change);
    };
    await failOnTurns(app, running(app));
    expect(refused).toBe(1);
    expect(app.store.analyses()[0]?.status).toBe('analysing');

    app.store.failSaveAll = false;
    app.analyser.answer = (prompt) => {
      const line = /\[(\d+\.0)\] tool_result/.exec(prompt)?.[1] ?? '';
      return { text: answer(WORKED_EXAMPLE, line), costUsd: 0.6 };
    };
    await failOnTurns(app, running(app));
    expect(app.analyser.prompts).toHaveLength(2);
    expect(app.store.list().filter((c) => c.prevention)).toHaveLength(3);
  });

  it('runs analyses one at a time, and the second makes no card for a key the first made', async () => {
    const app = preventionApp();
    app.analyser.answer = (prompt) => {
      const line = /\[(\d+\.0)\] tool_result/.exec(prompt)?.[1] ?? '';
      return { text: answer(['checker-browser-one-origin'], line), costUsd: 0.1 };
    };
    const first = running(app);
    const second = running(app);
    await Promise.all([failOnTurns(app, first), failOnTurns(app, second)]);
    await idle();
    expect(app.analyser.prompts).toHaveLength(2);
    expect(app.analyser.mostAtOnce).toBe(1);
    expect(app.store.list().filter((c) => c.prevention)).toHaveLength(1);
    const [, later] = ofType(app, 'prevention.analysed');
    expect(later?.dropped.at(-1)).toMatchObject({
      key: 'checker-browser-one-origin',
      duplicateOf: expect.any(String) as string,
    });
  });

  it('runs again, once, every analysis still analysing when the server starts', async () => {
    const app = preventionApp();
    const card = running(app);
    const taskId = card.tasks[0]?.id ?? '';
    const pending: FailureAnalysis = {
      id: 'a1',
      cardId: card.id,
      // The task is gone from the card's chain: the analysis still runs, on no session lines.
      taskId: `${taskId}-gone`,
      agent: 'builder',
      failure: { kind: 'session_error', message: 'crash' } satisfies TaskFailureReason,
      status: 'analysing',
      requestedAt: 'then',
    };
    const general = createCard(
      { title: 'G', goal: 'G', work: { kind: 'general' }, tasks: [{ agent: 'builder', title: 'B' }] },
      app.cards.context(),
    );
    app.store.save({ card, events: [], analyses: [pending, { ...pending, id: 'a2', taskId: 't2', status: 'done' }] });
    app.store.save({ ...general, analyses: [{ ...pending, id: 'a3', cardId: general.card.id, taskId: 't3' }] });

    const restarted = app.make();
    restarted.onApplicationBootstrap();
    restarted.onApplicationBootstrap();
    await idle();
    expect(app.analyser.prompts).toHaveLength(1);
    expect(app.store.analyses().map((a) => a.status)).toEqual(['done', 'done', 'failed']);
    expect(ofType(app, 'prevention.failed')[0]?.message).toBe('Only repo work has a main to check');
  });
});
