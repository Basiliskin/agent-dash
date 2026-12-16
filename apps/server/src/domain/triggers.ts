import type { ScheduleFields, TriggerEvent, TriggerFields } from '@agent-board/events';
import { DomainError, USER, type EventContext } from './card.js';
import { parseCron } from './cron.js';

/** A schedule's or webhook's name, which is also its file's: lowercase letters, digits and dashes. */
export const TRIGGER_NAME = /^[a-z][a-z0-9-]*$/;

/** Refuses a name its file could not have. */
export function triggerName(name: string): string {
  if (!TRIGGER_NAME.test(name)) {
    throw new DomainError('A name needs lowercase letters, digits and dashes, starting with a letter');
  }
  return name;
}

/**
 * The card's fields as the user typed them, trimmed, with empty optional ones left out. A card needs a title and a
 * goal, and takes a template or an agent, not both.
 */
export function triggerFields(input: TriggerFields): TriggerFields {
  const title = input.title.trim();
  const goal = input.goal.trim();
  if (title === '') throw new DomainError('A card needs a title');
  if (goal === '') throw new DomainError('A card needs a goal');
  const optional = (key: 'project' | 'template' | 'agent') => {
    const value = input[key]?.trim() ?? '';
    return value === '' ? {} : { [key]: value };
  };
  const fields: TriggerFields = {
    title,
    goal,
    work: input.work,
    ...optional('project'),
    ...optional('template'),
    ...optional('agent'),
  };
  if (fields.template !== undefined && fields.agent !== undefined) {
    throw new DomainError('Pick a template or an agent, not both');
  }
  return fields;
}

/** A schedule's fields, with a cron time the scheduler can read. */
export function scheduleFields(input: ScheduleFields): ScheduleFields {
  const cron = input.cron.trim().split(/\s+/).join(' ');
  parseCron(cron);
  return { cron, ...triggerFields(input) };
}

/** The event for saving a schedule's file, made or changed. */
export function scheduleSaved(name: string, fields: ScheduleFields, created: boolean, ctx: EventContext): TriggerEvent {
  return { ...base('schedule.saved', name, ctx), ...fields, created };
}

/** The event for saving a webhook's file, made or changed. */
export function webhookSaved(name: string, fields: TriggerFields, created: boolean, ctx: EventContext): TriggerEvent {
  return { ...base('webhook.saved', name, ctx), ...fields, created };
}

/** The event for deleting a file, or for the board making a webhook a new secret. */
export function triggerChanged(
  type: 'schedule.deleted' | 'webhook.deleted' | 'webhook.secret_made' | 'webhook.secret_restored',
  name: string,
  ctx: EventContext,
): TriggerEvent {
  return base(type, name, ctx);
}

function base<T extends TriggerEvent['type']>(type: T, name: string, ctx: EventContext) {
  return { id: ctx.nextId(), type, at: ctx.at, name, actor: USER };
}
