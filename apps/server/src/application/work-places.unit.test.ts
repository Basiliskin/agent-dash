import { describe, expect, it } from 'vitest';
import { createCard, moveCardToReady, nextTask, startCard, type Card, type Task } from '../domain/card.js';
import { killTask } from '../domain/control.js';
import { workedTask } from '../domain/review.js';
import { fakeApp, FakeWorkFolders, FakeWorkspaces } from './fakes.test.js';
import { WorkPlaces } from './work-places.js';

function places() {
  const workspaces = new FakeWorkspaces();
  const folders = new FakeWorkFolders();
  const app = fakeApp();
  return { workspaces, folders, places: new WorkPlaces(workspaces, folders, app.builds, app.taskServices) };
}

const tasks = [
  { agent: 'builder', title: 'Build' },
  { agent: 'reviewer', title: 'Review' },
];
let ids = 0;
const ctx = { at: 'now', nextId: () => `id-${String((ids += 1))}` };
const repoCard = (): Card =>
  createCard({ title: 'T', goal: 'G', work: { kind: 'repo', repoPath: '/repo' }, tasks }, ctx).card;
const generalCard = (): Card => createCard({ title: 'T', goal: 'G', work: { kind: 'general' }, tasks }, ctx).card;

function nth(card: Card, i: number): Task {
  const task = card.tasks[i];
  if (!task) throw new Error(`no task ${String(i)}`);
  return task;
}

describe(WorkPlaces.name, () => {
  it('gives each repo task its own worktree, branched from the last finished task', async () => {
    const { workspaces, places: p } = places();
    const card = repoCard();
    const first = { ...nth(card, 0), ...p.plan(card, nth(card, 0), 's1'), status: 'done' as const };
    const second = { ...nth(card, 1), ...p.plan(card, nth(card, 1), 's2'), status: 'running' as const };
    expect(first).toMatchObject({ sessionId: 's1', branch: `task/${first.id}` });
    const ran: Card = { ...card, tasks: [first, second] };
    await p.prepare(ran, workedTask(second));
    expect(workspaces.prepared).toEqual([
      { repoPath: '/repo', worktreePath: second.worktreePath, branch: second.branch, base: first.branch },
    ]);
    expect(await p.reportWritten(ran)).toBe(false);
    workspaces.branchCommits = ['abc Step'];
    expect(await p.commits(ran, workedTask(second))).toEqual(['abc Step']);
    expect(workspaces.commitBases).toEqual([first.branch]);
  });

  it('puts every general task in the card’s folder, with no branch or git, and keeps the folder', async () => {
    const { workspaces, folders, places: p } = places();
    const card = generalCard();
    const planned = card.tasks.map((t) => p.plan(card, t, 's'));
    expect(planned).toEqual([
      { sessionId: 's', worktreePath: `/work/${card.id}` },
      { sessionId: 's', worktreePath: `/work/${card.id}` },
    ]);
    const first = { ...nth(card, 0), ...p.plan(card, nth(card, 0), 's') };
    const running: Card = { ...card, tasks: [first, nth(card, 1)] };
    await p.prepare(running, workedTask(first));
    expect(folders.created).toEqual([card.id]);
    await p.removeWorktrees(running);
    expect(workspaces.prepared).toEqual([]);
    expect(workspaces.removed).toEqual([]);
    expect(await p.commits(running, workedTask(first))).toBeUndefined();
  });

  it('sets up no worktree, so runs no database steps, for a task stopped before its first service', async () => {
    const app = fakeApp();
    const { cards, launcher } = app;
    const created = cards.save(
      createCard({ title: 'T', goal: 'G', work: { kind: 'repo', repoPath: '/repo' }, tasks }, cards.context()),
    );
    const ready = cards.save(moveCardToReady(created, cards.context()));
    const card = cards.save(startCard(ready, launcher.plan(ready, nextTask(ready)), cards.context()));
    const task = workedTask(nth(card, 0));
    cards.save(killTask(cards.load(card.id), cards.context()));
    const p = new WorkPlaces(app.workspaces, app.folders, app.builds, app.taskServices);
    const mysql = { name: 'mysql', host: '127.0.0.1', port: 3306, drop: ['mysql'], create: ['mysql'], env: {} };
    const migrate = { toolchain: 'php', when: 'artisan', command: 'php', args: ['artisan', 'migrate'], env: {} };
    expect(await p.prepare(card, task, [], { services: [mysql], steps: [migrate] })).toEqual([]);
    expect(app.workspaces.prepared).toEqual([]);
    expect(app.serviceServers.ran).toEqual([]);
  });

  it('knows whether a general card’s folder holds its report', async () => {
    const { folders, places: p } = places();
    const card = generalCard();
    expect(await p.reportWritten(card)).toBe(false);
    folders.reports.add(card.id);
    expect(await p.reportWritten(card)).toBe(true);
  });
});
