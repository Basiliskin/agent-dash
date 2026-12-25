import { DomainError, SERVER, type Card, type Change, type EventContext } from './card.js';

/** What the server made on one service for a task: the service, the task's name there, and where it is. */
export interface CreatedService {
  readonly service: string;
  readonly name: string;
  readonly host: string;
  readonly port: number;
}

/**
 * Records that the server dropped and made afresh what the running task keeps on one service. The card does not
 * change; the event is the record a later cleanup finds the task's database by. It never holds the password.
 */
export function serviceCreated(card: Card, taskId: string, created: CreatedService, ctx: EventContext): Change {
  const task = card.tasks.find((t) => t.id === taskId);
  if (task?.status !== 'running') throw new DomainError(`Task ${taskId} is not running`);
  const { service, name, host, port } = created;
  return {
    card,
    events: [
      {
        id: ctx.nextId(),
        type: 'task.service_created',
        at: ctx.at,
        cardId: card.id,
        actor: SERVER,
        taskId,
        agent: task.agent,
        from: 'running',
        to: 'running',
        service,
        name,
        host,
        port,
      },
    ],
  };
}
