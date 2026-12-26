import type { RoutineDraft, RoutineWriterMessage, RoutineWriterReply } from '@agent-board/events';
import { SOURCE_NAMES, type SourceCheck } from './briefing.js';
import { DomainError } from './domain-error.js';
import { checkRoutine, DEFAULT_ROUTINE_COST_USD, DEFAULT_ROUTINE_MODEL } from './routines.js';

export interface RoutineWriterInput {
  /** The routine writer's role.md. */
  readonly role: string;
  /** The talk so far, oldest first; the last message is the user's. */
  readonly messages: readonly RoutineWriterMessage[];
  /** The draft as it stands on the page, with the user's own changes. */
  readonly draft?: Readonly<Record<string, unknown>>;
  readonly sources: SourceCheck;
  /** The names routine files have already. */
  readonly taken: readonly string[];
  readonly now: Date;
}

const LAYOUT = `{
  "say": "Your message to the user",
  "draft": {
    "name": "morning",
    "title": "Morning check",
    "cron": "0 9 * * 1-5",
    "instructions": "What to read and what needs the user",
    "model": "${DEFAULT_ROUTINE_MODEL}",
    "costLimitUsd": ${String(DEFAULT_ROUTINE_COST_USD)}
  }
}`;

/** What the routine writer is told for its next message: its role, what is connected, the talk and the draft. */
export function buildRoutineWriterPrompt(input: RoutineWriterInput): string {
  const { role, messages, draft, sources, taken, now } = input;
  const missing = [...sources.notConnected, ...sources.failed].map((p) => p.what);
  return `${role.trim()}

## Now

- It is ${now.toString()}. Cron times are in this time zone.
- Connected: ${sources.connected.map((source) => SOURCE_NAMES[source]).join(', ') || 'nothing yet'}.
${missing.map((what) => `- ${what}\n`).join('')}- Names already taken: ${taken.join(', ') || 'none'}.

## The talk so far

${messages.map(({ from, text }) => `${from === 'user' ? 'User' : 'You'}: ${text}`).join('\n\n')}

## The draft on the page

${draft === undefined ? 'None yet.' : JSON.stringify(draft, null, 2)}

## Your answer

Answer with your next message as exactly one JSON object in this layout, inside <reply></reply>, and nothing after it:

<reply>
${LAYOUT}
</reply>

- say: plain text, no Markdown. The page shows the draft below it, so do not repeat it.
- draft: leave it out while you are still asking, and when the draft on the page stands. Otherwise give all of it.
- name: the file's name: lowercase letters, digits and dashes, starting with a letter, and not a taken one.
- cron: five fields: minute hour day month weekday.
- The page has buttons to make a trial briefing and to save. You can do neither.`;
}

/**
 * Reads the routine writer's answer. A draft its file's reader would refuse is left out and the message says why, so
 * the user sees it and the writer finds it in the talk next time.
 */
export function readRoutineWriterReply(text: string): Omit<RoutineWriterReply, 'costUsd'> {
  const { say, draft } = parse(/<reply>([\s\S]*)<\/reply>/.exec(text)?.[1]);
  if (typeof say !== 'string' || say.trim() === '') throw unreadable();
  if (draft === undefined || draft === null) return { text: say.trim() };
  try {
    return { text: say.trim(), draft: readDraft(draft) };
  } catch (error) {
    return { text: `${say.trim()}\n\n(The draft could not be used: ${(error as Error).message})` };
  }
}

function readDraft(draft: unknown): RoutineDraft {
  if (typeof draft !== 'object') throw new DomainError('it is not an object');
  const { name, ...fields } = draft as Record<string, unknown>;
  return checkRoutine(typeof name === 'string' ? name : '', fields);
}

function parse(body = ''): { say?: unknown; draft?: unknown } {
  try {
    const value: unknown = JSON.parse(body);
    if (typeof value === 'object' && value !== null) return value;
  } catch {
    // Reported below, as for any answer that is not an object.
  }
  throw unreadable();
}

function unreadable(): DomainError {
  return new DomainError('The routine writer’s answer could not be read. Send your message again.');
}
