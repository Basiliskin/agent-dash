'use client';

import type { ReactElement } from 'react';
import { usageStrip, type UsageMeter } from '../lib/usage';
import { useShell } from './shell-data';

/**
 * Plan usage on top of every page: the five-hour session and the week, each a bar with a tick where usage would be at
 * an even pace and, on the session, a line where new starts wait. It turns amber while new starts wait.
 */
export function UsageStrip(): ReactElement | null {
  const { capacity, now } = useShell();
  const strip = capacity && usageStrip(capacity, now);
  if (!strip) return null;
  return (
    <div className={`usage-strip${strip.held ? ' held' : ''}`} role="status" aria-label="Plan usage">
      {strip.meters.map((m) => (
        <Meter key={m.label} meter={m} />
      ))}
      {strip.held && <span className="usage-held">New starts wait until the five-hour window resets</span>}
    </div>
  );
}

function Meter({ meter }: { readonly meter: UsageMeter }): ReactElement {
  return (
    <div className={`usage-meter ${meter.level}`}>
      <span className="usage-label">{meter.label}</span>
      <span className="usage-track" aria-hidden>
        <i className="usage-fill" style={{ width: `${String(meter.percent)}%` }} />
        {meter.pacePercent !== undefined && (
          <i className="usage-pace" style={{ left: `${String(meter.pacePercent)}%` }} title="Even pace" />
        )}
        {meter.holdPercent !== undefined && (
          <i
            className="usage-hold"
            style={{ left: `${String(meter.holdPercent)}%` }}
            title={`New starts wait at ${String(meter.holdPercent)}%`}
          />
        )}
      </span>
      <span className="usage-words">{meter.words}</span>
    </div>
  );
}
