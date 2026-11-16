import type { AnsweredQuestion, BoardEvent, Question } from '@agent-board/events';
import {
  DomainError,
  SERVER,
  USER,
  replaceTask,
  requireColumn,
  reviewRequested,
  type Card,
  type Change,
  type EventContext,
  type Task,
} from './card.js';
import { workedTask, type WorkedTask } from './review.js';

// Question rounds: an agent asks the user a few questions, its task waits, and the answers continue its session.

/** At most this many questions in one round, so a round stays quick to answer. */
export const MAX_QUESTIONS = 3;

/** At most this many other answers kept for one question; more are left out. */
const MAX_ALTERNATIVES = 2;

/** How an agent asks, for its prompt. Kept next to the parser so the two cannot drift. */
export const QUESTION_INSTRUCTIONS = [
  'If you cannot do the task well without a decision only the user can make, ask instead of guessing. End your',
  'final message with a "## Questions" section in place of the handoff note: at most 3 numbered questions, most',
  'important first, each in plain words with a real example of what you mean, and under each one a line',
  '"Recommended: <the answer you would pick>". When other answers are likely, add up to 2 lines "Or: <another',
  'answer>" under it; the user can send any of them with one click. The card stops until the user answers, and the',
  'answers come back to you in this session. Ask only what you cannot find out yourself.',
];

export type QuestionsRead = { ok: true; questions: Question[] } | { ok: false; message: string };

const SECTION = /^\s*(?:#{1,6}\s*)?(?:\*\*)?\s*questions\s*(?:\*\*)?\s*:?\s*(?:\*\*)?\s*$/i;
const ANY_HEADING = /^\s*#{1,6}\s/;
const ITEM = /^\s*(?:[-*]|\d+[.)])\s+(.*)$/;
const RECOMMENDED =
  /^\s*(?:[-*]\s+)?(?:➡️\s*)?(?:\*\*)?\s*recommended(?:\s+answer)?\s*(?:\*\*)?\s*:\s*(?:\*\*)?\s*(.*)$/i;
const ALTERNATIVE = /^\s*(?:[-*]\s+)?(?:\*\*)?\s*or\s*(?:\*\*)?\s*:\s*(?:\*\*)?\s*(.*)$/i;
const NONE = /^(?:[-*]\s*)?none\.?$/i;

/**
 * Reads the "Questions" section of a task's final message. A message without it, or with "None" in it, asks
 * nothing. A question without its recommended answer, or more than three, cannot be read.
 */
export function readQuestions(text: string): QuestionsRead {
  const body = sectionBody(text);
  if (body.length === 0 || (body.length === 1 && NONE.test(String(body[0])))) return { ok: true, questions: [] };
  const items = groupItems(body);
  if (items.length > MAX_QUESTIONS) {
    return {
      ok: false,
      message: `Ask at most ${String(MAX_QUESTIONS)} questions at once, not ${String(items.length)}`,
    };
  }
  const questions: Question[] = [];
  for (const item of items) {
    const question = readQuestion(item);
    if (!question) return { ok: false, message: `The question "${String(item[0])}" has no recommended answer` };
    questions.push(question);
  }
  return { ok: true, questions };
}

/** The non-empty lines of the section, trimmed, up to the next heading; none without the section. */
function sectionBody(text: string): string[] {
  const lines = text.split('\n');
  const start = lines.findIndex((line) => SECTION.test(line));
  if (start === -1) return [];
  const after = lines.slice(start + 1);
  const length = after.findIndex((line) => ANY_HEADING.test(line));
  return (length === -1 ? after : after.slice(0, length)).map((line) => line.trim()).filter((line) => line !== '');
}

/** The section's lines grouped by question: each starts at a list item, and other lines belong to the one before. */
function groupItems(body: readonly string[]): string[][] {
  const items: string[][] = [];
  for (const line of body) {
    const item = RECOMMENDED.test(line) || ALTERNATIVE.test(line) ? null : ITEM.exec(line);
    const last = items.at(-1);
    if (item || !last) items.push([item ? String(item[1]) : line]);
    else last.push(line);
  }
  return items;
}

/**
 * One question's lines: its text, then the recommended answer, which may run over more lines, then any other
 * answers, each starting at an "Or:" line.
 */
function readQuestion(item: readonly string[]): Question | undefined {
  const at = item.findIndex((line) => RECOMMENDED.test(line));
  if (at <= 0) return undefined;
  const first = String(RECOMMENDED.exec(String(item[at]))?.[1]);
  const after = item.slice(at + 1);
  const or = after.findIndex((line) => ALTERNATIVE.test(line));
  const recommended = [first, ...(or === -1 ? after : after.slice(0, or))].join('\n').trim();
  const text = item.slice(0, at).join('\n').trim();
  if (recommended === '') return undefined;
  const alternatives = readAlternatives(or === -1 ? [] : after.slice(or)).filter((a) => a !== recommended);
  return {
    text,
    recommended,
    ...(alternatives.length === 0 ? {} : { alternatives: alternatives.slice(0, MAX_ALTERNATIVES) }),
  };
}

/** The other answers: each starts at an "Or:" line, and the lines after it belong to it. Empty ones are left out. */
function readAlternatives(lines: readonly string[]): string[] {
  const answers: string[] = [];
  for (const line of lines) {
    const or = ALTERNATIVE.exec(line);
    // `lines` starts at an "Or:" line, so a line that is not one always has an answer to belong to.
    answers.push(or ? String(or[1]) : `${String(answers.pop())}\n${line}`);
  }
  return answers.map((answer) => answer.trim()).filter((answer) => answer !== '');
}

/** running → asking: the task waits on the user's answers. `runMs` is how long the run that asked lasted. */
export function askQuestions(
  task: Task,
  questions: readonly Question[],
  runMs: number,
): { task: Task; event: (cardId: string, ctx: EventContext) => BoardEvent } {
  const { sessionId } = workedTask(task);
  const ranMs = (task.ranMs ?? 0) + Math.max(0, runMs);
  return {
    task: { ...task, status: 'asking', questions, ranMs },
    event: (cardId, ctx) => ({
      id: ctx.nextId(),
      type: 'task.asked',
      at: ctx.at,
      cardId,
      actor: { kind: 'agent', agent: task.agent, taskId: task.id },
      taskId: task.id,
      agent: task.agent,
      from: 'running',
      to: 'asking',
      sessionId,
      questions: [...questions],
      ranMs,
    }),
  };
}

/** The card's task waiting on the user's answers, if any. */
export function askingTask(card: Card): (WorkedTask & { questions: readonly Question[] }) | undefined {
  const task = card.tasks.find((t) => t.status === 'asking');
  if (!task) return undefined;
  const { questions } = task;
  if (!questions) throw new DomainError(`Task ${task.id} asks, but its questions are missing`);
  return { ...workedTask(task), questions };
}

/** Refuses a review decision while a task waits on answers: the user answers its questions, or kills it. */
export function requireNoQuestions(card: Card, action: string): void {
  if (askingTask(card)) throw new DomainError(`Cannot ${action} card ${card.id}: its agent waits on your answers`);
}

/**
 * Needs review → Running: the asking task continues its own session with the user's answers, one for each
 * question in order. Returns the answered questions, which the session's next input holds.
 */
export function answerQuestions(
  card: Card,
  answers: readonly string[],
  ctx: EventContext,
): Change & { task: WorkedTask; answered: AnsweredQuestion[] } {
  requireColumn(card, 'needs_review', 'answer the questions of');
  const task = askingTask(card);
  if (!task) throw new DomainError(`Card ${card.id} has no questions waiting on answers`);
  const { questions, sessionId } = task;
  if (answers.length !== questions.length || answers.some((a) => a.trim() === '')) {
    throw new DomainError(`Answer each of the ${String(questions.length)} questions`);
  }
  const answered = questions.map((q, i) => ({ question: q.text, answer: String(answers[i]).trim() }));
  const resumed = workedTask({ ...withoutQuestions(task), status: 'running' });
  const base = { at: ctx.at, cardId: card.id, taskId: task.id, agent: task.agent } as const;
  return {
    task: resumed,
    answered,
    card: { ...card, column: 'running', tasks: replaceTask(card.tasks, resumed) },
    events: [
      {
        ...base,
        id: ctx.nextId(),
        type: 'card.questions_answered',
        actor: USER,
        from: 'needs_review',
        to: 'running',
        answers: answered,
      },
      { ...base, id: ctx.nextId(), type: 'task.resumed', actor: SERVER, from: 'asking', to: 'running', sessionId },
    ],
  };
}

/** asking → failed: the user stops a task waiting on answers. The card waits on the failed task instead. */
export function killAskingTask(card: Card, task: Task, ctx: EventContext): Change {
  requireColumn(card, 'needs_review', 'kill');
  const killed: Task = { ...withoutQuestions(task), status: 'failed', failure: { kind: 'stopped_by_user' } };
  const killedEvent: BoardEvent = {
    ...{ id: ctx.nextId(), at: ctx.at, cardId: card.id, actor: USER, taskId: task.id, agent: task.agent },
    ...{ type: 'task.killed', from: 'asking', to: 'failed' },
  };
  const waitsOnFailure = reviewRequested(card.id, { kind: 'task_failed', taskId: task.id }, ctx);
  return {
    card: { ...card, tasks: replaceTask(card.tasks, killed) },
    events: [killedEvent, { ...waitsOnFailure, from: 'needs_review' } as BoardEvent],
  };
}

function withoutQuestions(task: Task): Task {
  const rest: { -readonly [K in keyof Task]: Task[K] } = { ...task };
  delete rest.questions;
  return rest;
}

/**
 * The input an asking task's session continues with: each question with the user's answer. `attached` lists the
 * answers' files, from `attachmentLines`.
 */
export function buildAnswersPrompt(answered: readonly AnsweredQuestion[], attached: readonly string[] = []): string {
  const pairs = answered.flatMap((a, i) => [`${String(i + 1)}. ${a.question}`, `Answer: ${a.answer}`, '']);
  return [
    'The user answered your questions:',
    '',
    ...pairs,
    ...attached,
    'Go on with the task using these answers. If you still need a decision only the user can make, ask again the',
    'same way; otherwise end your final message as the task asks, with your handoff note.',
  ].join('\n');
}
