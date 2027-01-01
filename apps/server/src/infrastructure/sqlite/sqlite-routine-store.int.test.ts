import { describe, expect, it } from 'vitest';
import type { Briefing } from '@agent-board/events';
import { SERVER, USER } from '../../domain/card.js';
import { openDatabase } from './database.js';
import { SqliteRoutineStore } from './sqlite-routine-store.js';

const briefing = (id: string): Briefing => ({
  ...{ id, routine: 'morning', title: 'Morning', status: 'complete', startedAt: 'T1', madeAt: 'T2', summary: 'Fine' },
  ...{ needsYou: [], fyi: [], allClear: [], actions: [], notConnected: [], problems: [], costUsd: 0.2 },
});
const event = (id: string) =>
  ({ id, type: 'briefing.made', at: 'T2', routine: 'morning', actor: SERVER, briefing: briefing('b1') }) as const;

describe(SqliteRoutineStore.name, () => {
  it('keeps each routine’s run and every briefing, newest first, with its Read time', () => {
    const store = new SqliteRoutineStore(openDatabase(':memory:'));
    const making = { briefingId: 'b1', title: 'Morning', startedAt: 'T1' };
    store.save({ run: { routine: 'morning', handledAt: 'T0', making }, events: [] });
    expect(store.runs()).toEqual([{ routine: 'morning', handledAt: 'T0', making }]);
    const run = { routine: 'morning', handledAt: 'T0' };
    store.save({ run, briefings: [briefing('b1'), briefing('b2')], events: [] });
    expect(store.runs()).toEqual([run]);

    const read = { type: 'briefing.read', at: 'T3', routine: 'morning', actor: USER, briefingId: 'b1' } as const;
    store.save({ briefings: [{ ...briefing('b1'), readAt: 'T3' }], events: [{ id: 'e1', ...read }] });
    expect(store.briefings()).toEqual([briefing('b2'), { ...briefing('b1'), readAt: 'T3' }]);
    expect(store.briefing('b1')?.readAt).toBe('T3');
    expect(store.briefing('b9')).toBeUndefined();
  });

  it('gives a routine’s made briefings from a time on, from their events', () => {
    const store = new SqliteRoutineStore(openDatabase(':memory:'));
    const read = { type: 'briefing.read', routine: 'morning', actor: USER, briefingId: 'b1' } as const;
    const made = [
      { ...event('e1'), at: '2026-11-30T23:59:59.999Z' },
      { ...event('e2'), at: '2026-12-01T00:00:00.000Z' },
      { ...event('e3'), at: '2026-12-02T09:00:00.000Z', routine: 'evening' },
      { ...event('e4'), at: '2026-12-03T09:00:00.000Z' },
    ];
    store.save({ events: [...made, { id: 'e5', at: '2026-12-03T10:00:00.000Z', ...read }] });
    expect(store.madeSince('morning', '2026-12-01T00:00:00.000Z')).toEqual([made[1], made[3]]);
    expect(store.madeSince('none', '2026-12-01T00:00:00.000Z')).toEqual([]);
  });

  it('writes a briefing and its event together, or neither', () => {
    const db = openDatabase(':memory:');
    const store = new SqliteRoutineStore(db);
    store.save({ briefings: [briefing('b1')], events: [event('e1')] });
    const rows = db.prepare('SELECT type, card_id, body FROM domain_events').all();
    expect(rows).toMatchObject([{ type: 'briefing.made', card_id: 'routine:morning' }]);
    expect(JSON.parse(String(rows[0]?.['body']))).toEqual(event('e1'));

    expect(() => {
      store.save({ briefings: [briefing('b2')], events: [event('e1')] });
    }).toThrow();
    expect(store.briefings().map((b) => b.id)).toEqual(['b1']);
  });
});
