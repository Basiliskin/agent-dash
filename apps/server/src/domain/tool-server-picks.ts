import {
  DomainError,
  replaceTask,
  SERVER,
  type Card,
  type Change,
  type EventContext,
  type TaskToolServers,
} from './card.js';

/**
 * Records the tool servers a session of the running task is about to get, and those it skips, when they differ from
 * what its last session had. Nothing changes, and nothing is recorded, when they are the same.
 */
export function pickToolServers(card: Card, taskId: string, picked: TaskToolServers, ctx: EventContext): Change {
  const task = card.tasks.find((t) => t.id === taskId);
  if (task?.status !== 'running') throw new DomainError(`Task ${taskId} is not running`);
  const toolServers = { got: [...picked.got], skipped: picked.skipped.map((s) => ({ ...s })) };
  if (JSON.stringify(task.toolServers) === JSON.stringify(toolServers)) return { card, events: [] };
  return {
    card: { ...card, tasks: replaceTask(card.tasks, { ...task, toolServers }) },
    events: [
      {
        id: ctx.nextId(),
        type: 'task.tool_servers_picked',
        at: ctx.at,
        cardId: card.id,
        actor: SERVER,
        taskId,
        agent: task.agent,
        from: 'running',
        to: 'running',
        ...toolServers,
      },
    ],
  };
}
