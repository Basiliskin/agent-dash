import type { TaskServiceCreated } from '@agent-board/events';
import { DomainError, SERVER, type Card, type Change, type EventContext } from './card.js';

/** What the server made on one service for a task: the service, the task's name there, and where it is. */
export interface CreatedService {
  readonly service: string;
  readonly name: string;
  readonly host: string;
  readonly port: number;
}

/**
 * Records that the server dropped and made afresh what the task keeps on one service. The card does not change; the
 * event is the record a later cleanup finds the task's database by, so it is recorded whatever the task's status: a
 * task the user stopped while its database was made still has that database. It never holds the password.
 */
export function serviceCreated(card: Card, taskId: string, created: CreatedService, ctx: EventContext): Change {
  return { card, events: [{ ...serviceFields(card, taskId, created, ctx), type: 'task.service_created' }] };
}

/** What every event about a task's service holds: the task, its status as it is, and where the service keeps it. */
export function serviceFields(
  card: Card,
  taskId: string,
  { service, name, host, port }: CreatedService,
  ctx: EventContext,
): Omit<TaskServiceCreated, 'type'> {
  const task = card.tasks.find((t) => t.id === taskId);
  if (task === undefined) throw new DomainError(`Card ${card.id} has no task ${taskId}`);
  return {
    id: ctx.nextId(),
    at: ctx.at,
    cardId: card.id,
    actor: SERVER,
    taskId,
    agent: task.agent,
    from: task.status,
    to: task.status,
    service,
    name,
    host,
    port,
  };
}
