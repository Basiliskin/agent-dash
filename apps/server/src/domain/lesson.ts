import type { HandoffNote, LessonDraft, LessonStatus } from '@agent-board/events';
import { DomainError, USER, type Card, type Change, type EventContext, type Lesson } from './card.js';

export interface LessonPromptInput {
  readonly agent: string;
  /** The agent's current role.md. */
  readonly role: string;
  readonly goal: string;
  readonly comment: string;
  readonly handoffNote?: HandoffNote;
}

/** The one-turn prompt that turns a rejection comment into a proposed role.md, or into "no change". */
export function buildLessonPrompt(input: LessonPromptInput): string {
  const { agent, role, goal, comment, handoffNote } = input;
  return [
    `You keep the instructions of "${agent}", an AI coding agent, short and general.`,
    `The user rejected ${agent}'s work on one task with a comment. Decide whether the comment teaches a lesson for every future task, and if it does, rewrite the instructions to teach it.`,
    '',
    'Rules:',
    "- A lesson holds beyond this one task. A comment that only corrects this task's result, such as a name, a file, a route or a wording, teaches nothing general: answer no change.",
    '- If the instructions already ask for what the comment wants, answer no change: the agent skipped a rule, the rule is not missing.',
    "- Make the smallest edit that teaches the lesson. Reword or merge an existing line rather than adding one, and keep the file's style.",
    '- Change only the instructions. If the real problem is a limit or a tool (turns, time, model, tools), say so in <note>.',
    '',
    `<task_goal>\n${goal}\n</task_goal>`,
    ...(handoffNote === undefined ? [] : [`<handoff_note>\n${noteText(handoffNote)}\n</handoff_note>`]),
    `<rejection_comment>\n${comment}\n</rejection_comment>`,
    `<current_instructions>\n${role.trim()}\n</current_instructions>`,
    '',
    'Answer with these tags and nothing else:',
    '<decision>change</decision> or <decision>no change</decision>',
    '<why>One sentence: the lesson, or why there is none.</why>',
    '<note>Only if needed: a limit or tool problem for the user to look at.</note>',
    '<instructions>The complete new instructions. Only when the decision is change.</instructions>',
  ].join('\n');
}

function noteText(note: HandoffNote): string {
  return `## Done\n${note.done}\n## Found\n${note.found}\n## Left\n${note.left}\n## Risks\n${note.risks}`;
}

/** The drafting session's answer, before its cost is added. */
export type DraftReply =
  | Omit<Extract<LessonDraft, { kind: 'proposed' }>, 'costUsd'>
  | Omit<Extract<LessonDraft, { kind: 'no_change' }>, 'costUsd'>;

/**
 * Reads the drafting session's answer. New instructions that only differ from `baseRole` in surrounding
 * whitespace count as no change. An answer without a decision and a reason, or a change without
 * instructions, cannot be read.
 */
export function readLessonDraft(text: string, baseRole: string): DraftReply {
  const decision = tag(text, 'decision')?.toLowerCase();
  const why = tag(text, 'why');
  const role = tag(text, 'instructions');
  const note = tag(text, 'note');
  const extra = note === undefined ? {} : { note };
  if (why === undefined || (decision !== 'change' && decision !== 'no change')) throw unreadable();
  if (decision === 'no change' || role === baseRole.trim()) return { kind: 'no_change', reason: why, ...extra };
  if (role === undefined) throw unreadable();
  return { kind: 'proposed', baseRole, role: `${role}\n`, why, ...extra };
}

function tag(text: string, name: string): string | undefined {
  const value = new RegExp(`<${name}>([\\s\\S]*?)</${name}>`).exec(text)?.[1]?.trim();
  return value === '' ? undefined : value;
}

function unreadable(): DomainError {
  return new DomainError('The drafting session’s answer could not be read');
}

const STATUS = { proposed: 'proposed', no_change: 'no_change', failed: 'draft_failed' } as const satisfies Record<
  LessonDraft['kind'],
  LessonStatus
>;

/** Records the drafting session's answer, or its failure, on a lesson that was drafting. */
export function lessonDrafted(card: Card, lesson: Lesson, draft: LessonDraft, ctx: EventContext): Change {
  if (lesson.status !== 'drafting') throw new DomainError(`Lesson ${lesson.id} is not drafting`);
  const base = {
    id: ctx.nextId(),
    at: ctx.at,
    cardId: card.id,
    actor: { kind: 'server' },
    lessonId: lesson.id,
    agent: lesson.agent,
  } as const;
  return {
    card,
    events: [
      draft.kind === 'failed'
        ? { ...base, type: 'lesson.draft_failed', message: draft.message }
        : {
            ...base,
            type: 'lesson.drafted',
            outcome: draft.kind,
            why: draft.kind === 'proposed' ? draft.why : draft.reason,
            costUsd: draft.costUsd,
          },
    ],
    lessons: [{ ...lesson, status: STATUS[draft.kind], draft }],
  };
}

/** A lesson the user can still act on: one waiting with a draft, no change, or a failed draft. */
type OpenLesson = Lesson & { readonly status: 'proposed' | 'no_change' | 'draft_failed' };

function requireOpen(lesson: Lesson, action: string): OpenLesson {
  if (lesson.status === 'proposed' || lesson.status === 'no_change' || lesson.status === 'draft_failed') {
    return lesson as OpenLesson;
  }
  throw new DomainError(`Cannot ${action} lesson ${lesson.id}: it is ${lesson.status}`);
}

function userEvent(card: Card, lesson: Lesson, ctx: EventContext) {
  return {
    id: ctx.nextId(),
    at: ctx.at,
    cardId: card.id,
    actor: USER,
    lessonId: lesson.id,
    agent: lesson.agent,
  } as const;
}

/**
 * Accepts a proposed change. `currentRole` is the agent's role.md as it reads now: when it is no longer the text
 * the lesson was drafted from, accepting is refused, since the draft could undo the change made since.
 * Returns the new role.md to write with the change.
 */
export function acceptLesson(
  card: Card,
  lesson: Lesson,
  currentRole: string,
  ctx: EventContext,
): Change & { role: string; lesson: Lesson } {
  const { draft } = lesson;
  if (lesson.status !== 'proposed' || draft?.kind !== 'proposed') {
    throw new DomainError(`Cannot accept lesson ${lesson.id}: it is ${lesson.status}`);
  }
  if (currentRole !== draft.baseRole) {
    throw new DomainError(`${lesson.agent}'s instructions changed since this lesson was drafted. Draft it again.`);
  }
  const accepted: Lesson = { ...lesson, status: 'accepted' };
  return {
    card,
    events: [{ ...userEvent(card, lesson, ctx), type: 'lesson.accepted', before: draft.baseRole, after: draft.role }],
    lessons: [accepted],
    role: draft.role,
    lesson: accepted,
  };
}

/** Sets a lesson aside: discards a proposal, or dismisses "no change" or a failed draft. The agent is untouched. */
export function discardLesson(card: Card, lesson: Lesson, ctx: EventContext): Change & { lesson: Lesson } {
  const open = requireOpen(lesson, 'discard');
  const discarded: Lesson = { ...lesson, status: 'discarded' };
  return {
    card,
    events: [{ ...userEvent(card, lesson, ctx), type: 'lesson.discarded', from: open.status }],
    lessons: [discarded],
    lesson: discarded,
  };
}

/** Sends a lesson back to drafting, dropping its draft, so it is drafted against the agent's current role.md. */
export function redraftLesson(card: Card, lesson: Lesson, ctx: EventContext): Change & { lesson: Lesson } {
  requireOpen(lesson, 'draft again');
  const { id, cardId, taskId, agent, comment, requestedAt, handoffNote } = lesson;
  const drafting: Lesson = {
    ...{ id, cardId, taskId, agent, comment, requestedAt, status: 'drafting' },
    ...(handoffNote === undefined ? {} : { handoffNote }),
  };
  return {
    card,
    events: [{ ...userEvent(card, lesson, ctx), type: 'lesson.redraft_requested' }],
    lessons: [drafting],
    lesson: drafting,
  };
}
