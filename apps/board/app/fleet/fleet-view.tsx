'use client';

import Link from 'next/link';
import { useCallback, useState, type ReactElement } from 'react';
import type { FleetView } from '@agent-board/events';
import { initialTask, usageLine } from '../../lib/fleet';
import { serverApi } from '../server-api';
import { usePolling, useServerError } from '../use-polling';
import { FleetLanes } from './fleet-lanes';
import { FleetTaskPane } from './fleet-task';
import './fleet.css';

/**
 * Every running and paused task and the Ready cards waiting to start, in lanes, refreshed every two seconds; the
 * picked task's session, live, beside them. It opens on the task most in need of a look.
 */
export function FleetPage(): ReactElement {
  const [fleet, setFleet] = useState<FleetView>();
  const [picked, setPicked] = useState<string>();
  const { error, fail, clear } = useServerError();
  const refresh = useCallback(() => {
    serverApi.fleet().then((next) => {
      setFleet(next);
      clear();
    }, fail);
  }, [fail, clear]);
  usePolling(refresh);
  const tasks = fleet?.tasks ?? [];
  const known = tasks.some((t) => t.taskId === picked);
  const shown = known ? picked : initialTask(tasks, fleet?.cardCostLimitUsd ?? Infinity);
  const task = tasks.find((t) => t.taskId === shown);
  return (
    <main className="ui fleet-page">
      <header className="fleet-head">
        <Link className="fleet-back" href="/" aria-label="Board">
          ←
        </Link>
        <h1>Fleet</h1>
        {fleet && <UsageBar fleet={fleet} />}
      </header>
      {error && <p className="error">{error}</p>}
      {fleet && (
        <div className="fleet-split">
          <FleetLanes fleet={fleet} picked={shown} onPick={setPicked} />
          <section className="fleet-pane">
            {task ? (
              <FleetTaskPane key={task.taskId} task={task} costLimitUsd={fleet.cardCostLimitUsd} />
            ) : (
              <p className="dim">No task is running or paused.</p>
            )}
          </section>
        </div>
      )}
    </main>
  );
}

/** Plan usage as a bar, red while it holds new starts, with when it resets. */
function UsageBar({ fleet }: { readonly fleet: FleetView }): ReactElement {
  const { capacity } = fleet;
  const { text, held } = usageLine(capacity, new Date());
  const percent = Math.min(100, (capacity.fiveHourUtilization ?? 0) * 100);
  return (
    <span className="fleet-usage">
      <span className="fleet-usage-track" title={`New starts wait from ${String(capacity.usageHold * 100)}%`}>
        <span className={held ? 'bad' : 'ok'} style={{ width: `${String(percent)}%` }} />
        <i style={{ left: `${String(capacity.usageHold * 100)}%` }} />
      </span>
      <small className={held ? 'bad' : 'dim'}>{text}</small>
    </span>
  );
}
