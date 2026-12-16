'use client';

import { useState, type ReactElement } from 'react';
import type { ProjectView } from '@agent-board/events';
import { BACKLOG_KIND_ROWS, readyAtOnceForm, readyAtOnceToSave, tickKind } from '../../lib/ready-at-once';
import { serverApi } from '../server-api';
import { TickBox, useSave } from './project-pane';

interface Props {
  readonly project: ProjectView;
  readonly onSaved: (project: ProjectView) => void;
}

/**
 * The project's "Backlog" section: whether new cards of each ticked kind move to Ready as soon as they are made, so
 * they start without the user. Cards already in Backlog stay there.
 */
export function ProjectBacklog({ project, onSaved }: Props): ReactElement {
  const [form, setForm] = useState(readyAtOnceForm(project.readyAtOnce));
  const { error, busy, run } = useSave(onSaved);
  return (
    <section className="project-backlog">
      <h2>Backlog</h2>
      <p className="hint">Whether new cards in this project wait for you to move them to Ready.</p>
      <TickBox
        on={form.on}
        onTick={(on) => {
          setForm({ ...form, on });
        }}
      >
        Move these cards to Ready at once
      </TickBox>
      <ul className={form.on ? undefined : 'off'}>
        {BACKLOG_KIND_ROWS.map((row) => (
          <li key={row.kind}>
            <label>
              <input
                type="checkbox"
                checked={form.kinds.includes(row.kind)}
                disabled={!form.on}
                onChange={(e) => {
                  setForm(tickKind(form, row.kind, e.target.checked));
                }}
              />
              {row.label}
            </label>
            <small className="dim">{row.hint}</small>
          </li>
        ))}
      </ul>
      <p className="hint">
        Cards you did not tick wait in Backlog as before. A ticket card still waits for its blockers. Cards already in
        Backlog stay there.
      </p>
      {error && <p className="error">{error}</p>}
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          run(() => serverApi.setProjectReadyAtOnce(project.id, readyAtOnceToSave(form)));
        }}
      >
        Save Backlog setting
      </button>
    </section>
  );
}
