import type { SendBackDraft, SessionLineView, TaskFailureReason } from '@agent-board/events';
import { DomainError, replaceTask, SERVER, type Card, type Change, type EventContext, type Task } from './card.js';
import { transcript } from './prevention-prompt.js';
import { reviewedTask } from './review.js';

/**
 * Failures that get no send-back draft: the user stopped the task themselves, and a card over its cost limit
 * cannot be sent back.
 */
const NO_DRAFT: ReadonlySet<TaskFailureReason['kind']> = new Set(['stopped_by_user', 'cost_limit']);

/** The most session text a draft's prompt carries; past it, the middle is left out. */
export const DRAFT_TRANSCRIPT_MAX = 40_000;

/**
 * Whether the failed task gets a send-back draft: the card waits on it in Needs review, a send-back would go to it,
 * and it failed on something sending it back can help with. Every failure gets a new draft.
 */
export function shouldDraftSendBack(card: Card, task: Task): boolean {
  return (
    card.column === 'needs_review' &&
    task.status === 'failed' &&
    task.failure !== undefined &&
    !NO_DRAFT.has(task.failure.kind) &&
    // A send-back goes to the task that proposed plan edits, or else to the failed task, the last that ran.
    (card.proposal?.taskId ?? reviewedTask(card).id) === task.id
  );
}

function base(card: Card, task: Task, draftId: string, ctx: EventContext) {
  return { id: ctx.nextId(), at: ctx.at, cardId: card.id, actor: SERVER, draftId, taskId: task.id };
}

/**
 * Asks for the failed task's send-back draft, replacing any earlier one, and returns the new draft's id. Refused when
 * `shouldDraftSendBack` says no.
 */
export function requestSendBackDraft(card: Card, task: Task, ctx: EventContext): Change & { draftId: string } {
  if (!shouldDraftSendBack(card, task) || task.failure === undefined) {
    throw new DomainError(`Task ${task.id} gets no send-back draft`);
  }
  const draft: SendBackDraft = { id: ctx.nextId(), status: 'drafting', requestedAt: ctx.at };
  return {
    draftId: draft.id,
    card: { ...card, tasks: replaceTask(card.tasks, { ...task, sendBackDraft: draft }) },
    events: [
      {
        ...base(card, task, draft.id, ctx),
        type: 'send_back.draft_requested',
        agent: task.agent,
        failure: task.failure,
      },
    ],
  };
}

/** What the drafting session came to: the comment, or why there is none. */
export type DraftOutcome =
  | { readonly kind: 'written'; readonly comment: string; readonly costUsd: number }
  | { readonly kind: 'failed'; readonly message: string; readonly costUsd?: number };

/**
 * Records the drafting session's answer. The task keeps it only while it still waits for this draft; once it was
 * sent back or failed again, only the event is recorded, with what the session cost.
 */
export function sendBackDrafted(
  card: Card,
  ref: { readonly taskId: string; readonly draftId: string },
  outcome: DraftOutcome,
  ctx: EventContext,
): Change {
  const task = card.tasks.find((t) => t.id === ref.taskId);
  if (!task) throw new DomainError(`Card ${card.id} has no task ${ref.taskId}`);
  const pending = task.sendBackDraft;
  const head = base(card, task, ref.draftId, ctx);
  const event =
    outcome.kind === 'written'
      ? { ...head, type: 'send_back.drafted' as const, comment: outcome.comment, costUsd: outcome.costUsd }
      : {
          ...head,
          type: 'send_back.draft_failed' as const,
          message: outcome.message,
          ...(outcome.costUsd === undefined ? {} : { costUsd: outcome.costUsd }),
        };
  if (pending?.id !== ref.draftId || pending.status !== 'drafting') return { card, events: [event] };
  const { id, requestedAt } = pending;
  const draft: SendBackDraft =
    outcome.kind === 'written'
      ? { id, requestedAt, status: 'written', comment: outcome.comment, costUsd: outcome.costUsd }
      : {
          id,
          requestedAt,
          status: 'failed',
          message: outcome.message,
          ...(outcome.costUsd === undefined ? {} : { costUsd: outcome.costUsd }),
        };
  return { card: { ...card, tasks: replaceTask(card.tasks, { ...task, sendBackDraft: draft }) }, events: [event] };
}

/** Every task's send-back draft still waiting on its session, to draft again when the server starts. */
export function draftsInProgress(cards: readonly Card[]): { card: Card; task: Task; draftId: string }[] {
  return cards.flatMap((card) =>
    card.tasks.flatMap((task) =>
      task.sendBackDraft?.status === 'drafting' ? [{ card, task, draftId: task.sendBackDraft.id }] : [],
    ),
  );
}

export interface SendBackPromptInput {
  readonly card: Card;
  readonly task: Task;
  /** The failed task's session lines, in order. */
  readonly lines: readonly SessionLineView[];
}

/**
 * The one-turn prompt that writes the comment the user would send back to a failed task's agent, from the failure,
 * the failed session and the handoff notes and checkpoint decisions of the tasks before it.
 */
export function buildSendBackPrompt(input: SendBackPromptInput): string {
  const { card, task, lines } = input;
  const earlier = card.tasks.slice(
    0,
    card.tasks.findIndex((t) => t.id === task.id),
  );
  return [
    `A task on the Agent Board failed. Write the comment the user sends back to its agent, "${task.agent}", so that its next run succeeds. The agent continues in the same session with your comment as its next input.`,
    '',
    'Rules:',
    '- Write as the user, to the agent: plain words, no greeting, no sign-off, at most five sentences.',
    '- Say in one clause what went wrong, from the failure and the session, then exactly what to do now.',
    '- When an earlier note or checkpoint decision settles what to build, restate that decision; the agent must not ask again.',
    '- When the session shows a waste of turns or time, such as a command run again and again, tell the agent what to do instead.',
    '- Use only facts from the material below. Do not invent files, commands or decisions.',
    '',
    `<card title="${card.title}">\n${card.goal}\n</card>`,
    ...earlier.flatMap(earlierTask),
    `<failed_task agent="${task.agent}" title="${task.title}">\n${JSON.stringify(task.failure)}\n</failed_task>`,
    `<session>\n${transcript(lines, DRAFT_TRANSCRIPT_MAX)}\n</session>`,
    '',
    'Answer with the comment inside <comment></comment> and nothing else.',
  ].join('\n');
}

function earlierTask(task: Task): string[] {
  const { handoffNote: note, checkpointPassed } = task;
  const attrs = `agent="${task.agent}" title="${task.title}"`;
  return [
    ...(note === undefined
      ? []
      : [
          `<handoff_note ${attrs}>\n## Done\n${note.done}\n## Found\n${note.found}\n## Left\n${note.left}\n## Risks\n${note.risks}\n</handoff_note>`,
        ]),
    ...(checkpointPassed === undefined
      ? []
      : [`<checkpoint_decision ${attrs}>\n${checkpointPassed.note}\n</checkpoint_decision>`]),
  ];
}

/** Reads the drafting session's answer: the text inside <comment>. An answer without one cannot be read. */
export function readSendBackDraft(text: string): string {
  const comment = /<comment>([\s\S]*?)<\/comment>/.exec(text)?.[1]?.trim();
  if (comment === undefined || comment === '') {
    throw new DomainError('The send-back drafting session’s answer could not be read');
  }
  return comment;
}
