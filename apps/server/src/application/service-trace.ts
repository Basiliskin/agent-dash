import type { TaskEvent } from '@agent-board/events';

/** What the server did with what a task keeps on one service. */
export type ServiceEvent = Extract<TaskEvent, { type: `task.service_${string}` }>;

/** The trace's line for it, such as "Service mysql: task_ab12… on 127.0.0.1:3306, made afresh for this run". */
export function serviceLine(event: ServiceEvent): string {
  const service = `Service ${event.service}`;
  const at = `${event.name} on ${event.host}:${String(event.port)}`;
  if (event.type === 'task.service_created') return `${service}: ${at}, made afresh for this run`;
  if (event.type === 'task.service_dropped') return `${service}: dropped ${at}`;
  const code = event.exitCode === undefined ? '' : `exit code ${String(event.exitCode)}, `;
  return `${service}: could not drop ${at}: ${code}${event.error}`;
}
