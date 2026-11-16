import { describe, expect, it } from 'vitest';
import { saveAutoSetting } from '../../domain/auto.js';
import { openDatabase } from './database.js';
import { SqliteAutoSettingStore } from './sqlite-auto-setting-store.js';

const ctx = (id: string) => ({ at: '2026-11-16T10:00:00.000Z', nextId: () => id });

describe(SqliteAutoSettingStore.name, () => {
  it('is on until the user turns it off', () => {
    expect(new SqliteAutoSettingStore(openDatabase(':memory:')).on()).toBe(true);
  });

  it('keeps the switch, replacing it on each save, with an event in the settings stream', () => {
    const db = openDatabase(':memory:');
    const store = new SqliteAutoSettingStore(db);
    store.save(saveAutoSetting(true, false, ctx('e1')));
    expect(store.on()).toBe(false);
    store.save(saveAutoSetting(false, true, ctx('e2')));
    expect(new SqliteAutoSettingStore(db).on()).toBe(true);
    const events = db.prepare('SELECT id, type, card_id FROM domain_events ORDER BY seq').all();
    expect(events.map((e) => ({ ...e }))).toEqual([
      { id: 'e1', type: 'settings.auto_saved', card_id: 'settings' },
      { id: 'e2', type: 'settings.auto_saved', card_id: 'settings' },
    ]);
  });

  it('saves neither the switch nor the event when the event cannot be written', () => {
    const db = openDatabase(':memory:');
    const store = new SqliteAutoSettingStore(db);
    store.save(saveAutoSetting(true, false, ctx('e1')));
    expect(() => {
      store.save(saveAutoSetting(false, true, ctx('e1')));
    }).toThrow();
    expect(store.on()).toBe(false);
  });
});
