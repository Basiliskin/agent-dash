'use client';

import Link from 'next/link';
import type { ReactElement } from 'react';
import type { FleetTaskView } from '@agent-board/events';
import { linesOf } from '../../lib/card-page';
import { meters, statusText, troubles } from '../../lib/fleet';
import { ControlButtons } from '../card-header';
import { CardSession } from '../card-session';
import { useLiveCard } from '../use-live-card';
import '../card.css';

interface PaneProps {
  readonly task: FleetTaskView;
  readonly costLimitUsd: number;
}

/** The picked task: its card and step, Pause/Resume/Kill, what is wrong, its limits as meters, and its live session. */
export function FleetTaskPane({ task, costLimitUsd }: PaneProps): ReactElement {
  const { card, error } = useLiveCard(task.cardId);
  return (
    <>
      <div className="fleet-task-head">
        <div>
          <h2>
            <Link href={`/cards/${task.cardId}`}>{task.cardTitle}</Link>
          </h2>
          <span className="dim">
            {task.agent} · {task.taskTitle} · step {task.step} of {task.steps} · {statusText(task)}
          </span>
        </div>
        {card && <ControlButtons card={card} />}
      </div>
      <div className="fleet-chips">
        {troubles(task, costLimitUsd).map((t) => (
          <span key={t.kind} className={`chip tone-${t.tone}`}>
            {t.text}
          </span>
        ))}
      </div>
      <div className="fleet-meters">
        {meters(task, costLimitUsd).map((m) => (
          <span key={m.label} className="fleet-meter">
            <small>{m.label}</small>
            <span className="fleet-meter-track">
              <span className={m.tone} style={{ width: `${String(m.percent)}%` }} />
            </span>
            <small className={m.tone === 'ok' ? 'dim' : m.tone}>{m.text}</small>
          </span>
        ))}
      </div>
      {error && <p className="error">{error}</p>}
      {card ? <CardSession lines={linesOf(card, task.taskId)} start="all" /> : <p className="dim">Loading…</p>}
    </>
  );
}
