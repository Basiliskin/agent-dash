import { describe, expect, it } from 'vitest';
import type { FailureAnalysisResult } from '@agent-board/events';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  createCard,
  moveCardToReady,
  startCard,
  type Card,
  type Change,
  type EventContext,
} from '../../domain/card.js';
import { skipRun } from '../../domain/schedule-runs.js';
import { setCardAuto, setCardAutoMerge } from '../../domain/auto.js';
import { editChain } from '../../domain/edit-chain.js';
import { finishTask, type ChainRules } from '../../domain/chain.js';
import { rejectCard } from '../../domain/review.js';
import { cardTrace } from '../../application/card-trace.js';
import { openDatabase } from './database.js';
import { SqliteCardStore } from './sqlite-card-store.js';

function context(): EventContext {
  let n = 0;
  return { at: '2026-11-13T10:00:00.000Z', nextId: () => `id-${String(++n)}-${String(Math.random())}` };
}

const RULES: ChainRules = {
  isAgent: () => true,
  workspaceFor: () => ({ sessionId: 's', worktreePath: '/w', branch: 'b' }),
  reportWritten: false,
};

function newChange() {
  return createCard(
    { title: 'T', goal: 'G', work: { kind: 'repo', repoPath: '/r' }, tasks: [{ agent: 'builder', title: 'Build' }] },
    context(),
  );
}

describe(SqliteCardStore.name, () => {
  it('keeps a task’s checkpoint and what the user decided there', () => {
    const store = new SqliteCardStore(openDatabase(':memory:'));
    const change = createCard(
      {
        title: 'T',
        goal: 'G',
        work: { kind: 'repo', repoPath: '/r' },
        tasks: [
          { agent: 'builder', title: 'Prototype', checkpoint: 'continue' },
          { agent: 'builder', title: 'Build' },
        ],
      },
      context(),
    );
    store.save(change);
    const { card } = change;
    const [first, second] = card.tasks;
    if (!first || !second) throw new Error('no tasks');
    const passed = { note: 'Go', recordBranch: 'task/p', recordUrl: 'https://github.com/o/r/tree/task/p' };
    store.save({ card: { ...card, tasks: [{ ...first, checkpointPassed: passed }, second] }, events: [] });
    expect(store.get(card.id)?.tasks.map((t) => [t.checkpoint, t.checkpointPassed])).toEqual([
      ['continue', passed],
      [undefined, undefined],
    ]);
  });

  it('keeps whether the board already asked a task’s agent to fix its final message', () => {
    const store = new SqliteCardStore(openDatabase(':memory:'));
    const change = newChange();
    store.save(change);
    const { card } = change;
    const [task] = card.tasks;
    if (!task) throw new Error('no task');
    expect(store.get(card.id)?.tasks[0]).not.toHaveProperty('fixAsked');
    store.save({ card: { ...card, tasks: [{ ...task, fixAsked: true }] }, events: [] });
    expect(store.get(card.id)?.tasks[0]?.fixAsked).toBe(true);
  });

  it('deletes the tasks a chain edit removed, or gave another agent, with the edit in one save', () => {
    const store = new SqliteCardStore(openDatabase(':memory:'));
    const ctx = context();
    const made = createCard(
      {
        title: 'T',
        goal: 'G',
        work: { kind: 'repo', repoPath: '/r' },
        tasks: [
          { agent: 'builder', title: 'Build' },
          { agent: 'reviewer', title: 'Review' },
          { agent: 'tester', title: 'Test' },
        ],
      },
      ctx,
    );
    store.save(made);
    const [build, review] = made.card.tasks;
    if (!build || !review) fail();

    const removed = editChain(made.card, [{ taskId: build.id, agent: 'builder', title: 'Build' }], ctx);
    if (!removed) fail();
    store.save(removed);
    expect(store.get(made.card.id)?.tasks.map((t) => t.id)).toEqual([build.id]);

    const swapped = editChain(removed.card, [{ taskId: build.id, agent: 'planner', title: 'Plan' }], ctx);
    if (!swapped) fail();
    store.save(swapped);
    const tasks = store.get(made.card.id)?.tasks ?? [];
    expect(tasks.map((t) => [t.agent, t.status])).toEqual([['planner', 'pending']]);
    expect(tasks[0]?.id).not.toBe(build.id);
    expect(store.history(made.card.id).filter((e) => e.type === 'card.chain_edited')).toHaveLength(2);
  });

  it('keeps a removed task that ran before a send-back as cancelled, so its trace still names its agent', () => {
    const store = new SqliteCardStore(openDatabase(':memory:'));
    const ctx = context();
    const rules: ChainRules = {
      ...RULES,
      workspaceFor: (task) => ({ sessionId: `s-${task.id}`, worktreePath: `/w/${task.id}`, branch: `task/${task.id}` }),
    };
    const note = '## Done\nDid it\n## Found\nNothing\n## Left\nNothing\n## Risks\nNone';
    let card = createCard(
      {
        title: 'T',
        goal: 'G',
        work: { kind: 'repo', repoPath: '/r' },
        tasks: [
          { agent: 'builder', title: 'Build' },
          { agent: 'reviewer', title: 'Review' },
        ],
      },
      ctx,
    ).card;
    const step = (change: Change): void => {
      store.save(change);
      card = change.card;
    };
    step({ card, events: [] });
    step(moveCardToReady(card, ctx));
    step(startCard(card, { sessionId: 's-b', worktreePath: '/w/b', branch: 'task/b' }, ctx));
    step(finishTask(card, { kind: 'succeeded', resultText: note }, ctx, rules));
    step(finishTask(card, { kind: 'succeeded', resultText: note }, ctx, rules));
    step(rejectCard(card, 'Handle errors', ctx, (agent) => agent === 'builder'));
    const [build, review] = card.tasks;
    if (!build || !review) fail();
    expect(store.get(card.id)?.tasks.map((t) => [t.status, t.branch])).toEqual([
      ['running', 'task/b'],
      ['pending', `task/${review.id}`],
    ]);

    const edited = editChain(
      card,
      [
        { taskId: build.id, agent: 'builder', title: 'Build' },
        { agent: 'checker', title: 'Check it' },
      ],
      ctx,
    );
    if (!edited) fail();
    step(edited);

    const stored = store.get(card.id) ?? fail();
    expect(stored.tasks.map((t) => [t.agent, t.status])).toEqual([
      ['builder', 'running'],
      ['reviewer', 'cancelled'],
      ['checker', 'pending'],
    ]);
    const reviewerLines = cardTrace(stored, store.history(card.id), []).filter((e) => e.taskId === review.id);
    expect(reviewerLines.map((e) => e.type)).toEqual(['task.started', 'task.finished', 'task.requeued']);
    expect(reviewerLines.every((e) => e.agent === 'reviewer')).toBe(true);
  });

  it('keeps a task’s new title once an edit to the card renamed it', () => {
    const store = new SqliteCardStore(openDatabase(':memory:'));
    const change = newChange();
    store.save(change);
    const { card } = change;
    const [task] = card.tasks;
    if (!task) throw new Error('no task');
    store.save({ card: { ...card, title: 'T2', tasks: [{ ...task, title: 'T2' }] }, events: [] });
    expect(store.get(card.id)).toMatchObject({ title: 'T2', tasks: [{ id: task.id, title: 'T2' }] });
  });

  it('keeps the questions a task waits on answers to', () => {
    const store = new SqliteCardStore(openDatabase(':memory:'));
    const change = newChange();
    store.save(change);
    const { card } = change;
    const [task] = card.tasks;
    if (!task) throw new Error('no task');
    expect(store.get(card.id)?.tasks[0]).not.toHaveProperty('questions');
    const questions = [{ text: 'Slim sidebar?\nFor example icons only.', recommended: 'No' }];
    store.save({ card: { ...card, tasks: [{ ...task, status: 'asking', questions }] }, events: [] });
    expect(store.get(card.id)?.tasks[0]).toMatchObject({ status: 'asking', questions });
  });

  it('keeps a failed task’s send-back draft, and drops it when the task runs again', () => {
    const store = new SqliteCardStore(openDatabase(':memory:'));
    const change = newChange();
    store.save(change);
    const { card } = change;
    const [task] = card.tasks;
    if (!task) throw new Error('no task');
    expect(store.get(card.id)?.tasks[0]).not.toHaveProperty('sendBackDraft');
    const sendBackDraft = {
      id: 'd1',
      status: 'written',
      requestedAt: 'now',
      comment: 'Free port 3000.',
      costUsd: 0.03,
    } as const;
    store.save({ card: { ...card, tasks: [{ ...task, status: 'failed', sendBackDraft }] }, events: [] });
    expect(store.get(card.id)?.tasks[0]).toMatchObject({ status: 'failed', sendBackDraft });
    store.save({ card: { ...card, tasks: [{ ...task, status: 'running' }] }, events: [] });
    expect(store.get(card.id)?.tasks[0]).not.toHaveProperty('sendBackDraft');
  });

  it('keeps a card’s own Auto switch, and drops it when the card follows Settings again', () => {
    const store = new SqliteCardStore(openDatabase(':memory:'));
    const made = newChange();
    store.save(made);
    expect(store.get(made.card.id)).not.toHaveProperty('auto');
    store.save(setCardAuto(made.card, false, context()));
    expect(store.get(made.card.id)?.auto).toBe(false);
    store.save(setCardAuto(made.card, true, context()));
    expect(store.get(made.card.id)?.auto).toBe(true);
    store.save(setCardAuto(made.card, null, context()));
    expect(store.get(made.card.id)).not.toHaveProperty('auto');
  });

  it('keeps a card’s strictness and its tasks’ review marks', () => {
    const store = new SqliteCardStore(openDatabase(':memory:'));
    const tasks = [
      { agent: 'builder', title: 'Build' },
      { agent: 'reviewer', title: 'Review', projectStep: true as const, strictness: 'light' as const },
    ];
    const made = createCard(
      { title: 'T', goal: 'G', work: { kind: 'repo', repoPath: '/r' }, tasks, strictness: 'strict' },
      context(),
    );
    store.save(made);
    const saved = store.get(made.card.id);
    expect(saved?.strictness).toBe('strict');
    expect(saved?.tasks.map((t) => [t.projectStep, t.strictness])).toEqual([
      [undefined, undefined],
      [true, 'light'],
    ]);
    expect(saved?.tasks[0]).not.toHaveProperty('projectStep');
    expect(store.history(made.card.id)[0]).toMatchObject({ strictness: 'strict' });
    store.save(newChange());
    expect(store.list().find((c) => c.id !== made.card.id)).not.toHaveProperty('strictness');
  });

  it('keeps whether a card sets up its project', () => {
    const store = new SqliteCardStore(openDatabase(':memory:'));
    const tasks = [{ agent: 'reviewer', title: 'Review' }];
    const work = { kind: 'repo', repoPath: '/r' } as const;
    const made = createCard({ title: 'T', goal: 'G', work, tasks, setsUpProject: true }, context());
    store.save(made);
    expect(store.get(made.card.id)?.setsUpProject).toBe(true);
    expect(store.history(made.card.id)[0]).toMatchObject({ setsUpProject: true });
    store.save(newChange());
    expect(store.list().find((c) => c.id !== made.card.id)).not.toHaveProperty('setsUpProject');
  });

  it('keeps a card’s Auto merge switch', () => {
    const store = new SqliteCardStore(openDatabase(':memory:'));
    const made = newChange();
    store.save(made);
    expect(store.get(made.card.id)).not.toHaveProperty('autoMerge');
    store.save(setCardAutoMerge(made.card, true, context()));
    expect(store.get(made.card.id)?.autoMerge).toBe(true);
    store.save(setCardAutoMerge(made.card, false, context()));
    expect(store.get(made.card.id)).not.toHaveProperty('autoMerge');
  });

  it('keeps the tool servers a task’s latest session got and skipped', () => {
    const store = new SqliteCardStore(openDatabase(':memory:'));
    const change = newChange();
    store.save(change);
    const { card } = change;
    const [task] = card.tasks;
    if (!task) throw new Error('no task');
    expect(store.get(card.id)?.tasks[0]).not.toHaveProperty('toolServers');
    const toolServers = { got: ['playwright'], skipped: [{ name: 'db', reason: 'not on for this project' }] };
    store.save({ card: { ...card, tasks: [{ ...task, status: 'running', toolServers }] }, events: [] });
    expect(store.get(card.id)?.tasks[0]).toMatchObject({ toolServers });
  });

  it('keeps whether a card is repo work or general work', () => {
    const store = new SqliteCardStore(openDatabase(':memory:'));
    const repo = newChange();
    const general = createCard(
      { title: 'G', goal: 'G', work: { kind: 'general' }, tasks: [{ agent: 'planner', title: 'Plan' }] },
      context(),
    );
    store.save(repo);
    store.save(general);
    expect(store.get(repo.card.id)?.work).toEqual({ kind: 'repo', repoPath: '/r' });
    expect(store.get(general.card.id)?.work).toEqual({ kind: 'general' });
  });

  it('keeps the issue an issue card came from, with what the server learned about it', () => {
    const store = new SqliteCardStore(openDatabase(':memory:'));
    const issue = { number: 12, url: 'https://github.com/o/r/issues/12' };
    const made = createCard(
      { title: 'I', goal: 'G', work: { kind: 'general' }, tasks: [{ agent: 'planner', title: 'P' }], issue },
      context(),
    );
    store.save(made);
    store.save({ card: { ...made.card, issue: { ...issue, left: 'closed', commentUrl: 'https://c/1' } }, events: [] });
    expect(store.get(made.card.id)?.issue).toEqual({ ...issue, left: 'closed', commentUrl: 'https://c/1' });
  });

  it('keeps a card’s own cost limit once the user raised it', () => {
    const store = new SqliteCardStore(openDatabase(':memory:'));
    const made = newChange();
    store.save(made);
    expect(store.get(made.card.id)).not.toHaveProperty('costLimitUsd');
    store.save({ card: { ...made.card, costLimitUsd: 9.5 }, events: [] });
    expect(store.get(made.card.id)?.costLimitUsd).toBe(9.5);
  });

  it('keeps a card’s attachments, with the task each send-back’s files went to', () => {
    const store = new SqliteCardStore(openDatabase(':memory:'));
    const made = newChange();
    store.save(made);
    expect(store.get(made.card.id)).not.toHaveProperty('attachments');
    const attachments = [
      { number: 1, name: 'shot.png', mediaType: 'image/png', size: 10 },
      { number: 2, name: 'log.txt', mediaType: 'text/plain', size: 3, taskId: 't1' },
    ];
    store.save({ card: { ...made.card, attachments }, events: [] });
    expect(store.get(made.card.id)?.attachments).toEqual(attachments);
  });

  it('keeps whether a card was archived or deleted, and lets a restore clear it', () => {
    const store = new SqliteCardStore(openDatabase(':memory:'));
    const made = newChange();
    store.save(made);
    expect(store.get(made.card.id)).not.toHaveProperty('away');
    const away = { kind: 'archived', at: '2026-11-16T10:00:00.000Z' } as const;
    store.save({ card: { ...made.card, away }, events: [] });
    expect(store.get(made.card.id)?.away).toEqual(away);
    store.save({ card: made.card, events: [] });
    expect(store.get(made.card.id)).not.toHaveProperty('away');
  });

  it('keeps when the card’s pull request was merged from the board', () => {
    const store = new SqliteCardStore(openDatabase(':memory:'));
    const made = newChange();
    store.save(made);
    expect(store.get(made.card.id)).not.toHaveProperty('pullRequestMergedAt');
    store.save({ card: { ...made.card, pullRequestMergedAt: '2026-11-15T10:00:00.000Z' }, events: [] });
    expect(store.get(made.card.id)?.pullRequestMergedAt).toBe('2026-11-15T10:00:00.000Z');
  });

  it('keeps which base a task resolving conflicts merges in', () => {
    const store = new SqliteCardStore(openDatabase(':memory:'));
    const made = newChange();
    store.save(made);
    expect(store.get(made.card.id)?.tasks[0]).not.toHaveProperty('updatesFrom');
    const tasks = made.card.tasks.map((t) => ({ ...t, updatesFrom: 'main' }));
    store.save({ card: { ...made.card, tasks }, events: [] });
    expect(store.get(made.card.id)?.tasks[0]?.updatesFrom).toBe('main');
  });

  it('keeps which webhook call made a card', () => {
    const store = new SqliteCardStore(openDatabase(':memory:'));
    const webhookCall = { webhook: 'build-failed', calledAt: '2026-11-14T09:00:00.000Z' };
    const made = createCard(
      { title: 'W', goal: 'G', work: { kind: 'general' }, tasks: [{ agent: 'planner', title: 'P' }], webhookCall },
      context(),
    );
    store.save(made);
    expect(store.get(made.card.id)?.webhook).toEqual({ name: 'build-failed', calledAt: '2026-11-14T09:00:00.000Z' });
  });

  it('keeps which schedule run made a card, and the run it skipped', () => {
    const store = new SqliteCardStore(openDatabase(':memory:'));
    const scheduledRun = { schedule: 'weekly', dueAt: '2026-11-16T09:00:00.000Z' };
    const made = createCard(
      { title: 'S', goal: 'G', work: { kind: 'general' }, tasks: [{ agent: 'planner', title: 'P' }], scheduledRun },
      context(),
    );
    store.save(made);
    store.save(skipRun(made.card, '2026-11-23T09:00:00.000Z', context()));
    expect(store.get(made.card.id)?.schedule).toEqual({
      name: 'weekly',
      dueAt: '2026-11-16T09:00:00.000Z',
      skippedAt: '2026-11-23T09:00:00.000Z',
    });
  });

  it('keeps the cards a task proposed, and where a ticket card came from and what blocks it', () => {
    const store = new SqliteCardStore(openDatabase(':memory:'));
    const created = newChange();
    store.save(created);
    const cardsProposal = {
      taskId: created.card.tasks[0]?.id ?? '',
      agent: 'ticket-writer',
      eventId: 'e1',
      cards: [{ title: 'A', goal: 'G', template: 'build', blockedBy: [] }],
    };
    store.save({ card: { ...created.card, cardsProposal }, events: [] });
    expect(store.get(created.card.id)?.cardsProposal).toEqual(cardsProposal);
    store.save({ card: created.card, events: [] });
    expect(store.get(created.card.id)).not.toHaveProperty('cardsProposal');
    const ticket = { cardId: created.card.id, taskId: cardsProposal.taskId, number: 2 };
    const made = createCard(
      {
        title: 'B',
        goal: 'G',
        work: { kind: 'general' },
        tasks: [{ agent: 'builder', title: 'Build' }],
        ticket,
        blockedBy: ['c1'],
      },
      context(),
    );
    store.save(made);
    expect(store.get(made.card.id)).toMatchObject({ ticket, blockedBy: ['c1'] });
  });

  it('keeps a card’s proposal until it is dropped, and returns a card’s events in order', () => {
    const store = new SqliteCardStore(openDatabase(':memory:'));
    const created = newChange();
    store.save(created);
    const proposal = {
      taskId: created.card.tasks[0]?.id ?? '',
      agent: 'builder',
      edits: [{ eventId: 'e1', edit: { kind: 'cancel_task', taskId: 'x' } as const, reason: 'r' }],
    };
    store.save({ card: { ...created.card, proposal }, events: [] });
    expect(store.get(created.card.id)?.proposal).toEqual(proposal);
    const moved = moveCardToReady(created.card, context());
    store.save(moved);
    expect(store.get(created.card.id)).not.toHaveProperty('proposal');
    expect(store.history(created.card.id).map((e) => e.type)).toEqual(['card.created', 'card.moved_to_ready']);
    expect(store.history('other')).toEqual([]);
  });

  it('saves lessons with the change that asked for them, oldest first, and updates them in place', () => {
    const store = new SqliteCardStore(openDatabase(':memory:'));
    const { card } = newChange();
    const handoffNote = { done: 'd', found: 'f', left: 'l', risks: 'r' };
    const lesson = (id: string) => ({
      id,
      cardId: card.id,
      taskId: card.tasks[0]?.id ?? '',
      agent: 'builder',
      comment: `Lesson ${id}`,
      status: 'drafting' as const,
      requestedAt: '2026-11-13T10:00:00.000Z',
      handoffNote,
    });
    store.save({ card, events: [], lessons: [lesson('b'), lesson('a')] });
    const draft = { kind: 'proposed', baseRole: 'Old', role: 'New', why: 'W', costUsd: 0.004 } as const;
    const drafted = { ...lesson('b'), status: 'proposed' as const, draft };
    store.save({ card, events: [], lessons: [drafted] });
    expect(store.lessons()).toEqual([drafted, lesson('a')]);
  });

  it('saves a new card with its task and reads it back', () => {
    const store = new SqliteCardStore(openDatabase(':memory:'));
    const { card } = newChange();
    store.save({ card, events: [] });
    expect(store.get(card.id)).toEqual(card);
    expect(store.get('missing')).toBeUndefined();
  });

  it('keeps cards in the order they were created', () => {
    const store = new SqliteCardStore(openDatabase(':memory:'));
    const first = newChange();
    const second = newChange();
    store.save(first);
    store.save(second);
    expect(store.list().map((c) => c.id)).toEqual([first.card.id, second.card.id]);
  });

  it('updates the card and task as they move, keeping workspace, handoff note and failure', () => {
    const db = openDatabase(':memory:');
    const store = new SqliteCardStore(db);
    const created = newChange();
    store.save(created);
    const ready = moveCardToReady(created.card, context());
    store.save(ready);
    const running = startCard(ready.card, { sessionId: 's', worktreePath: '/wt', branch: 'task/x' }, context());
    store.save(running);
    const fixing = finishTask(running.card, { kind: 'succeeded', resultText: 'no note' }, context(), RULES);
    store.save(fixing);
    const finished = finishTask(fixing.card, { kind: 'succeeded', resultText: 'no note' }, context(), RULES);
    store.save(finished);

    const stored = store.get(created.card.id);
    expect(stored).toEqual(finished.card);
    expect(stored?.readyAt).toBe(ready.card.readyAt);
    expect(stored?.tasks[0]).toMatchObject({
      sessionId: 's',
      branch: 'task/x',
      failure: { kind: 'handoff_note_incomplete' },
    });

    const done: Card = {
      ...finished.card,
      tasks: [{ ...(finished.card.tasks[0] ?? fail()), handoffNote: { done: 'a', found: 'b', left: 'c', risks: 'd' } }],
    };
    store.save({ card: done, events: [] });
    expect(store.get(done.id)?.tasks[0]?.handoffNote).toEqual({ done: 'a', found: 'b', left: 'c', risks: 'd' });

    const approved: Card = {
      ...done,
      pullRequestUrl: 'https://pr/1',
      tasks: done.tasks.map((t) => ({
        ...t,
        resumed: true,
        ranMs: 90_000,
        resumeRequestedAt: '2026-11-13T11:00:00.000Z',
        heldStart: { kind: 'resume' as const, prompt: 'Answer: yes' },
        bumped: true as const,
      })),
    };
    store.save({ card: approved, events: [] });
    expect(store.get(done.id)).toEqual(approved);

    const types = db
      .prepare('SELECT type FROM domain_events ORDER BY seq')
      .all()
      .map((r) => r['type']);
    expect(types).toEqual([
      'card.created',
      'card.moved_to_ready',
      'card.started',
      'task.started',
      'task.fix_requested',
      'task.failed',
      'card.review_requested',
    ]);
  });

  it('writes neither the state nor the events when any part of the save fails', () => {
    const db = openDatabase(':memory:');
    const store = new SqliteCardStore(db);
    const created = newChange();
    const duplicate = { ...created, events: [...created.events, ...created.events] };
    expect(() => {
      store.save(duplicate);
    }).toThrow();
    expect(store.get(created.card.id)).toBeUndefined();
    expect(db.prepare('SELECT COUNT(*) AS n FROM domain_events').get()?.['n']).toBe(0);
  });

  it('keeps a prevention card’s link and a failure analysis, and saves several changes at once', () => {
    const store = new SqliteCardStore(openDatabase(':memory:'));
    const failed = newChange();
    const made = createCard(
      {
        title: 'One origin',
        goal: 'G',
        work: { kind: 'repo', repoPath: '/r' },
        tasks: [{ agent: 'builder', title: 'Build' }],
        prevention: { cardId: failed.card.id, taskId: 't1', key: 'checker-browser-one-origin' },
      },
      context(),
    );
    const analysis = {
      id: 'a1',
      cardId: failed.card.id,
      taskId: 't1',
      agent: 'checker',
      failure: { kind: 'turn_limit', turns: 61, limit: 60 },
      status: 'analysing',
      requestedAt: 'then',
    } as const;
    store.save({ ...failed, analyses: [analysis] });
    expect(store.analyses()).toEqual([analysis]);
    const result: FailureAnalysisResult = {
      kind: 'done',
      made: [],
      dropped: [],
      costUsd: 0.3,
      base: 'main',
      commit: 'c',
    };
    store.saveAll([made, { card: failed.card, events: [], analyses: [{ ...analysis, status: 'done', result }] }]);
    expect(store.get(made.card.id)?.prevention).toEqual(made.card.prevention);
    expect(store.get(failed.card.id)?.prevention).toBeUndefined();
    expect(store.analyses()).toEqual([{ ...analysis, status: 'done', result }]);
  });

  it('keeps a rule check card’s merged cards as the list grows', () => {
    const store = new SqliteCardStore(openDatabase(':memory:'));
    const first = { cardId: 'm1', title: 'Add route', pullRequestUrl: 'https://github.com/o/r/pull/1' };
    const made = createCard(
      {
        title: 'Rule check',
        goal: 'G',
        work: { kind: 'repo', repoPath: '/r' },
        tasks: [{ agent: 'builder', title: 'Build' }],
        rulesCheck: { merged: [first] },
      },
      context(),
    );
    store.save(made);
    expect(store.get(made.card.id)?.rulesCheck).toEqual({ merged: [first] });
    const second = { ...first, cardId: 'm2' };
    store.save({ card: { ...made.card, goal: 'G2', rulesCheck: { merged: [first, second] } }, events: [] });
    expect(store.get(made.card.id)).toMatchObject({ goal: 'G2', rulesCheck: { merged: [first, second] } });
    const plain = newChange();
    store.save(plain);
    expect(store.get(plain.card.id)?.rulesCheck).toBeUndefined();
  });

  it('writes none of several changes when one of them fails', () => {
    const db = openDatabase(':memory:');
    const store = new SqliteCardStore(db);
    const first = newChange();
    const second = newChange();
    expect(() => {
      store.saveAll([first, { ...second, events: [...second.events, ...first.events] }]);
    }).toThrow();
    expect(store.list()).toEqual([]);
    expect(db.prepare('SELECT COUNT(*) AS n FROM domain_events').get()?.['n']).toBe(0);
  });

  it('creates the database file and its folder on disk', () => {
    const path = join(mkdtempSync(join(tmpdir(), 'board-')), 'nested', 'board.db');
    const store = new SqliteCardStore(openDatabase(path));
    const { card } = newChange();
    store.save({ card, events: [] });
    expect(new SqliteCardStore(openDatabase(path)).get(card.id)?.title).toBe('T');
  });
});

function fail(): never {
  throw new Error('expected a task');
}
