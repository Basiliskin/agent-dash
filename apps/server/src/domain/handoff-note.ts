import type { HandoffNote } from '@agent-board/events';

type Part = keyof HandoffNote;

const PARTS: readonly Part[] = ['done', 'found', 'left', 'risks'];

/** A heading line such as "## Done", "**Found**", "Left:" or "### Risks:", with optional text after it. */
const HEADING = /^\s*(?:#{1,6}\s*)?(?:\*\*)?\s*(done|found|left|risks)\s*(?:\*\*)?\s*:?\s*(?:\*\*)?\s*(.*)$/i;

export type HandoffNoteParse = { ok: true; note: HandoffNote } | { ok: false; missing: Part[] };

/** Reads the four-part handoff note a task ends with. A part that is absent or empty counts as missing. */
export function parseHandoffNote(text: string): HandoffNoteParse {
  const sections = collectSections(text);
  if (isComplete(sections)) return { ok: true, note: sections };
  return { ok: false, missing: PARTS.filter((part) => !sections[part]) };
}

function isComplete(sections: Partial<HandoffNote>): sections is HandoffNote {
  return PARTS.every((part) => sections[part]);
}

function collectSections(text: string): Partial<HandoffNote> {
  const bodies = new Map<Part, string[]>();
  let current: Part | undefined;
  for (const line of text.split('\n')) {
    const heading = HEADING.exec(line);
    if (heading) {
      // Both groups always match when the regex does.
      current = String(heading[1]).toLowerCase() as Part;
      bodies.set(current, [String(heading[2])]);
    } else if (current) {
      bodies.get(current)?.push(line);
    }
  }
  return Object.fromEntries([...bodies].map(([part, body]) => [part, body.join('\n').trim()]));
}
