import type { ChainStep, EditedChainStep } from '@agent-board/events';
import { DomainError, USER, type Card, type Change, type EventContext, type Task } from './card.js';
import { chainSteps } from './new-template.js';
import { reviewMarks } from './review-steps.js';

/**
 * Why the card's waiting tasks cannot be changed by hand, or undefined when they can: a card still on the Board, not
 * Done, with a task left to start, and no plan edits of an agent's waiting for the user, since they name those tasks.
 */
export function chainEditRefusal(card: Card): string | undefined {
  if (card.away !== undefined) return `This card cannot be edited: it is ${card.away.kind}`;
  if (card.column === 'done') return 'This card is done, so its chain can no longer change';
  if (card.proposal) return "The agent's plan edits wait for you: approve them or send the card back first";
  if (!card.tasks.some((t) => t.status === 'pending')) return 'The card has no tasks left to start';
  return undefined;
}

/**
 * The user changes the card's waiting tasks: `steps` is the whole chain as the Edit form shows it, the started tasks
 * first, as they are, then the waiting ones in their new order. A step with the id of a waiting task keeps that task,
 * with its new title and stop; given another agent, it becomes a new task. A step without an id is a new task, and a
 * waiting task no step names leaves the chain: deleted when it never ran, cancelled when it ran before a send-back
 * (it has a branch), so its earlier run keeps its agent in the trace and on the card page. Started tasks keep their order and every waiting task runs after them.
 * Refused when the card moved on since the form opened. Nothing when the chain is already like this.
 */
export function editChain(card: Card, steps: readonly EditedChainStep[], ctx: EventContext): Change | undefined {
  const refusal = chainEditRefusal(card);
  if (refusal !== undefined) throw new DomainError(refusal);
  const started = card.tasks.filter((t) => t.status !== 'pending');
  const waiting = card.tasks.filter((t) => t.status === 'pending');
  const draft = steps.slice(started.length);
  if (!started.every((task, i) => sameStarted(steps[i], task)) || !namesOnly(draft, waiting)) {
    throw new DomainError('The card has moved on since you opened Edit: close it and edit again');
  }
  if (draft.length === 0) throw new DomainError('A card needs at least one task that has not started');
  const checked = chainSteps(draft);
  const tasks = checked.map((step, i) =>
    waitingTask(
      waiting.find((t) => t.id === draft[i]?.taskId),
      step,
      ctx,
    ),
  );
  if (sameTasks(tasks, waiting)) return undefined;
  const kept = new Set(tasks.map((t) => t.id));
  const before = new Set(waiting.map((t) => t.id));
  const removed = waiting.filter((t) => !kept.has(t.id));
  return {
    card: { ...card, tasks: [...started, ...ranBefore(removed), ...tasks] },
    events: [
      {
        id: ctx.nextId(),
        type: 'card.chain_edited',
        at: ctx.at,
        cardId: card.id,
        actor: USER,
        tasks: tasks.map((t) => ({
          taskId: t.id,
          agent: t.agent,
          title: t.title,
          ...(t.checkpoint === undefined ? {} : { checkpoint: t.checkpoint }),
          ...reviewMarks(t),
        })),
        addedTaskIds: tasks.filter((t) => !before.has(t.id)).map((t) => t.id),
        removedTaskIds: removed.map((t) => t.id),
      },
    ],
  };
}

/** The removed tasks that ran before, as cancelled tasks: they stay on the card with their history. */
function ranBefore(removed: readonly Task[]): Task[] {
  return removed.filter((t) => t.branch !== undefined).map((t) => ({ ...t, status: 'cancelled' }));
}

/**
 * The step shows the started task as it is. A step that changed its stop or title was a waiting task when the form
 * opened and has started since: saving it would silently drop the user's change to it.
 */
function sameStarted(step: EditedChainStep | undefined, task: Task): boolean {
  return step?.taskId === task.id && step.title.trim() === task.title && step.checkpoint === task.checkpoint;
}

/** Every id the draft names is a waiting task's, named once. */
function namesOnly(draft: readonly EditedChainStep[], waiting: readonly Task[]): boolean {
  const ids = draft.flatMap((s) => (s.taskId === undefined ? [] : [s.taskId]));
  return new Set(ids).size === ids.length && ids.every((id) => waiting.some((t) => t.id === id));
}

/** The waiting task a step makes: the one it names, with its title and stop, or a new one for another agent. */
function waitingTask(named: Task | undefined, step: ChainStep, ctx: EventContext): Task {
  const stop = step.checkpoint === undefined ? {} : { checkpoint: step.checkpoint };
  if (named?.agent !== step.agent)
    return { id: ctx.nextId(), agent: step.agent, title: step.title, status: 'pending', ...stop };
  const task: { -readonly [K in keyof Task]: Task[K] } = { ...named, title: step.title };
  delete task.checkpoint;
  return { ...task, ...stop };
}

function sameTasks(next: readonly Task[], waiting: readonly Task[]): boolean {
  return (
    next.length === waiting.length &&
    next.every((t, i) => {
      const was = waiting[i];
      return t.id === was?.id && t.title === was.title && t.checkpoint === was.checkpoint;
    })
  );
}
