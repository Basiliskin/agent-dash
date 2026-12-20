import type { TaskEvent } from '@agent-board/events';
import { checkOutcome } from '../domain/project-check.js';

/** A project check's events, as the card's trace shows them. */
export type CheckEvent = Extract<TaskEvent, { type: 'task.check_started' | 'task.check_ran' }>;

export function isCheckEvent(event: TaskEvent): event is CheckEvent {
  return event.type === 'task.check_started' || event.type === 'task.check_ran';
}

/** The project's check, started or done: "The project's check passed in 2m 5s: npm run test:e2e". */
export function checkLine(event: CheckEvent): string {
  if (event.type === 'task.check_started') return `Running the project's check outside the sandbox: ${event.command}`;
  return `The project's check ${checkOutcome(event)}: ${event.command}`;
}
