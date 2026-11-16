import { describe, expect, it } from 'vitest';
import type { BoardEvent } from '@agent-board/events';
import type { Card, Task } from '../domain/card.js';
import { madeCards, specView } from './made-cards.js';

const task = (status: Task['status']) => ({ id: 't', agent: 'builder', title: 'Build', status }) as Task;
const card = (id: string, column: Card['column'], tasks: Task[] = []) =>
  ({ id, title: `Card ${id}`, column, tasks }) as unknown as Card;
const made = (at: string) => [{ at } as BoardEvent];

describe('madeCards', () => {
  it('lists the cards newest first, with when each was made and where it is', () => {
    const history = (id: string) => (id === 'a' ? made('2026-11-01T00:00:00Z') : made('2026-11-02T00:00:00Z'));
    expect(madeCards([card('a', 'done'), card('b', 'running')], history)).toEqual([
      { cardId: 'b', title: 'Card b', at: '2026-11-02T00:00:00Z', column: 'running', failed: false },
      { cardId: 'a', title: 'Card a', at: '2026-11-01T00:00:00Z', column: 'done', failed: false },
    ]);
  });

  it('marks a card a failed task holds in review, and leaves a card with no events undated', () => {
    const cards = [card('f', 'needs_review', [task('failed')]), card('d', 'done', [task('failed')])];
    const views = madeCards(cards, () => []);
    expect(views.map((v) => [v.cardId, v.at, v.failed])).toEqual([
      ['f', '', true],
      ['d', '', false],
    ]);
  });

  it('leaves out a deleted card, which shows nowhere', () => {
    const deleted = { ...card('x', 'backlog'), away: { kind: 'deleted', at: 'T' } } as Card;
    expect(madeCards([deleted, card('a', 'done')], () => []).map((v) => v.cardId)).toEqual(['a']);
  });

  it('keeps the 30 newest', () => {
    const cards = Array.from({ length: 35 }, (_, i) => card(String(i).padStart(2, '0'), 'done'));
    const views = madeCards(cards, (id) => made(`2026-11-01T00:${id}:00Z`));
    expect(views).toHaveLength(30);
    expect(views[0]?.cardId).toBe('34');
  });
});

describe('specView', () => {
  it('lists what the cards get, leaving out what the file does not say', () => {
    const work = { kind: 'repo', repoPath: '/r' } as const;
    expect(specView({ title: 'T', goal: 'G', work })).toEqual({ title: 'T', goal: 'G', work: 'repo' });
    expect(specView({ title: 'T', goal: 'G', work, project: 'shop', template: 'build', agent: 'x' })).toEqual({
      title: 'T',
      goal: 'G',
      work: 'repo',
      project: 'shop',
      template: 'build',
      agent: 'x',
    });
  });
});
