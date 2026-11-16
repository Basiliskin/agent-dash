import { describe, expect, it } from 'vitest';
import { saveAgentLimits, saveDefaultLimits, NOTHING_SAVED } from '../../domain/limits.js';
import { openDatabase } from './database.js';
import { SqliteLimitStore } from './sqlite-limit-store.js';

const ctx = (id: string) => ({ at: '2026-11-16T10:00:00.000Z', nextId: () => id });

describe(SqliteLimitStore.name, () => {
  it('has nothing saved at first', () => {
    expect(new SqliteLimitStore(openDatabase(':memory:')).saved()).toEqual(NOTHING_SAVED);
  });

  it('keeps the defaults and each agent’s limits, replacing a scope on each save, with an event in its stream', () => {
    const db = openDatabase(':memory:');
    const store = new SqliteLimitStore(db);
    store.save(saveDefaultLimits(store.saved(), { maxTurns: 50 }, ctx('e1')));
    store.save(saveDefaultLimits(store.saved(), { cardCostUsd: 8 }, ctx('e2')));
    store.save(saveAgentLimits(store.saved(), 'builder', { taskCostUsd: 2 }, ctx('e3')));

    expect(store.saved()).toEqual({ defaults: { cardCostUsd: 8 }, agents: { builder: { taskCostUsd: 2 } } });
    const events = db.prepare('SELECT id, type, card_id FROM domain_events ORDER BY seq').all();
    expect(events.map((e) => ({ ...e }))).toEqual([
      { id: 'e1', type: 'limits.saved', card_id: 'limits' },
      { id: 'e2', type: 'limits.saved', card_id: 'limits' },
      { id: 'e3', type: 'limits.saved', card_id: 'limits:builder' },
    ]);
  });

  it('saves neither the limits nor the event when the event cannot be written', () => {
    const db = openDatabase(':memory:');
    const store = new SqliteLimitStore(db);
    store.save(saveDefaultLimits(NOTHING_SAVED, { maxTurns: 50 }, ctx('same')));
    expect(() => {
      store.save(saveDefaultLimits(store.saved(), { maxTurns: 60 }, ctx('same')));
    }).toThrow();
    expect(store.saved().defaults).toEqual({ maxTurns: 50 });
  });
});
