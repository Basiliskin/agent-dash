import { describe, expect, it } from 'vitest';
import {
  TRIGGER_NAME,
  scheduleFields,
  scheduleSaved,
  triggerChanged,
  triggerFields,
  triggerName,
  webhookSaved,
} from './triggers.js';

const ctx = { at: '2026-11-15T09:00:00.000Z', nextId: () => 'e1' };
const CARD = { title: 'Nightly', goal: 'Check the build', work: 'repo' as const };

describe('TRIGGER_NAME', () => {
  it('takes the names a schedule or webhook file may have', () => {
    expect(['nightly', 'build-failed2'].every((n) => TRIGGER_NAME.test(n))).toBe(true);
  });
});

describe(triggerName.name, () => {
  it('refuses a name that could not be a file’s', () => {
    expect(triggerName('nightly')).toBe('nightly');
    for (const name of ['Nightly', '../x', '2am', '', 'a b']) expect(() => triggerName(name)).toThrow('lowercase');
  });
});

describe(triggerFields.name, () => {
  it('trims the card’s fields and leaves empty optional ones out', () => {
    expect(
      triggerFields({
        title: ' Nightly ',
        goal: ' Check ',
        work: 'general',
        project: ' ',
        template: ' build ',
        agent: '',
      }),
    ).toEqual({ title: 'Nightly', goal: 'Check', work: 'general', template: 'build' });
    expect(triggerFields({ ...CARD, project: 'shop', agent: 'investigator' })).toEqual({
      ...CARD,
      project: 'shop',
      agent: 'investigator',
    });
  });

  it('refuses a card without a title or goal, or with both a template and an agent', () => {
    expect(() => triggerFields({ ...CARD, title: ' ' })).toThrow('A card needs a title');
    expect(() => triggerFields({ ...CARD, goal: '' })).toThrow('A card needs a goal');
    expect(() => triggerFields({ ...CARD, template: 'build', agent: 'builder' })).toThrow('not both');
  });
});

describe(scheduleFields.name, () => {
  it('tidies the cron time and refuses one the scheduler cannot read', () => {
    expect(scheduleFields({ ...CARD, cron: '  0  9 * * 1-5 ' })).toEqual({ cron: '0 9 * * 1-5', ...CARD });
    expect(() => scheduleFields({ ...CARD, cron: '0 9 * *' })).toThrow('five fields');
  });
});

describe('trigger events', () => {
  it('record a save with the fields written, and a delete or new secret by name alone', () => {
    const base = { id: 'e1', at: ctx.at, name: 'nightly', actor: { kind: 'user' } };
    const schedule = { ...CARD, cron: '0 9 * * *' };
    expect(scheduleSaved('nightly', schedule, true, ctx)).toEqual({
      ...base,
      type: 'schedule.saved',
      ...schedule,
      created: true,
    });
    expect(webhookSaved('nightly', CARD, false, ctx)).toEqual({
      ...base,
      type: 'webhook.saved',
      ...CARD,
      created: false,
    });
    expect(triggerChanged('webhook.secret_made', 'nightly', ctx)).toEqual({ ...base, type: 'webhook.secret_made' });
  });
});
