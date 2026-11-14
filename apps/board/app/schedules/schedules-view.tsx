'use client';

import Link from 'next/link';
import { useCallback, useState, type ReactElement } from 'react';
import type { IssueSyncView, ScheduleView, WebhookView } from '@agent-board/events';
import { issueSyncLine } from '../../lib/issues';
import { makesText, scheduleRow, webhookCall } from '../../lib/schedules';
import { SERVER_URL, serverApi } from '../server-api';
import { usePolling, useServerError } from '../use-polling';

/** The schedule files under `schedules/`, with their next run. The board only reads them. */
export function SchedulesPage(): ReactElement {
  const [schedules, setSchedules] = useState<ScheduleView[]>();
  const [issues, setIssues] = useState<IssueSyncView>();
  const [webhooks, setWebhooks] = useState<WebhookView[]>();
  const { error, fail, clear } = useServerError();
  const refresh = useCallback(() => {
    Promise.all([serverApi.schedules(), serverApi.issues(), serverApi.webhooks()]).then(
      ([next, nextIssues, nextHooks]) => {
        setSchedules(next);
        setIssues(nextIssues);
        setWebhooks(nextHooks);
        clear();
      },
      fail,
    );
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
      {webhooks && <WebhooksSection webhooks={webhooks} />}
      {issues && <IssuesSection issues={issues} />}
    </main>
  );
}

/** The webhook files under webhooks/: what each call makes, how to call it, and its last card or problem. */
function WebhooksSection({ webhooks }: { webhooks: readonly WebhookView[] }): ReactElement {
  return (
    <section>
      <h2>Webhooks</h2>
      {webhooks.length === 0 && (
        <p className="hint">No webhook files. Add one under webhooks/ to let a local program ask for a card.</p>
      )}
      <ul>
        {webhooks.map((w) => (
          <li key={w.name}>
            <strong>{w.name}</strong> {makesText(w)}
            {w.lastCardId && (
              <>
                {' '}
                <Link href={`/cards/${w.lastCardId}`}>last card</Link>
              </>
            )}
            {w.problem ? <p className="error">{w.problem}</p> : <pre>{webhookCall(w, SERVER_URL)}</pre>}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The GitHub Issues sync: where it reads from, and each issue it made no card from or could not comment on. */
function IssuesSection({ issues }: { issues: IssueSyncView }): ReactElement {
  return (
    <section>
      <h2>GitHub issues</h2>
      <p className="hint">{issueSyncLine(issues)}</p>
      {issues.problems.length > 0 && (
        <ul>
          {issues.problems.map((p) => (
            <li key={p.number}>
              <a href={p.url}>
                #{p.number} {p.title}
              </a>
              : {p.problem}
            </li>
          ))}
        </ul>
      )}
    </section>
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
