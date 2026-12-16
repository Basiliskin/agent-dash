'use client';

import { useEffect, useState, type ReactElement } from 'react';
import type { TraceEntryView } from '@agent-board/events';
import { cardVersion } from '../lib/card-files';
import { OVERVIEW, initialPane } from '../lib/card-page';
import { cardTimeline, runsOf, type Run } from '../lib/timeline';
import { CardHeader } from './card-header';
import { CardOverview } from './card-overview';
import { CardRail, TaskPane } from './card-tasks';
import { serverApi } from './server-api';
import { useLiveCard } from './use-live-card';
import './card.css';

/**
 * One card: its actions in the header, a rail with its overview and each task, and the picked one beside it. It
 * opens on the task that needs you, and its sessions stay live.
 */
export function CardView({ id }: { id: string }): ReactElement {
  const { card, error } = useLiveCard(id);
  const trace = useTrace(id, card ? cardVersion(card) : undefined);
  const [picked, setPicked] = useState<string>();
  const [focusRun, setFocusRun] = useState<string>();
  if (error) return <p className="error">{error}</p>;
  if (!card) return <p>Loading…</p>;
  const known = picked === OVERVIEW || card.tasks.some((t) => t.id === picked);
  const pane = picked !== undefined && known ? picked : initialPane(card);
  const task = card.tasks.find((t) => t.id === pane);
  const timeline = cardTimeline(trace, card.tasks);
  const pickPane = (next: string): void => {
    setFocusRun(undefined);
    setPicked(next);
  };
  const openRun = (run: Run): void => {
    setFocusRun(run.key);
    setPicked(run.taskId);
  };
  return (
    <main className="ui card-page">
      <CardHeader card={card} />
      <div className="card-split">
        <CardRail card={card} trace={trace} pane={pane} onPane={pickPane} />
        <div className="card-pane">
          {task ? (
            <TaskPane
              key={`${task.id}:${focusRun ?? ''}`}
              card={card}
              task={task}
              trace={trace}
              runs={runsOf(timeline, task.id)}
              {...(focusRun === undefined ? {} : { focusRun })}
            />
          ) : (
            <CardOverview card={card} trace={trace} timeline={timeline} onOpenRun={openRun} />
          )}
        </div>
      </div>
    </main>
  );
}

/** The card's trace, loaded again whenever its tasks change. */
function useTrace(id: string, version: string | undefined): TraceEntryView[] {
  const [trace, setTrace] = useState<TraceEntryView[]>([]);
  useEffect(() => {
    if (version === undefined) return;
    serverApi.trace(id).then(setTrace, () => undefined);
  }, [id, version]);
  return trace;
}
