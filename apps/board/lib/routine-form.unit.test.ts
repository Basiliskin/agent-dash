import { describe, expect, it } from 'vitest';
import { changedSinceTrial, draftForm, routineBody, routineForm } from './routine-form';

const SETTINGS = { title: 'Morning', cron: '0 9 * * 1-5', instructions: 'Reviews', model: 'sonnet', costLimitUsd: 1.5 };
const FORM = draftForm({ name: 'morning', ...SETTINGS });

describe('the routine form', () => {
  it('holds a draft or a file, and sends back what it held', () => {
    expect(FORM).toMatchObject({ name: 'morning', costLimit: '1.5' });
    expect(routineForm({ name: 'morning', settings: SETTINGS, monthSpendUsd: 0, briefings: [] })).toEqual(FORM);
    expect(routineForm({ name: 'morning', problem: 'x', monthSpendUsd: 0, briefings: [] })).toBeUndefined();
    expect(routineBody(FORM, true)).toEqual({ name: 'morning', ...SETTINGS });
    expect(routineBody(FORM, false)).toEqual(SETTINGS);
  });

  it('leaves an empty model or cost limit to the server, and lets it refuse a limit that is no number', () => {
    const body = routineBody({ ...FORM, model: ' ', costLimit: '' }, true);
    expect(body).not.toHaveProperty('model');
    expect(body).not.toHaveProperty('costLimitUsd');
    expect(JSON.stringify(routineBody({ ...FORM, costLimit: 'two' }, true))).toContain('"costLimitUsd":null');
  });

  it('says whether the draft changed since its trial', () => {
    expect(changedSinceTrial({ ...FORM, name: 'morning ' }, FORM)).toBe(false);
    expect(changedSinceTrial({ ...FORM, instructions: 'Issues' }, FORM)).toBe(true);
  });
});
