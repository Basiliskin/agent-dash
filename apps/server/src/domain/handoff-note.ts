import type { HandoffNote, ReplyAction, SuggestedReply } from '@agent-board/events';
import { readProjectSettings } from './project-setup.js';

type Part = Exclude<keyof HandoffNote, Extra>;

/** The optional sections after the four parts. */
type Extra = 'replies' | 'blocking' | 'notes' | 'settings';

const PARTS: readonly Part[] = ['done', 'found', 'left', 'risks'];

/** At most this many suggested replies are kept from one note; more are left out. */
const MAX_REPLIES = 3;

/** A heading line such as "## Done", "**Found**", "Left:" or "### Risks:", with optional text after it. */
const HEADING = /^\s*(?:#{1,6}\s*)?(?:\*\*)?\s*(done|found|left|risks)\s*(?:\*\*)?\s*:?\s*(?:\*\*)?\s*(.*)$/i;

/** A heading for an optional section, alone on its line, as strict as the Replies one. */
function headingFor(word: string): RegExp {
  return new RegExp(
    `^\\s*(?:#{1,6}\\s*(?:\\*\\*)?\\s*${word}\\s*:?\\s*(?:\\*\\*)?|\\*\\*\\s*${word}\\s*:?\\s*\\*\\*|${word}\\s*:)\\s*:?\\s*$`,
    'i',
  );
}

/**
 * The optional Replies heading, alone on its line: "## Replies", "**Replies**" or "Replies:". Stricter than the
 * four parts, so an ordinary sentence such as "Replies now show on tiles." stays in the part it is written in.
 */
const REPLIES_HEADING = headingFor('replies');

/** The optional Blocking heading. */
const BLOCKING_HEADING = headingFor('blocking');

/** The optional Notes heading: a strict review step's notes for the user. */
const NOTES_HEADING = headingFor('notes');

/** The optional Project settings heading: a setup card's last task proposing its project's settings. */
const SETTINGS_HEADING = headingFor('project settings');

/** The start of one item in a list: "- ", "* ", "1. " or "2) ". */
const ITEM = /^(\s*)(?:[-*]|\d+[.)])\s+(.*)$/;

/** One suggested reply: "- send back: Cap the retries at 5", "1. **Approve:** Fine as is". */
const REPLY =
  /^\s*(?:(?:[-*]|\d+[.)])\s+)?(?:\*\*)?\s*(approve|pass|send back|stop)\s*(?:\*\*)?\s*:\s*(?:\*\*)?\s*(.*\S)\s*$/i;

/** "pass" is how a checkpoint is approved. */
function actionOf(word: string): ReplyAction {
  if (word === 'send back') return 'send_back';
  return word === 'stop' ? 'stop' : 'approve';
}

export type HandoffNoteParse = { ok: true; note: HandoffNote } | { ok: false; missing: Part[] };

/**
 * Reads the four-part handoff note a task ends with. A part that is absent or empty counts as missing. Suggested
 * replies are optional: lines that do not read as one are left out, and the note stands without them.
 */
export function parseHandoffNote(text: string): HandoffNoteParse {
  const { replies, blocking, notes, settings, ...sections } = collectSections(text);
  if (!isComplete(sections)) return { ok: false, missing: PARTS.filter((part) => !sections[part]) };
  const read = readReplies(replies ?? '');
  const findings = readItems(blocking ?? '');
  const forUser = readItems(notes ?? '');
  const proposed = readProjectSettings(settings ?? '');
  return {
    ok: true,
    note: {
      ...sections,
      ...(read.length === 0 ? {} : { replies: read }),
      ...(findings.length === 0 ? {} : { blocking: findings }),
      ...(forUser.length === 0 ? {} : { notes: forUser }),
      ...(proposed === undefined ? {} : { settings: proposed }),
    },
  };
}

function isComplete(sections: Partial<Record<Part, string>>): sections is Record<Part, string> {
  return PARTS.every((part) => sections[part]);
}

function collectSections(text: string): Partial<Record<Part | Extra, string>> {
  const bodies = new Map<Part | Extra, string[]>();
  let current: Part | Extra | undefined;
  for (const line of text.split('\n')) {
    const heading = HEADING.exec(line);
    const extra = extraHeading(line);
    if (extra) {
      current = extra;
      bodies.set(current, []);
    } else if (heading) {
      // Both groups always match when the regex does.
      current = String(heading[1]).toLowerCase() as Part;
      bodies.set(current, [String(heading[2])]);
    } else if (current) {
      bodies.get(current)?.push(line);
    }
  }
  return Object.fromEntries([...bodies].map(([part, body]) => [part, body.join('\n').trim()]));
}

function extraHeading(line: string): Extra | undefined {
  if (REPLIES_HEADING.test(line)) return 'replies';
  if (NOTES_HEADING.test(line)) return 'notes';
  if (SETTINGS_HEADING.test(line)) return 'settings';
  return BLOCKING_HEADING.test(line) ? 'blocking' : undefined;
}

/**
 * The items of a list, each with the lines that follow it until the next item, such as a finding and its proof on
 * the line below or in a list nested under it. Only a marker no deeper than the first item's starts an item. Text
 * before the first item is left out.
 */
function readItems(body: string): string[] {
  const items: string[][] = [];
  let depth: number | undefined;
  for (const line of body.split('\n')) {
    const item = ITEM.exec(line);
    const indent = item ? String(item[1]).length : Infinity;
    if (item && indent <= (depth ?? indent)) {
      depth ??= indent;
      items.push([String(item[2])]);
    } else items.at(-1)?.push(line);
  }
  return items.map((lines) => lines.join('\n').trim()).filter((item) => item !== '');
}

function readReplies(body: string): SuggestedReply[] {
  const replies: SuggestedReply[] = [];
  for (const line of body.split('\n')) {
    const reply = REPLY.exec(line);
    if (reply) replies.push({ action: actionOf(String(reply[1]).toLowerCase()), text: String(reply[2]) });
  }
  return replies.slice(0, MAX_REPLIES);
}
