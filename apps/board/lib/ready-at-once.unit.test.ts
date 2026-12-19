import { describe, expect, it } from 'vitest';
import { BACKLOG_KIND_ROWS, readyAtOnceForm, readyAtOnceToSave, tickKind } from './ready-at-once';

describe('readyAtOnceForm', () => {
  it('is off with the user’s own cards and issue cards ticked while nothing is saved', () => {
    expect(readyAtOnceForm([])).toEqual({ on: false, kinds: ['own', 'issue'] });
  });

  it('is off with the default ticks when an older server sends no list', () => {
    expect(readyAtOnceForm(undefined)).toEqual({ on: false, kinds: ['own', 'issue'] });
  });

  it('is on with the saved kinds once the project has some', () => {
    expect(readyAtOnceForm(['prevention'])).toEqual({ on: true, kinds: ['prevention'] });
  });
});

describe('tickKind', () => {
  it('ticks a kind on or off and keeps the page’s order', () => {
    const form = { on: true, kinds: ['issue' as const] };
    expect(tickKind(form, 'own', true).kinds).toEqual(['own', 'issue']);
    expect(tickKind(form, 'issue', false).kinds).toEqual([]);
  });
});

describe('readyAtOnceToSave', () => {
  it('saves the ticked kinds while the switch is on, and none while it is off', () => {
    expect(readyAtOnceToSave({ on: true, kinds: ['own'] })).toEqual(['own']);
    expect(readyAtOnceToSave({ on: false, kinds: ['own'] })).toEqual([]);
  });
});

describe('BACKLOG_KIND_ROWS', () => {
  it('lists every kind of card that lands in Backlog once', () => {
    expect(BACKLOG_KIND_ROWS.map((r) => r.kind)).toEqual(['own', 'issue', 'finding', 'prevention', 'rules_check']);
  });
});
