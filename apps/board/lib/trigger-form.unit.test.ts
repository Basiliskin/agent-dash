import { describe, expect, it } from 'vitest';
import type { ScheduleView, WebhookView } from '@agent-board/events';
import { cronHint, nameProblem, newTriggerForm, triggerBody, triggerForm } from './trigger-form';

const schedule: ScheduleView = {
  name: 'nightly',
  cron: '0 2 * * *',
  title: 'Check deps',
  goal: 'List outdated packages',
  work: 'general',
  agent: 'investigator',
  project: 'shop',
  nextRuns: [],
  cards: [],
};
const webhook: WebhookView = { name: 'build-failed', title: 'Build failed', goal: 'Find why', work: 'repo', cards: [] };

describe('newTriggerForm', () => {
  it('starts a schedule on Mondays at 9 and a webhook without a time, both with the build template', () => {
    expect(newTriggerForm('schedule')).toEqual({
      kind: 'schedule',
      name: '',
      cron: '0 9 * * 1',
      title: '',
      goal: '',
      general: false,
      project: '',
      choice: 'template:build',
    });
    expect(newTriggerForm('webhook')).toMatchObject({ kind: 'webhook', cron: '' });
  });
});

describe('triggerForm', () => {
  it('fills the form from what the server read of the file', () => {
    expect(triggerForm(schedule)).toEqual({
      kind: 'schedule',
      name: 'nightly',
      cron: '0 2 * * *',
      title: 'Check deps',
      goal: 'List outdated packages',
      general: true,
      project: 'shop',
      choice: 'agent:investigator',
    });
    expect(triggerForm(webhook)).toMatchObject({ kind: 'webhook', cron: '', general: false, project: '', choice: '' });
    expect(triggerForm({ ...webhook, template: 'build' }).choice).toBe('template:build');
  });
});

describe('triggerBody', () => {
  it('names a new file, leaves an edit’s name to its address, and picks a template, an agent or neither', () => {
    expect(triggerBody({ ...triggerForm(schedule), name: ' nightly ' }, true)).toEqual({
      name: 'nightly',
      cron: '0 2 * * *',
      title: 'Check deps',
      goal: 'List outdated packages',
      work: 'general',
      project: 'shop',
      agent: 'investigator',
    });
    expect(triggerBody(triggerForm({ ...webhook, template: 'build' }), false)).toEqual({
      title: 'Build failed',
      goal: 'Find why',
      work: 'repo',
      template: 'build',
    });
    expect(triggerBody(triggerForm(webhook), false)).not.toHaveProperty('agent');
  });
});

describe('nameProblem', () => {
  it('takes lowercase letters, digits and dashes, starting with a letter', () => {
    expect(nameProblem('build-failed2')).toBeUndefined();
    expect(nameProblem('Build')).toContain('Lowercase');
    expect(nameProblem('2am')).toContain('starting with a letter');
  });
});

describe('cronHint', () => {
  it('says the time in words, notes a shape it cannot word, and says how to write one', () => {
    expect(cronHint('0 9 * * 1')).toBe('Mondays at 09:00');
    expect(cronHint('0 9 * 1 *')).toBe('The server checks this time when you save');
    expect(cronHint('daily')).toContain('Five fields');
  });
});
