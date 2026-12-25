import type { BoardEvent } from '@agent-board/events';
import type { Card, Change, EventContext } from './card.js';
import { serviceFields, type CreatedService } from './service-created.js';
import { maskSecret } from './task-services.js';

/** The only names the server ever drops: `taskDatabaseName` of a real task id. */
const TASK_DATABASE = /^task_[0-9a-f]{16}$/;

/** What one task still keeps on one service. */
export interface KeptService extends CreatedService {
  readonly taskId: string;
}

/** Why a drop failed: the first line the command printed, or why it never ran. */
export interface DropFailure {
  readonly exitCode?: number;
  readonly error: string;
}

export function isTaskDatabaseName(name: string): boolean {
  return TASK_DATABASE.test(name);
}

/**
 * The tasks' names among what a service's `list` command printed, each once. A line is a name, or a Redis key, whose
 * name ends at the first colon. Anything else on the server is not the board's.
 */
export function listedTaskNames(lines: readonly string[]): string[] {
  return [...new Set(lines.map((line) => line.trim().replace(/:.*$/, '')).filter(isTaskDatabaseName))];
}

/** What the card's tasks still keep on services, by its events: made, and not dropped since. */
export function keptServices(history: readonly BoardEvent[]): KeptService[] {
  const kept = new Map<string, KeptService>();
  for (const event of history) {
    if (event.type !== 'task.service_created' && event.type !== 'task.service_dropped') continue;
    const { taskId, service, name, host, port } = event;
    const key = [taskId, service, host, port].join(' ');
    if (event.type === 'task.service_created') kept.set(key, { taskId, service, name, host, port });
    else kept.delete(key);
  }
  return [...kept.values()];
}

/** What a failed drop command said: its first line that is not blank, with the admin login masked. */
export function dropFailure(ran: { output: string; exitCode?: number }, admin: string): DropFailure {
  const line = ran.output.split('\n').find((l) => l.trim() !== '') ?? 'it printed nothing';
  const error = maskSecret(line.trim(), admin);
  return { ...(ran.exitCode === undefined ? {} : { exitCode: ran.exitCode }), error };
}

/** Records that the server dropped what the task kept on a service, or why it could not. The card does not change. */
export function serviceDropped(
  card: Card,
  kept: KeptService,
  failure: DropFailure | undefined,
  ctx: EventContext,
): Change {
  const fields = serviceFields(card, kept.taskId, kept, ctx);
  if (failure === undefined) return { card, events: [{ ...fields, type: 'task.service_dropped' }] };
  return { card, events: [{ ...fields, type: 'task.service_drop_failed', ...failure }] };
}
