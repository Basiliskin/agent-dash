'use client';

import { useState, type ReactElement } from 'react';
import type { ProjectView } from '@agent-board/events';
import { limitToSave } from '../../lib/projects';
import { serverApi } from '../server-api';
import { useSave } from './project-pane';

interface Props {
  readonly project: ProjectView;
  readonly onSaved: (project: ProjectView) => void;
}

/**
 * How many of the project's cards may be working at once, in Running or Needs review. Empty for no limit. Its Ready
 * cards wait while it is full.
 */
export function ProjectLimit({ project, onSaved }: Props): ReactElement {
  const [text, setText] = useState(project.limit === undefined ? '' : String(project.limit));
  const { error, busy, run } = useSave(onSaved);
  return (
    <section className="project-limit">
      <h2>Working cards</h2>
      <p className="hint">
        At most this many of this project’s cards in Running or Needs review at once; the next waits in Ready. Empty for
        no limit.
      </p>
      <label>
        Limit{' '}
        <input
          type="number"
          min={1}
          step={1}
          inputMode="numeric"
          placeholder="No limit"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
          }}
        />
      </label>
      {error && <p className="error">{error}</p>}
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          run(() => serverApi.setProjectLimit(project.id, limitToSave(text)));
        }}
      >
        Save limit
      </button>
    </section>
  );
}
