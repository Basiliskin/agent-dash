import { describe, expect, it } from 'vitest';
import type { BacklogCardKind } from '@agent-board/events';
import { createCard, moveCardToReady, type Card, type Change } from './card.js';
import { context, laterContext } from './fixtures.test.js';
import { createProject, type Project } from './project.js';
import { backlogKind, readyAtOnce, waitInBacklog } from './ready-at-once.js';

const TASKS = [{ agent: 'builder', title: 'Add route' }];

function made(more: Partial<Card> = {}, projectId: string | null = 'p1'): Change {
  const input = { title: 'Add route', goal: 'Add GET /hello', tasks: TASKS };
  const change = createCard(
    { ...input, work: { kind: 'repo', repoPath: '/repo' }, ...(projectId === null ? {} : { projectId }) },
    context(),
  );
  return { ...change, card: { ...change.card, ...more } };
}

function project(readyAtOnce: readonly BacklogCardKind[]): Project {
  const { project } = createProject({ name: 'shop', description: '', folder: '/repo' }, context());
  return { ...project, id: 'p1', readyAtOnce };
}

/** A link of any kind: only whether the card has one matters here. */
const some = {} as never;

describe('backlogKind', () => {
  it('names each kind of card that waits in Backlog when made', () => {
    const card = made().card;
    expect(backlogKind(card)).toBe('own');
    expect(backlogKind({ ...card, issue: some })).toBe('issue');
    expect(backlogKind({ ...card, prevention: some })).toBe('prevention');
    expect(backlogKind({ ...card, rulesCheck: some })).toBe('rules_check');
    expect(backlogKind({ ...card, ticket: some })).toBe('finding');
  });

  it('gives no kind to a ticket card with blockers, or a schedule’s or webhook’s card', () => {
    const card = made().card;
    expect(backlogKind({ ...card, ticket: some, blockedBy: ['c1'] })).toBeUndefined();
    expect(backlogKind({ ...card, schedule: some })).toBeUndefined();
    expect(backlogKind({ ...card, webhook: some })).toBeUndefined();
  });
});

describe('readyAtOnce', () => {
  it('moves a new card its project starts at once to Ready, as the server, in the same change', () => {
    const change = made();
    const ready = readyAtOnce(change, () => project(['own', 'issue']), laterContext());
    expect(ready.card).toMatchObject({ column: 'ready', readyAt: '2026-11-13T11:00:00.000Z' });
    expect(ready.events.map((e) => e.type)).toEqual(['card.created', 'card.moved_to_ready']);
    expect(ready.events[1]).toMatchObject({ actor: { kind: 'server' }, from: 'backlog', to: 'ready', byProject: true });
  });

  it('leaves a kind the project did not tick, and every card when the setting is off, in Backlog', () => {
    const issue = made({ issue: some });
    expect(readyAtOnce(issue, () => project(['own']), laterContext())).toBe(issue);
    const own = made();
    expect(readyAtOnce(own, () => project([]), laterContext())).toBe(own);
  });

  it('leaves a card with no project, a project that is gone, and a card with no kind alone', () => {
    const loose = made({}, null);
    expect(readyAtOnce(loose, () => project(['own']), laterContext())).toBe(loose);
    const orphan = made();
    expect(readyAtOnce(orphan, () => undefined, laterContext())).toBe(orphan);
    const blocked = made({ ticket: some, blockedBy: ['c1'] });
    expect(readyAtOnce(blocked, () => project(['finding']), laterContext())).toBe(blocked);
  });

  it('leaves a card marked to wait in Backlog there, saying why on its creation', () => {
    const held = waitInBacklog(made({ issue: some }), 'opened by a stranger');
    expect(held.events[0]).toMatchObject({ type: 'card.created', waitsInBacklog: 'opened by a stranger' });
    expect(readyAtOnce(held, () => project(['issue']), laterContext())).toBe(held);
    const own = made();
    const other = { ...own, card: { ...own.card, id: 'other' } };
    expect(waitInBacklog(other, 'why').events[0]).not.toHaveProperty('waitsInBacklog');
  });

  it('leaves a change that makes no card, or makes one already in Ready, as it is', () => {
    const { card } = made();
    const later = { card, events: [] };
    expect(readyAtOnce(later, () => project(['own']), laterContext())).toBe(later);
    const created = made();
    const moved = moveCardToReady(created.card, laterContext());
    const scheduled = { card: moved.card, events: [...created.events, ...moved.events] };
    expect(readyAtOnce(scheduled, () => project(['own']), laterContext())).toBe(scheduled);
  });
});
