'use client';

import type { ReactElement } from 'react';
import type { ProjectView } from '@agent-board/events';
import { PROJECT_COLORS, autoColor, colorChoiceLabel } from '../../lib/projects';
import { serverApi } from '../server-api';
import { useSave } from './project-pane';

interface Props {
  readonly project: ProjectView;
  readonly onSaved: (project: ProjectView) => void;
}

/**
 * The project's colour, which tints its cards and marks it in the sidebar: Auto, the one worked out from its id, or
 * one picked from the palette. A click saves it.
 */
export function ProjectColor({ project, onSaved }: Props): ReactElement {
  const { error, busy, run } = useSave(onSaved);
  const pick = (color: string | undefined) => {
    if (color !== project.color) run(() => serverApi.setProjectColor(project.id, color));
  };
  return (
    <section className="project-color">
      <h2>Colour</h2>
      <p className="hint">Tints this project’s cards and marks it in the sidebar’s project list.</p>
      <div className="project-swatches" role="group" aria-label="Colour">
        <button
          type="button"
          className="swatch auto"
          aria-pressed={project.color === undefined}
          disabled={busy}
          title={colorChoiceLabel(undefined)}
          onClick={() => {
            pick(undefined);
          }}
        >
          <i style={{ background: autoColor(project.id) }} aria-hidden />
          Auto
        </button>
        {PROJECT_COLORS.map((color) => (
          <button
            key={color}
            type="button"
            className="swatch"
            aria-pressed={project.color === color}
            aria-label={colorChoiceLabel(color)}
            title={colorChoiceLabel(color)}
            disabled={busy}
            onClick={() => {
              pick(color);
            }}
          >
            <i style={{ background: color }} aria-hidden />
          </button>
        ))}
      </div>
      {error && <p className="error">{error}</p>}
    </section>
  );
}
