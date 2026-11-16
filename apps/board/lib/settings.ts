import type { DefaultLimitValues, LimitSource, LimitValueView } from '@agent-board/events';

/** A limit the Settings page edits. */
export type LimitKey = keyof DefaultLimitValues;

/** One limit's box: its label, what its number counts, and the step its box takes. */
export interface LimitField {
  readonly key: LimitKey;
  readonly label: string;
  readonly unit: string;
  readonly step: number;
}

/** The limits every agent has, in the order the page shows them. */
export const AGENT_LIMIT_FIELDS: readonly LimitField[] = [
  { key: 'maxTurns', label: 'Turns', unit: 'turns', step: 1 },
  { key: 'timeLimitMinutes', label: 'Time', unit: 'min', step: 1 },
  { key: 'taskCostUsd', label: 'Task cost', unit: 'USD', step: 0.5 },
];

/** The default limits: an agent's, and the budget of every card. */
export const DEFAULT_LIMIT_FIELDS: readonly LimitField[] = [
  ...AGENT_LIMIT_FIELDS,
  { key: 'cardCostUsd', label: 'Card budget', unit: 'USD', step: 1 },
];

/** The text in each box of a form: a limit's saved value, or empty when it follows the next scope. */
export type LimitDraft = Partial<Record<LimitKey, string>>;

/** A form's boxes from the values the user saved. */
export function limitDraft(set: DefaultLimitValues, fields: readonly LimitField[]): LimitDraft {
  return Object.fromEntries(fields.map(({ key }) => [key, set[key] === undefined ? '' : String(set[key])]));
}

/**
 * The body to save from a form's boxes: a number for each filled box, and null for each empty one, which clears it.
 * The server checks each number; only text that is no number at all is refused here.
 */
export function limitBody(
  draft: LimitDraft,
  fields: readonly LimitField[],
): { body: Partial<Record<LimitKey, number | null>> } | { error: string } {
  const body: Partial<Record<LimitKey, number | null>> = {};
  for (const { key, label } of fields) {
    const text = (draft[key] ?? '').trim();
    const value = Number(text);
    if (text !== '' && !Number.isFinite(value)) return { error: `${label} must be a number` };
    body[key] = text === '' ? null : value;
  }
  return { body };
}

/** Whether the form's boxes differ from what is saved. */
export function draftChanged(draft: LimitDraft, set: DefaultLimitValues, fields: readonly LimitField[]): boolean {
  const saved = limitDraft(set, fields);
  return fields.some(({ key }) => (draft[key] ?? '').trim() !== saved[key]);
}

const SOURCES: Record<LimitSource, string> = {
  server: 'server',
  default: 'default',
  file: 'agent.json',
  agent: 'agent',
};

/** Where a limit comes from, in a word: server, default, agent.json or agent. */
export function sourceWord(source: LimitSource): string {
  return SOURCES[source];
}

/** A limit in force, such as "80 turns", "45 min", "$1.50", or "no limit". */
export function limitText(limit: LimitValueView, field: Pick<LimitField, 'unit'>): string {
  if (limit.value === undefined) return 'no limit';
  if (field.unit === 'USD') return `$${limit.value.toFixed(2)}`;
  return `${String(limit.value)} ${field.unit}`;
}
