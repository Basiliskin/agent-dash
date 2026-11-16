import { describe, expect, it } from 'vitest';
import { skippedServerLine, tickRow, ticksToSave, toolServerRows } from './tool-servers';

const servers = [
  { name: 'playwright', perProject: false },
  { name: 'db', perProject: true, remote: true as const },
  { name: 'vault', perProject: true, problem: 'its header A needs B set' },
  { name: 'docs', perProject: true },
];

describe('toolServerRows', () => {
  it('lists board-wide servers as always on, per-project ones with their tick, and stale ticks last', () => {
    expect(toolServerRows(servers, ['db', 'playwright', 'old'])).toEqual([
      { name: 'playwright', kind: 'always', ticked: false },
      { name: 'db', kind: 'tick', ticked: true, note: 'remote' },
      { name: 'vault', kind: 'tick', ticked: false, note: 'its header A needs B set', broken: true },
      { name: 'docs', kind: 'tick', ticked: false },
      { name: 'playwright', kind: 'gone', ticked: true, note: 'no longer in tools/' },
      { name: 'old', kind: 'gone', ticked: true, note: 'no longer in tools/' },
    ]);
  });
});

describe('tickRow and ticksToSave', () => {
  it('ticks only per-project servers, and saves the ticked ones without stale ticks', () => {
    const rows = toolServerRows(servers, ['db', 'old']);
    const ticked = tickRow(tickRow(tickRow(rows, 'docs', true), 'db', false), 'playwright', true);
    expect(ticksToSave(ticked)).toEqual(['docs']);
    expect(ticksToSave(tickRow(ticked, 'old', false))).toEqual(['docs']);
  });
});

describe('skippedServerLine', () => {
  it('names the server and why the session did not get it', () => {
    expect(skippedServerLine({ name: 'postgres', reason: 'not on for this project' })).toBe(
      'postgres: not on for this project',
    );
  });
});
