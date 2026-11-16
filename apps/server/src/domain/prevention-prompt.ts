import type { SessionLineView, TaskFailureReason } from '@agent-board/events';
import type { Card } from './card.js';

/** The most transcript text the prompt carries; past it, the middle is left out. */
export const TRANSCRIPT_MAX = 80_000;
/** The most open cards the prompt lists, and how much of each goal it shows. */
export const OPEN_CARDS_MAX = 150;
const GOAL_MAX = 300;
/** The most prevention cards one failure makes. */
export const PREVENTION_CAP = 3;

/** What the failed task's agent ran with: its agent.json as it applied, its role.md and its tool servers. */
export interface FailedAgent {
  readonly name: string;
  readonly role: string;
  /** The agent's settings as JSON: tools, model, tool servers and limits. */
  readonly settings: string;
  /** Each tool server it used, as JSON without secrets. */
  readonly servers: readonly { readonly name: string; readonly file: string }[];
}

export interface AnalysisPromptInput {
  readonly failed: Card;
  readonly taskTitle: string;
  readonly failure: TaskFailureReason;
  /** The failed task's session lines, in order. */
  readonly lines: readonly SessionLineView[];
  readonly agent: FailedAgent;
  /** Every card on the board; the prompt lists the open ones and every prevention card. */
  readonly cards: readonly Card[];
  /** The branch read and the commit it was at. */
  readonly base: string;
  readonly commit: string;
}

/** The prompt of the read-only session that works out why a task failed and proposes prevention cards. */
export function buildAnalysisPrompt(input: AnalysisPromptInput): string {
  const { failed, taskTitle, failure, agent, base, commit } = input;
  return [
    `A task on the Agent Board failed: ${failure.kind}. Work out what made it fail, and propose at most ${String(PREVENTION_CAP)} cards that would stop it happening again.`,
    `The current folder is a read-only checkout of ${base} at ${commit}. Read the files there to check each idea against main as it is now. Change nothing.`,
    '',
    ...RULES,
    '',
    `<failed_card title="${failed.title}">\n${failed.goal}\n</failed_card>`,
    `<failed_task agent="${agent.name}" title="${taskTitle}">\n${JSON.stringify(failure)}\n</failed_task>`,
    `<agent_settings>\n${agent.settings}\n</agent_settings>`,
    `<agent_role>\n${agent.role.trim()}\n</agent_role>`,
    ...agent.servers.map((s) => `<tool_server name="${s.name}">\n${s.file}\n</tool_server>`),
    `<session>\n${transcript(input.lines)}\n</session>`,
    `<open_cards>\n${openCards(input.cards)}\n</open_cards>`,
    `<prevention_cards>\n${preventionCards(input.cards)}\n</prevention_cards>`,
    '',
    ...FORMAT,
  ].join('\n');
}

const RULES = [
  'Rules:',
  '- Look at every tool call and result in the session, not only those marked error: sandbox refusals often are not.',
  '- An idea must name the turns it wasted, by their session line ids such as "4369.0", and say why.',
  '- Check each idea against the checkout. Drop an idea that main already fixes, and say where.',
  '- Drop an idea that duplicates the goal of an open card or a prevention card below, and name that card.',
  '- Drop an idea whose fix lies outside this repository, saying so.',
  '- Give each idea a short stable key in kebab-case, such as "checker-browser-one-origin". Reuse the key of a prevention card below for the same idea.',
  "- Each idea is built with a test that replays the failing pattern and fails before the fix, such as a fake-claude recording or a unit test over the runner's flags or tool config. When the cause cannot be replayed (sandbox or browser behaviour), say so and name the manual check instead.",
  `- Propose the most useful ideas first. Past ${String(PREVENTION_CAP)}, the rest are dropped.`,
];

const FORMAT = [
  'Answer with one JSON object inside <analysis></analysis> and nothing else:',
  '<analysis>{"proposals":[{"key":"…","title":"…","goal":"What to change, in a few sentences.",',
  '"evidence":[{"line":"4369.0","why":"…"}],"changes":[{"file":"path/on/main","lines":"12-30","what":"…"}],',
  '"whyMainLacksIt":"…","proof":{"kind":"test","how":"…"}}],',
  '"dropped":[{"idea":"…","key":"…","why":"…","duplicateOf":"<card id, if a duplicate>"}]}</analysis>',
];

/**
 * One line per entry, "[id] kind tool (error) text", keeping the start and the end when it runs longer than `max`
 * characters.
 */
export function transcript(lines: readonly SessionLineView[], max = TRANSCRIPT_MAX): string {
  const text = lines
    .filter((l) => l.kind !== 'rate_limit' && l.kind !== 'init')
    .map((l) => [`[${l.id}]`, l.kind, l.toolName, l.isError === true ? '(error)' : undefined, oneLine(l.text)])
    .map((parts) => parts.filter((p) => p !== undefined && p !== '').join(' '))
    .join('\n');
  if (text.length <= max) return text;
  const half = max / 2;
  const cut = text.length - max;
  return `${text.slice(0, half)}\n[… ${String(cut)} characters of the middle left out …]\n${text.slice(-half)}`;
}

function openCards(cards: readonly Card[]): string {
  const open = cards.filter((c) => c.column !== 'done' && c.away === undefined).slice(-OPEN_CARDS_MAX);
  if (open.length === 0) return '(none)';
  return open.map((c) => `- ${c.id} [${c.column}] ${c.title}: ${oneLine(c.goal).slice(0, GOAL_MAX)}`).join('\n');
}

function preventionCards(cards: readonly Card[]): string {
  const made = cards.flatMap(({ prevention, ...c }) =>
    prevention && c.away?.kind !== 'deleted' ? [`- ${c.id} [${c.column}] key ${prevention.key}: ${c.title}`] : [],
  );
  return made.length === 0 ? '(none)' : made.join('\n');
}

function oneLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}
