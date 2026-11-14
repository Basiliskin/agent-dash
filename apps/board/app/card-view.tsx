'use client';

import { useEffect, useState, type ReactElement } from 'react';
import type { CardDetailView, LiveItem, TraceEntryView } from '@agent-board/events';
import { applyLiveItem } from '../lib/card-detail';
import { cardVersion } from '../lib/card-files';
import { OVERVIEW, initialPane } from '../lib/card-page';
import { CardHeader } from './card-header';
import { CardOverview } from './card-overview';
import { CardRail, TaskPane } from './card-tasks';
import { serverApi } from './server-api';
import './card.css';

/**
 * One card: its actions in the header, a rail with its overview and each task, and the picked one beside it. It
 * opens on the task that needs you, and its sessions stay live.
 */
export function CardView({ id }: { id: string }): ReactElement {
  const { card, error } = useLiveCard(id);
  const trace = useTrace(id, card ? cardVersion(card) : undefined);
  const [picked, setPicked] = useState<string>();
  if (error) return <p className="error">{error}</p>;
  if (!card) return <p>Loading…</p>;
  const known = picked === OVERVIEW || card.tasks.some((t) => t.id === picked);
  const pane = picked !== undefined && known ? picked : initialPane(card);
  const task = card.tasks.find((t) => t.id === pane);
  return (
    <main className="ui card-page">
      <CardHeader card={card} />
      <div className="card-split">
        <CardRail card={card} trace={trace} pane={pane} onPane={setPicked} />
        <div className="card-pane">
          {task ? (
            <TaskPane key={task.id} card={card} task={task} trace={trace} />
          ) : (
            <CardOverview card={card} trace={trace} />
          )}
        </div>
      </div>
    </main>
  );
}

/** The card, with new session lines added as they arrive and the whole card loaded again when it moves. */
function useLiveCard(id: string): { card?: CardDetailView; error?: string } {
  const [card, setCard] = useState<CardDetailView>();
  const [error, setError] = useState<string>();
  useEffect(() => {
    const load = () => {
      serverApi.card(id).then(setCard, (e: unknown) => {
        setError(String(e));
      });
    };
    const source = new EventSource(serverApi.liveUrl(id));
    source.onmessage = (message: MessageEvent<string>) => {
      const item = JSON.parse(message.data) as LiveItem;
      setCard((current) => (current ? applyLiveItem(current, item).card : current));
      if (item.type === 'card_changed') load();
    };
    load();
    return () => {
      source.close();
    };
  }, [id]);
  return { ...(card ? { card } : {}), ...(error === undefined ? {} : { error }) };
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
