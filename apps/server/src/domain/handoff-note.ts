import type { HandoffNote, ReplyAction, SuggestedReply } from '@agent-board/events';

type Part = Exclude<keyof HandoffNote, 'replies'>;

const PARTS: readonly Part[] = ['done', 'found', 'left', 'risks'];

/** At most this many suggested replies are kept from one note; more are left out. */
const MAX_REPLIES = 3;

/** A heading line such as "## Done", "**Found**", "Left:" or "### Risks:", with optional text after it. */
const HEADING = /^\s*(?:#{1,6}\s*)?(?:\*\*)?\s*(done|found|left|risks)\s*(?:\*\*)?\s*:?\s*(?:\*\*)?\s*(.*)$/i;

/**
 * The optional Replies heading, alone on its line: "## Replies", "**Replies**" or "Replies:". Stricter than the
 * four parts, so an ordinary sentence such as "Replies now show on tiles." stays in the part it is written in.
 */
const REPLIES_HEADING =
  /^\s*(?:#{1,6}\s*(?:\*\*)?\s*replies\s*:?\s*(?:\*\*)?|\*\*\s*replies\s*:?\s*\*\*|replies\s*:)\s*:?\s*$/i;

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
  const { replies, ...sections } = collectSections(text);
  if (!isComplete(sections)) return { ok: false, missing: PARTS.filter((part) => !sections[part]) };
  const read = readReplies(replies ?? '');
  return { ok: true, note: read.length === 0 ? sections : { ...sections, replies: read } };
}

function isComplete(sections: Partial<Record<Part, string>>): sections is Record<Part, string> {
  return PARTS.every((part) => sections[part]);
}

function collectSections(text: string): Partial<Record<Part | 'replies', string>> {
  const bodies = new Map<Part | 'replies', string[]>();
  let current: Part | 'replies' | undefined;
  for (const line of text.split('\n')) {
    const heading = HEADING.exec(line);
    if (REPLIES_HEADING.test(line)) {
      current = 'replies';
      bodies.set(current, []);
    } else if (heading) {
      // Both groups always match when the regex does.
      current = String(heading[1]).toLowerCase() as Part | 'replies';
      bodies.set(current, [String(heading[2])]);
    } else if (current) {
      bodies.get(current)?.push(line);
    }
  }
  return Object.fromEntries([...bodies].map(([part, body]) => [part, body.join('\n').trim()]));
}

function readReplies(body: string): SuggestedReply[] {
  const replies: SuggestedReply[] = [];
  for (const line of body.split('\n')) {
    const reply = REPLY.exec(line);
    if (reply) replies.push({ action: actionOf(String(reply[1]).toLowerCase()), text: String(reply[2]) });
  }
  return replies.slice(0, MAX_REPLIES);
}
