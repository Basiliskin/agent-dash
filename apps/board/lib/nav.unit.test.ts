import { describe, expect, it } from 'vitest';
import { NAV_PAGES, activePage, capacityShort } from './nav';

describe('NAV_PAGES', () => {
  it('lists every page once, the Board first', () => {
    expect(NAV_PAGES.map((p) => p.id)).toEqual([
      'board',
      'archive',
      'projects',
      'fleet',
      'stats',
      'agents',
      'schedules',
      'settings',
      'help',
    ]);
  });
});

describe('activePage', () => {
  it('finds the page a path belongs to, and its sub-paths', () => {
    expect(activePage('/fleet')).toBe('fleet');
    expect(activePage('/agents/builder')).toBe('agents');
    expect(activePage('/archive')).toBe('archive');
    expect(activePage('/help')).toBe('help');
    expect(activePage('/stats')).toBe('stats');
  });

  it('counts the Board, a card page and unknown paths as the Board', () => {
    expect(activePage('/')).toBe('board');
    expect(activePage('/cards/c-1')).toBe('board');
    expect(activePage('/fleetwide')).toBe('board');
  });
});

describe('capacityShort', () => {
  it('shows running out of the limit, with a mark while new starts wait', () => {
    expect(capacityShort({ running: 2, limit: 3, usageHold: 0.8, heldForUsage: false })).toBe('2/3');
    expect(capacityShort({ running: 3, limit: 3, usageHold: 0.8, heldForUsage: true })).toBe('3/3 !');
  });
});
