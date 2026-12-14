/** Schedules and webhooks as the user edits them on the Schedules page. Types only. */

import type { EventId, IsoTimestamp } from './base.js';

/** The card each run or call makes, as the page edits it. */
export interface TriggerFields {
  title: string;
  goal: string;
  /** "repo" works in the project's folder (or the board's repo); "general" in a folder of its own. */
  work: 'repo' | 'general';
  /** A project's name; without one, repo work goes to the board's repo. */
  project?: string;
  /** A template; leave out for a single agent. */
  template?: string;
  /** A single agent; without a template or an agent, builder does the work. */
  agent?: string;
}

/** A schedule's file: when it runs, and its card. */
export interface ScheduleFields extends TriggerFields {
  /** Five-field cron time, in the server's time zone. */
  cron: string;
}

/** Fields every schedule or webhook event carries. Only the user changes them from the board. */
interface TriggerEventBase<TType extends string> {
  id: EventId;
  type: TType;
  at: IsoTimestamp;
  /** The file's name, without `.json`. */
  name: string;
  actor: { kind: 'user' };
}

/** The user made or changed `schedules/<name>.json`. */
export interface ScheduleSaved extends TriggerEventBase<'schedule.saved'>, ScheduleFields {
  created: boolean;
}

/** The user deleted `schedules/<name>.json`. The cards it made stay. */
export type ScheduleDeleted = TriggerEventBase<'schedule.deleted'>;

/** The user made or changed `webhooks/<name>.json`. */
export interface WebhookSaved extends TriggerEventBase<'webhook.saved'>, TriggerFields {
  created: boolean;
}

/** The user deleted `webhooks/<name>.json`, and with it any secret the board kept for it. */
export type WebhookDeleted = TriggerEventBase<'webhook.deleted'>;

/** The board made a new secret for the webhook; the old one stops working. The secret itself is never recorded. */
export type WebhookSecretMade = TriggerEventBase<'webhook.secret_made'>;

/** A restore gave the webhook the secret the board kept for it on another Mac. The secret itself is never recorded. */
export type WebhookSecretRestored = TriggerEventBase<'webhook.secret_restored'>;

export type TriggerEvent =
  ScheduleSaved | ScheduleDeleted | WebhookSaved | WebhookDeleted | WebhookSecretMade | WebhookSecretRestored;
