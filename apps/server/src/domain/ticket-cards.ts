import type { BoardEvent, CardId, ChainStep, ProposedCard, Strictness, TemplateView } from '@agent-board/events';
import { createCard, moveCardToReady, SERVER, type Card, type Change, type EventContext, type Task } from './card.js';
import { strictnessField } from './review-steps.js';

// Ticket cards: the chain's last task proposes cards, approving its card makes them, and a ticket card blocked by
// others waits in Backlog until each of them is cleared.

/** At most this many cards come from one list, so a list stays one the user can review. */
export const MAX_CARDS = 20;

/** At most this many cards come from an agent's findings, most serious first, so a weekly list stays one to read. */
export const MAX_FINDINGS = 5;

/**
 * How an agent's proposed cards are made: tickets (from a spec) start when nothing blocks them; findings (from an
 * audit) all wait in Backlog for the user, and are fewer.
 */
export type CardsKind = 'tickets' | 'findings';

/** The most cards one list of this kind may hold. */
export function maxCards(kind: CardsKind): number {
  return kind === 'findings' ? MAX_FINDINGS : MAX_CARDS;
}

/**
 * How an agent proposes cards, for its prompt, with the templates it may pick from. Kept next to the parser.
 * `findingsStart`: the card's project starts findings at once, so they do not wait for the user.
 */
export function cardInstructions(
  templates: readonly Pick<TemplateView, 'name' | 'summary'>[],
  kind: CardsKind = 'tickets',
  findingsStart = false,
): string[] {
  const findings = findingsStart
    ? 'This project starts every card at once, without the user: propose only what is worth a paid run.'
    : 'Every card waits in Backlog until the user moves it.';
  const start =
    kind === 'findings'
      ? [findings]
      : ['A card nothing blocks goes to Ready at once; the others wait until', 'each card blocking them is merged.'];
  return [
    'You may end your final message with a "## Cards" section after your handoff note: cards the board makes when',
    'the user approves this card. Only the last task of a chain may, and not together with plan edits. Each card',
    'starts with a "### <number>. <title>" heading, numbered from 1, then a "Template:" line, a "Blocked by:" line',
    'naming earlier cards of the list by number ("none" when nothing blocks it), then its goal, in as many lines as',
    `it needs. At most ${String(maxCards(kind))} cards.`,
    ...start,
    'The templates:',
    ...templates.map((t) => `- ${t.name}: ${t.summary}`),
  ];
}

/** The project's cards that are not Done, for an agent proposing findings: one a card already covers is left out. */
export function openCardLines(cards: readonly { title: string; goal: string }[]): string[] {
  const listed = cards.map((c) => `- ${c.title}: ${oneLine(c.goal)}`);
  return [
    "# The project's cards not yet Done",
    '',
    'Leave out any finding one of these already covers.',
    '',
    ...(listed.length === 0 ? ['None.'] : listed),
  ];
}

/** Text on one line, cut at 200 characters, so a long goal does not crowd the prompt. */
function oneLine(text: string): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > 200 ? `${flat.slice(0, 199)}…` : flat;
}

export type CardsRead = { ok: true; cards: ProposedCard[]; rest: string } | { ok: false; message: string };

const SECTION = /^\s*#{1,2}\s*(?:\*\*)?\s*cards\s*(?:\*\*)?\s*:?\s*$/i;
const END = /^\s*#{1,2}\s/;
const CARD = /^\s*#{3,6}\s*(?:\*\*)?\s*(\d+)[.)]\s*(.*?)\s*(?:\*\*)?\s*$/;
const FIELD = (name: string) =>
  new RegExp(`^\\s*(?:[-*]\\s+)?(?:\\*\\*)?\\s*${name}\\s*(?:\\*\\*)?\\s*:\\s*(?:\\*\\*)?\\s*(.*)$`, 'i');
const TEMPLATE = FIELD('template');
const BLOCKED_BY = FIELD('blocked by');

/**
 * Takes the "Cards" section out of a task's final message; `rest` still holds the handoff note. The section runs
 * to the next heading of level 1 or 2. A message without it, or with "None" in it, proposes nothing. A card
 * without a title, goal or known template, numbered out of order, or blocked by a card not before it cannot be read.
 */
export function readCards(text: string, isTemplate: (name: string) => boolean, max = MAX_CARDS): CardsRead {
  const lines = text.split('\n');
  const start = lines.findIndex((line) => SECTION.test(line));
  if (start === -1) return { ok: true, cards: [], rest: text };
  const after = lines.slice(start + 1);
  const length = after.findIndex((line) => END.test(line));
  const body = length === -1 ? after : after.slice(0, length);
  const rest = [...lines.slice(0, start), ...after.slice(body.length)].join('\n');
  const blocks = cardBlocks(body);
  if (!blocks.ok) return blocks;
  if (blocks.cards.length > max) {
    return { ok: false, message: `Propose at most ${String(max)} cards, not ${String(blocks.cards.length)}` };
  }
  const cards: ProposedCard[] = [];
  for (const [i, block] of blocks.cards.entries()) {
    const card = readCard(block, i + 1, isTemplate);
    if (typeof card === 'string') return { ok: false, message: card };
    cards.push(card);
  }
  return { ok: true, cards, rest };
}

interface Block {
  readonly number: number;
  readonly title: string;
  readonly lines: string[];
}

function cardBlocks(body: readonly string[]): { ok: true; cards: Block[] } | { ok: false; message: string } {
  const cards: Block[] = [];
  for (const line of body) {
    const heading = CARD.exec(line);
    const last = cards.at(-1);
    if (heading)
      cards.push({ number: Number(heading[1]), title: String(heading[2]).replace(/\*\*/g, '').trim(), lines: [] });
    else if (last) last.lines.push(line);
    else if (line.trim() !== '' && !/^\s*none\.?\s*$/i.test(line)) {
      return { ok: false, message: `Each card starts with a "### <number>. <title>" heading, not "${line.trim()}"` };
    }
  }
  return { ok: true, cards };
}

/** One card, or why it cannot be read. */
function readCard(block: Block, expected: number, isTemplate: (name: string) => boolean): ProposedCard | string {
  const name = `Card ${String(expected)}`;
  if (block.number !== expected)
    return `${name} is numbered ${String(block.number)}; number the cards 1, 2, 3 in order`;
  if (block.title === '') return `${name} has no title`;
  const template = fieldOf(block.lines, TEMPLATE);
  if (template === undefined || template === '') return `${name} has no "Template:" line`;
  const named = template.replace(/[`*]/g, '').trim();
  if (!isTemplate(named)) return `${name} names the template "${named}", which is not one of the templates`;
  const blocked = fieldOf(block.lines, BLOCKED_BY);
  if (blocked === undefined) return `${name} has no "Blocked by:" line`;
  const blockedBy = readBlockers(blocked);
  if (blockedBy === undefined) return `${name} is blocked by "${blocked}"; name earlier cards by number, or none`;
  if (blockedBy.some((n) => n < 1 || n >= expected)) return `${name} can be blocked only by cards before it`;
  const goal = block.lines
    .filter((line) => !TEMPLATE.test(line) && !BLOCKED_BY.test(line))
    .join('\n')
    .trim();
  if (goal === '') return `${name} has no goal`;
  return { title: block.title, goal, template: named, blockedBy };
}

function fieldOf(lines: readonly string[], field: RegExp): string | undefined {
  for (const line of lines) {
    const match = field.exec(line);
    if (match)
      return String(match[1])
        .replace(/\*\*\s*$/, '')
        .trim();
  }
  return undefined;
}

/** "none", "1, 3" or "#1 and #2" as card numbers, without repeats; nothing when the line names no numbers. */
function readBlockers(text: string): number[] | undefined {
  if (/^(?:none|nothing|-)?\.?$/i.test(text.trim())) return [];
  const numbers = text.match(/\d+/g);
  if (!numbers) return undefined;
  return [...new Set(numbers.map(Number))];
}

/**
 * The card stops for review with the cards its last task proposed, recorded as one event. Findings are marked so
 * that every card made from them waits in Backlog.
 */
export function proposeCards(
  card: Card,
  task: Task,
  { cards, kind = 'tickets' }: { cards: readonly ProposedCard[]; kind?: CardsKind },
  ctx: EventContext,
): Change {
  const wait = kind === 'findings' ? { wait: true as const } : {};
  const eventId = ctx.nextId();
  const event: BoardEvent = {
    id: eventId,
    type: 'chain.cards_proposed',
    at: ctx.at,
    cardId: card.id,
    actor: { kind: 'agent', agent: task.agent, taskId: task.id },
    taskId: task.id,
    cards: [...cards],
    ...wait,
  };
  const proposal = { taskId: task.id, agent: task.agent, eventId, cards, ...wait };
  return { card: { ...card, cardsProposal: proposal }, events: [event] };
}

/** The file every ticket card gets: the card's goal and each finished task's handoff note, in chain order. */
export function ticketSpec(card: Card): string {
  const notes = card.tasks.flatMap((t) => {
    const note = t.handoffNote;
    if (t.status !== 'done' || !note) return [];
    return [
      `## ${t.title} (${t.agent})`,
      '',
      '### Done',
      '',
      note.done,
      '',
      '### Found',
      '',
      note.found,
      '',
      '### Left',
      '',
      note.left,
      '',
      '### Risks',
      '',
      note.risks,
      '',
    ];
  });
  return [`# ${card.title}`, '', card.goal.trim(), '', ...notes].join('\n');
}

/** A new card's chain, with the project's review steps in it, and the strictness its project holds it to. */
export interface NewChain {
  readonly tasks: readonly ChainStep[];
  readonly strictness?: Strictness;
}

/**
 * Makes the cards of the card's proposal, in its order, in the card's project and kind of work, each with the chain
 * of its template. A card nothing blocks moves to Ready in the same change; the rest, and every card made from
 * findings, wait in Backlog.
 */
export function makeTicketCards(card: Card, chains: readonly NewChain[], ctx: EventContext): Change[] {
  const proposal = card.cardsProposal;
  if (!proposal) return [];
  const ids: CardId[] = [];
  return proposal.cards.map((proposed, i) => {
    const blockedBy = proposed.blockedBy.map((n) => String(ids[n - 1]));
    const chain = chains[i] ?? { tasks: [] };
    const made = createCard(
      {
        title: proposed.title,
        goal: proposed.goal,
        work: card.work,
        ...(card.projectId === undefined ? {} : { projectId: card.projectId }),
        tasks: chain.tasks,
        ...strictnessField(chain),
        template: proposed.template,
        ticket: { cardId: card.id, taskId: proposal.taskId, number: i + 1 },
        ...(blockedBy.length === 0 ? {} : { blockedBy }),
      },
      ctx,
    );
    ids.push(made.card.id);
    if (blockedBy.length > 0 || proposal.wait === true) return made;
    const ready = moveCardToReady(made.card, ctx, SERVER);
    return { card: ready.card, events: [...made.events, ...ready.events] };
  });
}

/** Whether a blocker no longer holds its ticket cards back: Done, and merged from the Board if it opened a pull request. */
export function isCleared(card: Card): boolean {
  if (card.column !== 'done') return false;
  return card.pullRequestUrl === undefined || card.pullRequestMergedAt !== undefined;
}

/**
 * The ticket cards `cleared` was the last blocker of, moved from Backlog to Ready by the server. `cleared` is the
 * blocker as it is now saved; `cards` may hold it as it was.
 */
export function unblockedCards(cleared: Card, cards: readonly Card[], ctx: EventContext): Change[] {
  if (!isCleared(cleared)) return [];
  const byId = new Map(cards.map((c) => [c.id, c]));
  byId.set(cleared.id, cleared);
  // A blocker that is gone (deleted from Backlog) holds nothing back.
  const blocks = (id: CardId): boolean => {
    const blocker = byId.get(id);
    return blocker !== undefined && blocker.away?.kind !== 'deleted' && !isCleared(blocker);
  };
  const waiting = (c: Card): boolean => {
    const ids = c.blockedBy ?? [];
    return c.column === 'backlog' && c.away === undefined && ids.includes(cleared.id) && !ids.some(blocks);
  };
  return cards.filter(waiting).map((c) => {
    const moved = moveCardToReady(c, ctx, SERVER);
    return { card: moved.card, events: moved.events.map((e) => ({ ...e, unblockedBy: cleared.id })) };
  });
}
