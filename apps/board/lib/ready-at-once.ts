import type { BacklogCardKind } from '@agent-board/events';

/** One kind of card the Projects page's Backlog section offers to start at once, with what makes such cards. */
export interface BacklogKindRow {
  readonly kind: BacklogCardKind;
  readonly label: string;
  readonly hint: string;
}

/** Every kind of card that lands in Backlog, in the order the server keeps them. */
export const BACKLOG_KIND_ROWS: readonly BacklogKindRow[] = [
  { kind: 'own', label: 'Cards you add', hint: 'from New card or the Board MCP' },
  { kind: 'issue', label: 'Issue cards', hint: 'from GitHub or Jira issues with the agent-board label' },
  { kind: 'finding', label: 'Auditor findings', hint: 'the auditor’s cards, up to five a run' },
  { kind: 'prevention', label: 'Prevention cards', hint: 'made from a failure analysis' },
  { kind: 'rules_check', label: 'Rule check card', hint: 'starting it ends its list of merged cards' },
];

/** The kinds ticked when the setting is turned on: the user's own cards and issue cards, which cost what they ask. */
const DEFAULT_KINDS: readonly BacklogCardKind[] = ['own', 'issue'];

/** The Backlog section's state: whether the switch is on, and the kinds ticked under it. */
export interface ReadyAtOnceForm {
  readonly on: boolean;
  readonly kinds: readonly BacklogCardKind[];
}

/**
 * The section as the project has it saved: off with the default ticks when nothing is saved. A server older than
 * this setting sends no list at all, which reads as nothing saved.
 */
export function readyAtOnceForm(saved: readonly BacklogCardKind[] | undefined): ReadyAtOnceForm {
  return saved === undefined || saved.length === 0 ? { on: false, kinds: DEFAULT_KINDS } : { on: true, kinds: saved };
}

/** Ticks a kind on or off, keeping the server's order. */
export function tickKind(form: ReadyAtOnceForm, kind: BacklogCardKind, on: boolean): ReadyAtOnceForm {
  const kinds = BACKLOG_KIND_ROWS.map((r) => r.kind).filter((k) => (k === kind ? on : form.kinds.includes(k)));
  return { ...form, kinds };
}

/** The kinds to save: none while the switch is off. */
export function readyAtOnceToSave(form: ReadyAtOnceForm): BacklogCardKind[] {
  return form.on ? [...form.kinds] : [];
}
