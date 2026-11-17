import Link from 'next/link';
import type { ReactElement } from 'react';
import type { CardDetailView } from '@agent-board/events';
import { ticketSection, type TicketRow } from '../lib/tickets';

/**
 * Ticket cards on the card page: the cards its last task proposed, which approving makes; for a ticket card, where it
 * came from and what blocks it; and the ticket cards an approval made.
 */
export function TicketSection({
  card,
}: {
  card: Pick<CardDetailView, 'proposedCards' | 'ticket' | 'blockedBy' | 'madeCards'>;
}): ReactElement | null {
  const section = ticketSection(card);
  if (!section) return null;
  return (
    <section className="tickets">
      {section.proposed.length > 0 && (
        <>
          <h2>Cards to make when you approve</h2>
          <ol>
            {section.proposed.map((p) => (
              <li key={p.number}>
                <details>
                  <summary>
                    {p.title}
                    <span className="dim"> · {p.facts}</span>
                  </summary>
                  <p className="pre">{p.goal}</p>
                </details>
              </li>
            ))}
          </ol>
        </>
      )}
      {section.source && (
        <p>
          <Link href={section.source.href}>{section.source.text}</Link>
        </p>
      )}
      <Rows heading="Blocked by" rows={section.blockers} />
      <Rows heading="Cards made" rows={section.made} />
    </section>
  );
}

function Rows({ heading, rows }: { heading: string; rows: readonly TicketRow[] }): ReactElement | null {
  if (rows.length === 0) return null;
  return (
    <>
      <h2>{heading}</h2>
      <ul>
        {rows.map((r) => (
          <li key={r.link.href}>
            <Link href={r.link.href}>{r.link.text}</Link>
            <span className="dim"> · {r.state}</span>
          </li>
        ))}
      </ul>
    </>
  );
}
