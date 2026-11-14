'use client';

import Link from 'next/link';
import { useCallback, useState, type ReactElement } from 'react';
import type { ScheduleView } from '@agent-board/events';
import { scheduleRow } from '../../lib/schedules';
import { serverApi } from '../server-api';
import { usePolling, useServerError } from '../use-polling';

/** The schedule files under `schedules/`, with their next run. The board only reads them. */
export function SchedulesPage(): ReactElement {
  const [schedules, setSchedules] = useState<ScheduleView[]>();
  const { error, fail, clear } = useServerError();
  const refresh = useCallback(() => {
    serverApi.schedules().then((next) => {
      setSchedules(next);
      clear();
    }, fail);
  }, [clear, fail]);
  usePolling(refresh);

  return (
    <main className="fleet">
      <nav className="top-nav">
        <Link href="/">← Board</Link>
        <Link href="/fleet">Fleet</Link>
        <Link href="/agents">Agents</Link>
      </nav>
      <h1>Schedules</h1>
      {error && <p className="error">{error}</p>}
      {schedules?.length === 0 && (
        <p className="hint">No schedule files. Add one under schedules/ to make cards on a timer.</p>
      )}
      {schedules && schedules.length > 0 && <SchedulesTable schedules={schedules} />}
    </main>
  );
}

function SchedulesTable({ schedules }: { schedules: readonly ScheduleView[] }): ReactElement {
  return (
    <table>
      <thead>
        <tr>
          <th>Schedule</th>
          <th>When</th>
          <th>Makes</th>
          <th>Next run</th>
          <th>Last card</th>
        </tr>
      </thead>
      <tbody>
        {schedules.map((view) => {
          const row = scheduleRow(view);
          return (
            <tr key={row.name} className={row.problem ? 'stuck' : undefined}>
              <td>
                {row.name}
                {row.problem && <p className="error">{row.problem}</p>}
              </td>
              <td>
                <code>{row.cron}</code>
              </td>
              <td>{row.makes}</td>
              <td>{row.next}</td>
              <td>{row.lastCardId && <Link href={`/cards/${row.lastCardId}`}>Open</Link>}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
