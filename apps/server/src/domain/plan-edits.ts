import type { NewTask } from '@agent-board/events';

/**
 * One plan edit as the agent wrote it, naming tasks by their number in the chain (1 is the first task).
 * The chain resolves the numbers to tasks; see `resolvePlanEdits`.
 */
export type WrittenEdit =
  | { kind: 'add'; task: NewTask; after?: number; reason: string }
  | { kind: 'split'; position: number; into: NewTask[]; reason: string }
  | { kind: 'reorder'; order: number[]; reason: string }
  | { kind: 'cancel'; position: number; reason: string };

export type PlanEditsRead = { ok: true; edits: WrittenEdit[]; rest: string } | { ok: false; message: string };

/** How an agent writes plan edits, for its prompt. Kept next to the parser so the two cannot drift. */
export const PLAN_EDIT_INSTRUCTIONS = [
  'If the rest of the chain should change, add a "## Plan edits" section after the handoff note, one edit per line,',
  'naming tasks by their number in the chain as shown above. Numbers never count tasks your own edits add: several',
  'tasks added after the same number go in the order you write them. Each edit ends with its reason. The user',
  'approves them before they apply.',
  '- add <agent> after <number>: <what the new task does>. Reason: <why>',
  '- split <number> into <agent>: <what>; <agent>: <what>. Reason: <why>',
  '- reorder <number>, <number>. Reason: <why>',
  '- cancel <number>. Reason: <why>',
  'Only tasks that have not started can be split, reordered or cancelled. Leave the section out when the plan stands.',
];

const SECTION = /^\s*(?:#{1,6}\s*)?(?:\*\*)?\s*plan edits\s*(?:\*\*)?\s*:?\s*(?:\*\*)?\s*$/i;
const ANY_HEADING = /^\s*#{1,6}\s/;
const ITEM = /^\s*(?:[-*]|\d+[.)])\s+/;
const REASON = /\.?\s*\breason:\s*/i;
const NUMBER = '(\\d+)';
const AGENT = '([a-z0-9][a-z0-9_-]*)';

const FORMS: readonly { pattern: RegExp; read: (m: RegExpExecArray, reason: string) => WrittenEdit | undefined }[] = [
  {
    // Words may follow the number before the colon, as in "add reviewer after 3, once the fixes are in: …".
    pattern: new RegExp(`^add\\s+${AGENT}(?:\\s+after\\s+${NUMBER}\\b[^:]*)?\\s*:\\s*(.+)$`, 'i'),
    read: (m, reason) => ({
      kind: 'add',
      task: newTask(String(m[1]), String(m[3])),
      ...(m[2] === undefined ? {} : { after: Number(m[2]) }),
      reason,
    }),
  },
  {
    pattern: new RegExp(`^split\\s+${NUMBER}\\s+into\\s+(.+)$`, 'i'),
    read: (m, reason) => {
      const into = String(m[2]).split(';').map(readTask);
      if (into.some((t) => t === undefined)) return undefined;
      return { kind: 'split', position: Number(m[1]), into: into as NewTask[], reason };
    },
  },
  {
    pattern: new RegExp(`^reorder\\s+(${NUMBER}(?:\\s*,\\s*${NUMBER})+)$`, 'i'),
    read: (m, reason) => ({ kind: 'reorder', order: String(m[1]).split(',').map(Number), reason }),
  },
  {
    pattern: new RegExp(`^cancel\\s+${NUMBER}$`, 'i'),
    read: (m, reason) => ({ kind: 'cancel', position: Number(m[1]), reason }),
  },
];

/**
 * Takes the "Plan edits" section out of a task's final message. `rest` is the message without it,
 * which still holds the handoff note. A message without the section, or with "None" in it, has no edits.
 */
export function readPlanEdits(text: string): PlanEditsRead {
  const lines = text.split('\n');
  const start = lines.findIndex((line) => SECTION.test(line));
  if (start === -1) return { ok: true, edits: [], rest: text };
  const after = lines.slice(start + 1);
  const length = after.findIndex((line) => ANY_HEADING.test(line) || SECTION.test(line));
  const body = length === -1 ? after : after.slice(0, length);
  const rest = [...lines.slice(0, start), ...after.slice(body.length)].join('\n');
  const edits: WrittenEdit[] = [];
  for (const line of body) {
    const item = line.replace(ITEM, '').trim();
    if (item === '' || /^none\.?$/i.test(item)) continue;
    const edit = readEdit(item);
    if (!edit) return { ok: false, message: `Cannot read the plan edit "${item}"` };
    edits.push(edit);
  }
  return { ok: true, edits, rest };
}

function readEdit(item: string): WrittenEdit | undefined {
  const reasonAt = lastMatch(item, REASON);
  if (!reasonAt) return undefined;
  const reason = item.slice(reasonAt.end).trim();
  const body = item.slice(0, reasonAt.start).trim();
  if (reason === '') return undefined;
  for (const form of FORMS) {
    const match = form.pattern.exec(body);
    if (match) return form.read(match, reason);
  }
  return undefined;
}

function lastMatch(text: string, pattern: RegExp): { start: number; end: number } | undefined {
  const all = [...text.matchAll(new RegExp(pattern.source, 'gi'))];
  const last = all.at(-1);
  return last === undefined ? undefined : { start: last.index, end: last.index + last[0].length };
}

function readTask(text: string): NewTask | undefined {
  const match = new RegExp(`^\\s*${AGENT}\\s*:\\s*(.+)$`, 'i').exec(text);
  return match ? newTask(String(match[1]), String(match[2])) : undefined;
}

function newTask(agent: string, title: string): NewTask {
  return { agent: agent.toLowerCase(), title: title.trim().replace(/\.$/, '') };
}
