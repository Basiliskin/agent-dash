'use client';

import Link from 'next/link';
import { useEffect, useState, type ReactElement } from 'react';
import type { CardDetailView, LiveItem, SessionLineView, TaskView } from '@agent-board/events';
import { columnLabel } from '../lib/board-columns';
import { applyLiveItem, describeLine } from '../lib/card-detail';
import { serverApi } from './server-api';

/** One card: its goal, its task, and every step the agent takes, live. */
export function CardView({ id }: { id: string }): ReactElement {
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

  if (error) return <p className="error">{error}</p>;
  if (!card) return <p>Loading…</p>;
  return (
    <main className="card-page">
      <Link href="/">← Board</Link>
      <h1>{card.title}</h1>
      <p className="column-tag">{columnLabel(card.column)}</p>
      <p className="goal">{card.goal}</p>
      {card.tasks.map((task) => (
        <TaskPanel key={task.id} task={task} />
      ))}
      <h2>Session</h2>
      <ol className="session">
        {card.sessionLines.map((line) => (
          <SessionLine key={line.id} line={line} />
        ))}
      </ol>
    </main>
  );
}

function TaskPanel({ task }: { task: TaskView }): ReactElement {
  return (
    <section className="task">
      <h2>
        {task.agent}: {task.status}
      </h2>
      {task.branch && (
        <p>
          Branch: <code>{task.branch}</code>
        </p>
      )}
      {task.failure && <p className="error">Failed: {JSON.stringify(task.failure)}</p>}
      {task.handoffNote && (
        <dl className="handoff">
          <dt>Done</dt>
          <dd>{task.handoffNote.done}</dd>
          <dt>Found</dt>
          <dd>{task.handoffNote.found}</dd>
          <dt>Left</dt>
          <dd>{task.handoffNote.left}</dd>
          <dt>Risks</dt>
          <dd>{task.handoffNote.risks}</dd>
        </dl>
      )}
    </section>
  );
}

function SessionLine({ line }: { line: SessionLineView }): ReactElement {
  const { label, tone } = describeLine(line);
  return (
    <li className={`line ${tone}`}>
      <span className="label">{label}</span>
      <span className="text">{line.text}</span>
    </li>
  );
}
