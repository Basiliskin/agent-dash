import { describe, expect, it } from 'vitest';
import { ticketSection } from './tickets';

const blocker = { cardId: 'c1', title: 'Store the setting', column: 'done' as const, cleared: true };
const waiting = { cardId: 'c2', title: 'Show the switch', column: 'backlog' as const, cleared: false };

describe('ticketSection', () => {
  it('lists the cards a task proposed, with their template and what blocks them', () => {
    const section = ticketSection({
      proposedCards: [
        { title: 'Store', goal: 'Save it', template: 'build', blockedBy: [] },
        { title: 'Show', goal: 'Show it', template: 'full', blockedBy: [1] },
      ],
    });
    expect(section?.proposed).toEqual([
      { number: 1, title: 'Store', facts: 'build · starts at once', goal: 'Save it' },
      { number: 2, title: 'Show', facts: 'full · blocked by 1', goal: 'Show it' },
    ]);
    expect(section?.source).toBeUndefined();
  });

  it('says a finding nothing blocks waits in Backlog', () => {
    const section = ticketSection({
      proposedCards: [{ title: 'Check the owner', goal: 'Refuse others', template: 'build', blockedBy: [] }],
      proposedCardsWait: true,
    });
    expect(section?.proposed[0]?.facts).toBe('build · waits in Backlog');
  });

  it('links a ticket card to the card it came from, and lists its blockers and the cards made', () => {
    const section = ticketSection({
      ticket: { cardId: 'src', title: 'Dark mode', number: 2 },
      blockedBy: [blocker],
      madeCards: [waiting],
    });
    expect(section).toEqual({
      proposed: [],
      source: { href: '/cards/src', text: 'Ticket 2 of Dark mode' },
      blockers: [{ link: { href: '/cards/c1', text: 'Store the setting' }, state: 'cleared' }],
      made: [{ link: { href: '/cards/c2', text: 'Show the switch' }, state: 'Backlog' }],
    });
  });

  it('shows nothing for a card with no ticket parts', () => {
    expect(ticketSection({})).toBeUndefined();
  });
});
