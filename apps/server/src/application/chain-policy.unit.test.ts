import { describe, expect, it } from 'vitest';
import { createCard, type Card, type Task } from '../domain/card.js';
import { workedTask } from '../domain/review.js';
import { CardCost, Catalogs, ChainPolicy, changesFiles } from './chain-policy.js';
import { fakeApp, type FakeApp } from './fakes.test.js';
import { WorkPlaces } from './work-places.js';

function cardWithTwoRuns(app = fakeApp()): { app: FakeApp; card: Card } {
  const tasks = [
    { agent: 'builder', title: 'Build' },
    { agent: 'reviewer', title: 'Review' },
  ];
  const card = createCard(
    { title: 'T', goal: 'G', work: { kind: 'repo', repoPath: '/repo' }, tasks },
    app.cards.context(),
  ).card;
  const ran = card.tasks.map((t, i): Task => ({
    ...t,
    ...app.policy.workspace(card, t),
    status: i === 0 ? 'done' : 'running',
  }));
  return { app, card: { ...card, tasks: ran } };
}

describe(ChainPolicy.name, () => {
  it('plans a workspace in a new session', () => {
    const { app, card } = cardWithTwoRuns();
    expect(card.tasks[0]).toMatchObject({ sessionId: 'id-5', worktreePath: `/wt/${String(card.tasks[0]?.id)}` });
    expect(app.workspaces.prepared).toEqual([]);
  });

  it('prepares a later task’s worktree from the previous task’s branch', async () => {
    const { app, card } = cardWithTwoRuns();
    const [first, second] = card.tasks;
    if (!first || !second) throw new Error('two tasks');
    await app.policy.prepare(card, workedTask(second));
    await app.policy.prepare(card, workedTask(first));
    expect(app.workspaces.prepared).toEqual([
      {
        repoPath: '/repo',
        worktreePath: second.worktreePath,
        branch: second.branch,
        base: first.branch,
      },
      { repoPath: '/repo', worktreePath: first.worktreePath, branch: first.branch },
    ]);
  });

  it('removes every worktree, ignoring ones that cannot be removed', async () => {
    const { app, card } = cardWithTwoRuns();
    await app.policy.removeWorktrees({
      ...card,
      tasks: [...card.tasks, { id: 'x', agent: 'a', title: 't', status: 'pending' }],
    });
    expect(app.workspaces.removed).toHaveLength(2);
    app.workspaces.failRemove = true;
    await expect(app.policy.removeWorktrees(card)).resolves.toBeUndefined();
  });

  it('removes nothing for general work, which has no worktrees', async () => {
    const { app, card } = cardWithTwoRuns();
    await app.policy.removeWorktrees({ ...card, work: { kind: 'general' } });
    expect(app.workspaces.removed).toEqual([]);
  });

  it('knows which agents exist and which can change files, treating unreadable agents as none', async () => {
    const { app, card } = cardWithTwoRuns();
    const rules = await app.policy.rules(card);
    expect([rules.isAgent('reviewer'), rules.isAgent('ghost')]).toEqual([true, false]);
    expect(rules.workspaceFor(workedTask(card.tasks[0] ?? ({} as Task))).branch).toMatch(/^task\//);
    const canChange = await app.policy.canChangeFiles();
    expect([canChange('builder'), canChange('reviewer')]).toEqual([true, false]);
    expect([rules.changesFiles?.('builder'), rules.changesFiles?.('reviewer')]).toEqual([true, false]);
    app.agents.findings.add('reviewer');
    const finding = await app.policy.rules(card);
    expect([finding.cardsKind?.('reviewer'), finding.cardsKind?.('builder')]).toEqual(['findings', 'tickets']);
    app.agents.failList = true;
    expect((await app.policy.rules(card)).isAgent('builder')).toBe(false);
  });

  it('gives the checkpoint a plan edit’s new task gets from its agent’s default', async () => {
    const { app, card } = cardWithTwoRuns();
    app.agents.stops.add('investigator');
    const rules = await app.policy.rules(card);
    expect([rules.checkpointOf?.('investigator'), rules.checkpointOf?.('builder')]).toEqual(['fresh', undefined]);
  });

  it('counts an agent with a writing tool as one that changes files', () => {
    const profile = { name: 'a', role: 'r', maxTurns: 1, timeLimitMinutes: 1, mcp: [] };
    expect(changesFiles({ ...profile, tools: ['Read', 'Write'] })).toBe(true);
    expect(changesFiles({ ...profile, tools: ['Read', 'Bash'] })).toBe(false);
  });
});

describe('ChainPolicy cost limit', () => {
  it('gives the most a card may spend: its own limit once raised, else the default from the cost settings', () => {
    const app = fakeApp();
    expect(app.policy.costLimitUsd({})).toBe(5);
    expect(app.policy.costLimitUsd({ costLimitUsd: 9 })).toBe(9);
    const policy = new ChainPolicy(
      new Catalogs(app.agents, app.templates),
      new WorkPlaces(app.workspaces, app.folders, app.builds, app.taskServices),
      app.cards,
      new CardCost({ cardCostUsd: () => 12 }, app.log),
    );
    expect(policy.costLimitUsd({})).toBe(12);
  });

  it('refuses another session past the card’s own limit, not past the default once raised', () => {
    const { app, card } = cardWithTwoRuns();
    app.log.append({
      cardId: card.id,
      taskId: 't',
      at: '2026-11-13T10:00:00.000Z',
      raw: '{}',
      summaries: [{ kind: 'result', text: 'ok', costUsd: 6 }],
    });
    expect(() => {
      app.policy.requireCostRoom(card);
    }).toThrow("raise the card's limit to go on");
    expect(() => {
      app.policy.requireCostRoom({ ...card, costLimitUsd: 8 });
    }).not.toThrow();
  });
});

describe('ChainPolicy task cost limit', () => {
  it('gives the agent’s task cost limit now, or none when it has none or cannot be read', async () => {
    const app = fakeApp();
    app.agents.taskCost.set('builder', 2);
    expect(await app.policy.taskCostLimitUsd('builder')).toBe(2);
    expect(await app.policy.taskCostLimitUsd('reviewer')).toBeUndefined();
    expect(await app.policy.taskCostLimitUsd('ghost')).toBeUndefined();
  });
});
