import { describe, expect, it } from 'vitest';
import { createCard, type Card } from './card.js';
import { backlogCard, context } from './fixtures.test.js';
import { MAX_WEBHOOK_TEXT, openWebhookCard, sameSecret, skipWebhookCall, webhookGoal } from './webhook-calls.js';

function webhookCard(name: string, column: Card['column']): Card {
  const made = createCard(
    {
      title: 'Build failed',
      goal: 'Find why',
      work: { kind: 'general' },
      tasks: [{ agent: 'investigator', title: 'Look' }],
      webhookCall: { webhook: name, calledAt: 'T1' },
    },
    context(),
  );
  return { ...made.card, column };
}

describe('createCard from a webhook call', () => {
  it('is made by the server and keeps the call that made it', () => {
    const made = createCard(
      {
        title: 'B',
        goal: 'G',
        work: { kind: 'general' },
        tasks: [{ agent: 'builder', title: 'B' }],
        webhookCall: { webhook: 'build-failed', calledAt: 'T1' },
      },
      context(),
    );
    expect(made.card.webhook).toEqual({ name: 'build-failed', calledAt: 'T1' });
    expect(made.events[0]).toMatchObject({ actor: { kind: 'server' }, webhookCall: { webhook: 'build-failed' } });
  });
});

describe('openWebhookCard', () => {
  it('is the webhook’s newest card while it is not Done', () => {
    const open = webhookCard('build-failed', 'needs_review');
    expect(openWebhookCard('build-failed', [webhookCard('build-failed', 'done'), open])).toBe(open);
    expect(openWebhookCard('build-failed', [open, webhookCard('build-failed', 'done')])).toBeUndefined();
    expect(openWebhookCard('build-failed', [webhookCard('other', 'ready'), backlogCard()])).toBeUndefined();
  });

  it('leaves deleted cards out, so one never holds back a later call', () => {
    const deleted: Card = { ...webhookCard('build-failed', 'backlog'), away: { kind: 'deleted', at: 'T3' } };
    expect(openWebhookCard('build-failed', [webhookCard('build-failed', 'done'), deleted])).toBeUndefined();
    const open = webhookCard('build-failed', 'needs_review');
    expect(openWebhookCard('build-failed', [open, deleted])).toBe(open);
  });
});

describe('skipWebhookCall', () => {
  it('records the skipped call on the open card, which stays as it was', () => {
    const open = webhookCard('build-failed', 'running');
    const change = skipWebhookCall(open, 'T2', context());
    expect(change.card).toBe(open);
    expect(change.events[0]).toMatchObject({ type: 'card.webhook_skipped', webhook: 'build-failed', calledAt: 'T2' });
    expect(() => skipWebhookCall(backlogCard(), 'T2', context())).toThrow('was not made by a webhook');
  });
});

describe('webhookGoal', () => {
  it('adds what the caller sent to the file’s goal, and refuses too much text', () => {
    expect(webhookGoal('Find why', '  ')).toBe('Find why');
    expect(webhookGoal('Find why', ' error: x\n')).toBe('Find why\n\nThe caller sent:\n\nerror: x');
    expect(() => webhookGoal('G', 'x'.repeat(MAX_WEBHOOK_TEXT + 1))).toThrow('at most');
  });
});

describe('sameSecret', () => {
  it('matches only the exact secret', () => {
    expect(sameSecret('s3cret', 's3cret')).toBe(true);
    expect(sameSecret('s3cret', 's3creT')).toBe(false);
    expect(sameSecret('s3cret', 's3cre')).toBe(false);
    expect(sameSecret('s3cret', '')).toBe(false);
  });
});
