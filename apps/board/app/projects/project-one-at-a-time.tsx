'use client';

import type { ReactElement } from 'react';
import type { ProjectView } from '@agent-board/events';
import { serverApi } from '../server-api';
import { TickBox, useSave } from './project-pane';

interface Props {
  readonly project: ProjectView;
  readonly onSaved: (project: ProjectView) => void;
}

/** Whether only one of the project's cards runs at a time. A tick saves it. */
export function ProjectOneAtATime({ project, onSaved }: Props): ReactElement {
  const { error, busy, run } = useSave(onSaved);
  return (
    <section className="project-one-at-a-time">
      <h2>Cards at once</h2>
      <fieldset disabled={busy}>
        <TickBox
          on={project.oneAtATime}
          onTick={(on) => {
            run(() => serverApi.setProjectOneAtATime(project.id, on));
          }}
        >
          Run one card at a time
        </TickBox>
      </fieldset>
      <p className="hint">
        While one of this project’s cards is running, its other cards wait in Ready and other projects’ cards take the
        free slots. A paused card, or one waiting for your review or merge, does not hold the project.
      </p>
      {error && <p className="error">{error}</p>}
    </section>
  );
}
