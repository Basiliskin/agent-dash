import type { CardDetailView, CheckpointThen, EditedChainStep, TaskStatus, TemplateView } from '@agent-board/events';
import { stepTitle } from './chain-composer';

/**
 * One task of the chain in a card's Edit form. A task that has started is locked: it stays where it is, as it is,
 * and nothing can go before it. `key` names the step while it is dragged and drawn, new ones included.
 */
export interface DraftStep {
  readonly key: string;
  /** The card's task this step keeps; none for a task added in the form. */
  readonly taskId?: string;
  readonly agent: string;
  readonly title: string;
  readonly checkpoint?: CheckpointThen;
  /** The status of a task that has started; absent for one that has not. */
  readonly started?: TaskStatus;
}

type ChainCard = Pick<CardDetailView, 'column' | 'tasks' | 'proposal'>;

/**
 * Why the card's waiting tasks cannot be changed, or undefined when they can: as the server decides, a card not
 * Done with a task left to start and no plan edits of an agent's waiting for the user. The server also refuses an
 * archived card, but only Done cards can be archived, so the Done check covers it.
 */
export function chainEditRefusal(card: ChainCard): string | undefined {
  if (card.column === 'done') return 'This card is done, so its chain can no longer change';
  if (card.proposal) return "The agent's plan edits wait for you: approve them or send the card back first";
  if (!card.tasks.some((t) => t.status === 'pending')) return 'The card has no tasks left to start';
  return undefined;
}

/** The card's chain to edit: the tasks that have started first, as the server keeps them, then the waiting ones. */
export function chainDraft(card: Pick<CardDetailView, 'tasks'>): DraftStep[] {
  const steps = card.tasks.map((t): DraftStep => ({
    key: t.id,
    taskId: t.id,
    agent: t.agent,
    title: t.title,
    ...(t.checkpoint === undefined ? {} : { checkpoint: t.checkpoint }),
    ...(t.status === 'pending' ? {} : { started: t.status }),
  }));
  return [...steps.filter((s) => s.started !== undefined), ...steps.filter((s) => s.started === undefined)];
}

/** The first place a waiting task can take: right after the last task that has started. */
export function firstFree(steps: readonly DraftStep[]): number {
  return steps.filter((s) => s.started !== undefined).length;
}

/** Puts a new step for the agent at `at`, or right after the started tasks if `at` is before them. */
export function insertStep(
  steps: readonly DraftStep[],
  at: number,
  agent: string,
  templates: readonly TemplateView[],
): DraftStep[] {
  const added: DraftStep = { key: newKey(steps), agent, title: stepTitle(agent, templates) };
  const index = Math.max(at, firstFree(steps));
  return settled([...steps.slice(0, index), added, ...steps.slice(index)]);
}

/**
 * Moves a waiting step into the gap `slot`, counted before the move: 0 is before the first step and `steps.length`
 * after the last, as the + between steps are. A started step, or a gap before a started step, changes nothing.
 */
export function moveStep(steps: readonly DraftStep[], from: number, slot: number): DraftStep[] {
  const moved = steps[from];
  if (moved === undefined || moved.started !== undefined || slot < firstFree(steps) || slot > steps.length) {
    return [...steps];
  }
  const rest = steps.filter((_, i) => i !== from);
  const to = slot > from ? slot - 1 : slot;
  return settled([...rest.slice(0, to), moved, ...rest.slice(to)]);
}

/** Gives a waiting step another agent, and that agent's usual title, such as "Check it in a browser". */
export function swapAgent(
  steps: readonly DraftStep[],
  index: number,
  agent: string,
  templates: readonly TemplateView[],
): DraftStep[] {
  return steps.map((s, i) =>
    i === index && s.started === undefined && s.agent !== agent
      ? { ...s, agent, title: stepTitle(agent, templates) }
      : s,
  );
}

/** Takes a waiting step out; the step left last stops being a stop. */
export function removeAt(steps: readonly DraftStep[], index: number): DraftStep[] {
  return settled(steps.filter((s, i) => i !== index || s.started !== undefined));
}

/** Makes a waiting step stop the card after it, the next task starting fresh, or no longer stop. Never the last. */
export function toggleStop(steps: readonly DraftStep[], index: number): DraftStep[] {
  return settled(
    steps.map((s, i) => {
      if (i !== index || s.started !== undefined) return s;
      return s.checkpoint === undefined ? { ...s, checkpoint: 'fresh' as const } : withoutStop(s);
    }),
  );
}

/** Whether the step can be dragged, moved or removed: it has not started. */
export function isWaiting(step: DraftStep): boolean {
  return step.started === undefined;
}

/** What the server is sent: the whole chain, each step naming the task it keeps. */
export function editedChain(steps: readonly DraftStep[]): EditedChainStep[] {
  return steps.map((s) => ({
    ...(s.taskId === undefined ? {} : { taskId: s.taskId }),
    agent: s.agent,
    title: s.title,
    ...(s.checkpoint === undefined ? {} : { checkpoint: s.checkpoint }),
  }));
}

/** Whether the draft differs from the card's chain: steps added, removed, moved, or given another agent or stop. */
export function chainChanged(card: Pick<CardDetailView, 'tasks'>, steps: readonly DraftStep[]): boolean {
  return JSON.stringify(editedChain(chainDraft(card))) !== JSON.stringify(editedChain(steps));
}

/** Why the draft cannot be saved, or undefined: a card needs a task that has not started. */
export function chainProblem(steps: readonly DraftStep[]): string | undefined {
  return steps.some(isWaiting) ? undefined : 'A card needs at least one task that has not started';
}

/** The last step is never a stop: the card stops there anyway. A started one keeps what it had. */
function settled(steps: DraftStep[]): DraftStep[] {
  const last = steps.at(-1);
  if (last?.checkpoint === undefined || last.started !== undefined) return steps;
  return [...steps.slice(0, -1), withoutStop(last)];
}

function withoutStop(step: DraftStep): DraftStep {
  const rest: { -readonly [K in keyof DraftStep]: DraftStep[K] } = { ...step };
  delete rest.checkpoint;
  return rest;
}

/** A key no step has yet. */
function newKey(steps: readonly DraftStep[]): string {
  let n = steps.length + 1;
  while (steps.some((s) => s.key === `new-${String(n)}`)) n += 1;
  return `new-${String(n)}`;
}
