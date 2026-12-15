import { describe, expect, it } from 'vitest';
import type { ProposedCard } from '@agent-board/events';
import type { Card } from './card.js';
import { finishTask } from './chain.js';
import { approveCard, rejectCard } from './review.js';
import {
  cardInstructions,
  isCleared,
  makeTicketCards,
  type NewChain,
  MAX_CARDS,
  MAX_FINDINGS,
  maxCards,
  openCardLines,
  proposeCards,
  readCards,
  ticketSpec,
  unblockedCards,
} from './ticket-cards.js';
import { asked, BUILD, context, HANDOFF, laterContext, RULES, runningCard } from './fixtures.test.js';

const TEMPLATES = (name: string) => ['build', 'full'].includes(name);
const CARDS = [
  '## Cards',
  '### 1. Store the setting',
  'Template: build',
  'Blocked by: none',
  'Save the switch.',
  '- [ ] It survives a restart',
  '### 2. **Show the switch**',
  '- **Template:** `full`',
  '- **Blocked by:** #1',
  'Show it on Settings.',
].join('\n');

const card = (template = 'build', blockedBy: number[] = []): ProposedCard => ({
  title: 'T',
  goal: 'G',
  template,
  blockedBy,
});

describe('readCards', () => {
  it('reads each card with its template, blockers and goal, and leaves the handoff note in the rest', () => {
    const read = readCards(`${HANDOFF}\n${CARDS}\n## Replies\n- approve: Fine`, TEMPLATES);
    expect(read).toEqual({
      ok: true,
      cards: [
        {
          title: 'Store the setting',
          goal: 'Save the switch.\n- [ ] It survives a restart',
          template: 'build',
          blockedBy: [],
        },
        { title: 'Show the switch', goal: 'Show it on Settings.', template: 'full', blockedBy: [1] },
      ],
      rest: `${HANDOFF}\n## Replies\n- approve: Fine`,
    });
  });

  it('proposes nothing without the section, or with None in it', () => {
    expect(readCards(HANDOFF, TEMPLATES)).toEqual({ ok: true, cards: [], rest: HANDOFF });
    expect(readCards(`${HANDOFF}\n## Cards\nNone.`, TEMPLATES)).toMatchObject({ ok: true, cards: [] });
  });

  it('reads blockers written as a list of numbers, without repeats', () => {
    const text =
      '## Cards\n### 1. A\nTemplate: build\nBlocked by: -\nGo\n### 2. B\nTemplate: build\nBlocked by: none\nGo\n'.concat(
        '### 3. C\nTemplate: build\nBlocked by: 1 and 2, 1\nGo',
      );
    const read = readCards(text, TEMPLATES);
    expect(read.ok && read.cards.map((c) => c.blockedBy)).toEqual([[], [], [1, 2]]);
  });

  it.each([
    ['## Cards\nStray words', 'Each card starts with a "### <number>. <title>" heading, not "Stray words"'],
    [
      '## Cards\n### 2. A\nTemplate: build\nBlocked by: none\nGo',
      'Card 1 is numbered 2; number the cards 1, 2, 3 in order',
    ],
    ['## Cards\n### 1.\nTemplate: build\nBlocked by: none\nGo', 'Card 1 has no title'],
    ['## Cards\n### 1. A\nBlocked by: none\nGo', 'Card 1 has no "Template:" line'],
    [
      '## Cards\n### 1. A\nTemplate: nightly\nBlocked by: none\nGo',
      'Card 1 names the template "nightly", which is not one of the templates',
    ],
    ['## Cards\n### 1. A\nTemplate: build\nGo', 'Card 1 has no "Blocked by:" line'],
    [
      '## Cards\n### 1. A\nTemplate: build\nBlocked by: the other one\nGo',
      'Card 1 is blocked by "the other one"; name earlier cards by number, or none',
    ],
    ['## Cards\n### 1. A\nTemplate: build\nBlocked by: 1\nGo', 'Card 1 can be blocked only by cards before it'],
    ['## Cards\n### 1. A\nTemplate: build\nBlocked by: none', 'Card 1 has no goal'],
  ])('cannot read %j', (text, message) => {
    expect(readCards(text, TEMPLATES)).toEqual({ ok: false, message });
  });

  it(`cannot read more than ${String(MAX_CARDS)} cards`, () => {
    const many = Array.from(
      { length: MAX_CARDS + 1 },
      (_, i) => `### ${String(i + 1)}. A\nTemplate: build\nBlocked by: none\nGo`,
    );
    expect(readCards(`## Cards\n${many.join('\n')}`, TEMPLATES)).toEqual({
      ok: false,
      message: `Propose at most ${String(MAX_CARDS)} cards, not ${String(MAX_CARDS + 1)}`,
    });
  });

  it(`reads at most ${String(MAX_FINDINGS)} findings when told so`, () => {
    expect([maxCards('tickets'), maxCards('findings')]).toEqual([MAX_CARDS, MAX_FINDINGS]);
    expect(readCards(CARDS, TEMPLATES, 1)).toEqual({ ok: false, message: 'Propose at most 1 cards, not 2' });
  });
});

describe('cardInstructions', () => {
  it('tells the agent the section and lists the templates it may pick from', () => {
    const lines = cardInstructions([{ name: 'build', summary: 'Build, then review' }]);
    expect(lines[0]).toContain('"## Cards" section');
    expect(lines.at(-1)).toBe('- build: Build, then review');
    expect(lines.join(' ')).toContain('At most 20 cards. A card nothing blocks goes to Ready at once');
  });

  it('tells an agent proposing findings that there are fewer and that every one waits in Backlog', () => {
    const lines = cardInstructions([], 'findings').join(' ');
    expect(lines).toContain('At most 5 cards. Every card waits in Backlog until the user moves it.');
  });

  it('tells an agent proposing findings in a project that starts them at once that each one is a paid run', () => {
    const lines = cardInstructions([], 'findings', true).join(' ');
    expect(lines).toContain('At most 5 cards. This project starts every card at once, without the user');
    expect(lines).not.toContain('waits in Backlog');
  });
});

describe('openCardLines', () => {
  it('lists the cards not yet Done on one line each, a long goal cut short', () => {
    const lines = openCardLines([
      { title: 'Check the owner', goal: 'Refuse  another\nuser.' },
      { title: 'Long', goal: 'x'.repeat(300) },
    ]);
    expect(lines.slice(0, 4)).toEqual([
      "# The project's cards not yet Done",
      '',
      'Leave out any finding one of these already covers.',
      '',
    ]);
    expect(lines[4]).toBe('- Check the owner: Refuse another user.');
    expect(lines[5]).toBe(`- Long: ${'x'.repeat(199)}…`);
    expect(openCardLines([]).at(-1)).toBe('None.');
  });
});

/** A card whose only task proposes `cards` and is about to finish. */
function lastTaskProposes(text = `${HANDOFF}\n${CARDS}`): Card {
  return finishTask(asked(runningCard()), { kind: 'succeeded', resultText: text }, laterContext(), {
    ...RULES,
    isTemplate: TEMPLATES,
  }).card;
}

describe('a task proposing cards', () => {
  it('ends the chain with the cards waiting on the card, recorded as one event', () => {
    const change = finishTask(
      asked(runningCard()),
      { kind: 'succeeded', resultText: `${HANDOFF}\n${CARDS}` },
      laterContext(),
      { ...RULES, isTemplate: TEMPLATES },
    );
    expect(change.card.column).toBe('needs_review');
    expect(change.card.cardsProposal?.cards).toHaveLength(2);
    expect(change.events.map((e) => e.type)).toEqual([
      'task.finished',
      'chain.cards_proposed',
      'card.review_requested',
    ]);
    expect(change.events.at(-1)).toMatchObject({ reason: { kind: 'chain_finished' } });
  });

  it('fails the task when the cards cannot be read, or no template is known', () => {
    const change = finishTask(
      asked(runningCard()),
      { kind: 'succeeded', resultText: `${HANDOFF}\n${CARDS}` },
      laterContext(),
      RULES,
    );
    expect(change.card.tasks[0]?.failure).toEqual({
      kind: 'cards_invalid',
      message: 'Card 1 names the template "build", which is not one of the templates',
    });
  });

  it('fails a task that is not the last of the chain, or that proposes plan edits too', () => {
    const rules = { ...RULES, isTemplate: TEMPLATES };
    const notLast = finishTask(
      asked(runningCard(BUILD)),
      { kind: 'succeeded', resultText: `${HANDOFF}\n${CARDS}` },
      laterContext(),
      rules,
    );
    expect(notLast.card.tasks[0]?.failure).toEqual({
      kind: 'cards_invalid',
      message: 'Only the last task of the chain can propose cards',
    });
    const edits = `${HANDOFF}\n## Plan edits\n- add reviewer after 1: Review it. Reason: Safer\n${CARDS}`;
    const withEdits = finishTask(asked(runningCard()), { kind: 'succeeded', resultText: edits }, laterContext(), rules);
    expect(withEdits.card.tasks[0]?.failure).toMatchObject({ kind: 'cards_invalid' });
  });

  it('drops the cards when the card is sent back', () => {
    const rejected = rejectCard(lastTaskProposes(), 'Split card 2', laterContext(), () => true);
    expect(rejected.card.cardsProposal).toBeUndefined();
  });

  it('records the event with the agent as actor', () => {
    const base = runningCard();
    const [task] = base.tasks;
    if (!task) throw new Error('no task');
    const change = proposeCards(base, task, { cards: [card()] }, context());
    expect(change.events[0]).toMatchObject({
      type: 'chain.cards_proposed',
      actor: { kind: 'agent', agent: 'builder', taskId: task.id },
      cards: [card()],
    });
  });
});

describe('ticketSpec', () => {
  it('holds the goal and each finished task’s handoff note, in chain order', () => {
    const spec = ticketSpec(lastTaskProposes());
    expect(spec).toContain('# Add route\n\nAdd GET /hello');
    expect(spec).toContain('## Add route (builder)\n\n### Done\n\nAdded the route');
    expect(spec).toContain('### Risks\n\nNone');
    expect(ticketSpec(runningCard())).toBe('# Add route\n\nAdd GET /hello\n');
  });
});

const CHAINS: NewChain[] = [
  { tasks: [{ agent: 'builder', title: 'Build it' }] },
  { tasks: [...BUILD], strictness: 'strict' },
];

describe('makeTicketCards', () => {
  it('makes each card in the card’s project and work: unblocked ones in Ready, the rest in Backlog', () => {
    const source = { ...lastTaskProposes(), projectId: 'p1' };
    const [first, second] = makeTicketCards(source, CHAINS, laterContext());
    expect(first?.card).toMatchObject({
      column: 'ready',
      projectId: 'p1',
      work: source.work,
      title: 'Store the setting',
    });
    expect(first?.events.map((e) => e.type)).toEqual(['card.created', 'card.moved_to_ready']);
    expect(first?.events[0]).toMatchObject({ actor: { kind: 'server' }, template: 'build', ticket: { number: 1 } });
    expect(second?.card).toMatchObject({ column: 'backlog', blockedBy: [first?.card.id] });
    expect(second?.card.tasks.map((t) => t.agent)).toEqual(['builder', 'reviewer']);
    expect(second?.events[0]).toMatchObject({ blockedBy: [first?.card.id] });
  });

  it('makes nothing for a card that proposed none, and gives a general card’s tickets no project', () => {
    expect(makeTicketCards(runningCard(), CHAINS, context())).toEqual([]);
    expect(() => makeTicketCards(lastTaskProposes(), [], context())).toThrow();
    const general: Card = { ...lastTaskProposes(), work: { kind: 'general' } };
    expect(makeTicketCards(general, CHAINS, context())[0]?.card.projectId).toBeUndefined();
  });

  it('makes every card from findings wait in Backlog, even one nothing blocks', () => {
    const findings = finishTask(
      asked(runningCard()),
      { kind: 'succeeded', resultText: `${HANDOFF}\n${CARDS}` },
      laterContext(),
      { ...RULES, isTemplate: TEMPLATES, cardsKind: () => 'findings' },
    );
    expect(findings.card.cardsProposal?.wait).toBe(true);
    expect(findings.events.find((e) => e.type === 'chain.cards_proposed')).toMatchObject({ wait: true });
    const made = makeTicketCards(findings.card, CHAINS, laterContext());
    expect(made.map((m) => m.card.column)).toEqual(['backlog', 'backlog']);
    expect(made[0]?.events.map((e) => e.type)).toEqual(['card.created']);
  });

  it('notes the made cards on the approval', () => {
    const source = lastTaskProposes();
    const approved = approveCard(source, {}, laterContext(), ['c1', 'c2']);
    expect(approved.events.at(-1)).toMatchObject({ type: 'card.approved', madeCards: ['c1', 'c2'] });
    expect(approved.card.cardsProposal).toBeUndefined();
  });
});

describe('unblocking', () => {
  const made = () => makeTicketCards(lastTaskProposes(), CHAINS, laterContext()).map((c) => c.card);
  const done = (c: Card, extra: Partial<Card> = {}): Card => ({ ...c, column: 'done', ...extra });

  it('counts a blocker as cleared once Done, and merged when it opened a pull request', () => {
    const [first] = made() as [Card];
    expect(isCleared(first)).toBe(false);
    expect(isCleared(done(first))).toBe(true);
    expect(isCleared(done(first, { pullRequestUrl: 'u' }))).toBe(false);
    expect(isCleared(done(first, { pullRequestUrl: 'u', pullRequestMergedAt: 't' }))).toBe(true);
  });

  it('moves a Backlog card to Ready once its last blocker clears, naming the blocker', () => {
    const [first, second] = made() as [Card, Card];
    const cleared = done(first);
    const [moved] = unblockedCards(cleared, [first, second], context());
    expect(moved?.card.column).toBe('ready');
    expect(moved?.events[0]).toMatchObject({
      type: 'card.moved_to_ready',
      actor: { kind: 'server' },
      unblockedBy: first.id,
    });
  });

  it('moves nothing while the blocker or another blocker holds it, or once it left Backlog', () => {
    const [first, second] = made() as [Card, Card];
    expect(unblockedCards(first, [first, second], context())).toEqual([]);
    const other: Card = { ...first, id: 'other' };
    const both: Card = { ...second, blockedBy: [first.id, 'other'] };
    expect(unblockedCards(done(first), [first, both, other], context())).toEqual([]);
    expect(unblockedCards(done(first), [first, { ...second, column: 'ready' }], context())).toEqual([]);
    expect(unblockedCards(done(first), [first, { ...second, away: { kind: 'archived', at: 't' } }], context())).toEqual(
      [],
    );
  });

  it('lets a blocker that is gone or deleted hold nothing back', () => {
    const [first, second] = made() as [Card, Card];
    const both: Card = { ...second, blockedBy: [first.id, 'gone', 'deleted'] };
    const deleted: Card = { ...first, id: 'deleted', away: { kind: 'deleted', at: 't' } };
    expect(unblockedCards(done(first), [first, both, deleted], context())).toHaveLength(1);
  });
});
