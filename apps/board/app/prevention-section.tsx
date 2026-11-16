import Link from 'next/link';
import type { ReactElement } from 'react';
import type { CardDetailView } from '@agent-board/events';
import { preventionList } from '../lib/prevention';

/** On a failed card: each failure analysis, the prevention cards it made, and the ideas it dropped and why. */
export function PreventionSection({ card }: { card: Pick<CardDetailView, 'preventions'> }): ReactElement | null {
  const rows = preventionList(card);
  if (rows.length === 0) return null;
  return (
    <>
      <h2>Prevention</h2>
      {rows.map((row) => (
        <section key={row.id} className="prevention">
          <p>
            {row.heading}
            {row.cost !== undefined && <span className="dim"> · {row.cost}</span>}
          </p>
          {row.made.length > 0 && (
            <ul>
              {row.made.map((made) => (
                <li key={made.link.href}>
                  <Link href={made.link.href}>{made.link.text}</Link>
                  <span className="dim">
                    {' '}
                    · {made.column} · <code>{made.key}</code>
                  </span>
                </li>
              ))}
            </ul>
          )}
          {row.dropped.length > 0 && (
            <>
              <p className="dim">Dropped:</p>
              <ul>
                {row.dropped.map((idea, i) => (
                  <li key={i}>
                    {idea.text}
                    <span className="dim"> — {idea.why}</span>
                    {idea.duplicateOf && (
                      <>
                        {' '}
                        (<Link href={idea.duplicateOf.href}>{idea.duplicateOf.text}</Link>)
                      </>
                    )}
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      ))}
    </>
  );
}
