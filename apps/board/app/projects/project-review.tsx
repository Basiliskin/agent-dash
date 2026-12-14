'use client';

import { useEffect, useState, type ReactElement } from 'react';
import type { ProjectView, Strictness } from '@agent-board/events';
import {
  addStep,
  addableReviewers,
  moveStep,
  removeStep,
  reviewStepRows,
  reviewToSave,
  reviewerNames,
  stepStrictness,
  STRICTNESS_CHOICES,
  type ReviewStepRow,
} from '../../lib/review-steps';
import { serverApi } from '../server-api';
import { useSave } from './project-pane';

interface Props {
  readonly project: ProjectView;
  readonly onSaved: (project: ProjectView) => void;
}

/**
 * The project's "Review steps": the reviewers every new repo card gets after its work, in order, and how strict they
 * are. Cards made before a save keep what they had.
 */
export function ProjectReview({ project, onSaved }: Props): ReactElement {
  const { rows, setRows, reviewers, strictness, setStrictness, error, busy, save } = useReview(project, onSaved);
  const addable = addableReviewers(rows, reviewers);
  return (
    <section className="project-review">
      <h2>Review steps</h2>
      <p className="hint">Added after the work on every new repo card in this project, in this order.</p>
      <StrictnessPicker strictness={strictness} onPick={setStrictness} />
      {rows.length === 0 && <p className="dim">No review steps: cards keep the chain they are made with.</p>}
      <ol>
        {rows.map((row, i) => (
          <StepLine
            key={row.agent}
            row={row}
            first={i === 0}
            last={i === rows.length - 1}
            rows={rows}
            onRows={setRows}
          />
        ))}
      </ol>
      {addable.length > 0 && (
        <AddStep
          addable={addable}
          onAdd={(agent) => {
            setRows(addStep(rows, agent));
          }}
        />
      )}
      {error && <p className="error">{error}</p>}
      <button type="button" disabled={busy} onClick={save}>
        Save review steps
      </button>
    </section>
  );
}

/** Loads the agents that review, keeps the edited steps, and saves them, keeping the server's reason when it refuses. */
function useReview(project: ProjectView, onSaved: (project: ProjectView) => void) {
  const [reviewers, setReviewers] = useState<string[]>([]);
  const [rows, setRows] = useState<ReviewStepRow[]>(project.review.steps);
  const [strictness, setStrictness] = useState(project.review.strictness);
  const [loadError, setLoadError] = useState<string>();
  const { error, busy, run } = useSave(onSaved);
  useEffect(() => {
    serverApi.agents().then(
      (agents) => {
        const names = reviewerNames(agents);
        setReviewers(names);
        setRows(reviewStepRows(project.review, names));
      },
      (e: unknown) => {
        setLoadError(String(e));
      },
    );
  }, [project.review]);
  const save = () => {
    run(() => serverApi.setProjectReview(project.id, reviewToSave(rows, strictness)));
  };
  return { rows, setRows, reviewers, strictness, setStrictness, error: error ?? loadError, busy, save };
}

interface StepProps {
  readonly row: ReviewStepRow;
  readonly first: boolean;
  readonly last: boolean;
  readonly rows: readonly ReviewStepRow[];
  readonly onRows: (rows: ReviewStepRow[]) => void;
}

function StepLine({ row, first, last, rows, onRows }: StepProps): ReactElement {
  return (
    <li className={row.gone ? 'gone' : undefined}>
      <span>{row.agent}</span>
      <select
        aria-label={`${row.agent}’s strictness`}
        value={row.strictness ?? ''}
        onChange={(e) => {
          onRows(stepStrictness(rows, row.agent, e.target.value === '' ? undefined : (e.target.value as Strictness)));
        }}
      >
        <option value="">Project’s</option>
        {STRICTNESS_CHOICES.map((c) => (
          <option key={c.value} value={c.value}>
            {c.label}
          </option>
        ))}
      </select>
      <button
        type="button"
        disabled={first}
        aria-label={`Move ${row.agent} up`}
        onClick={() => {
          onRows(moveStep(rows, row.agent, -1));
        }}
      >
        ↑
      </button>
      <button
        type="button"
        disabled={last}
        aria-label={`Move ${row.agent} down`}
        onClick={() => {
          onRows(moveStep(rows, row.agent, 1));
        }}
      >
        ↓
      </button>
      <button
        type="button"
        onClick={() => {
          onRows(removeStep(rows, row.agent));
        }}
      >
        Remove
      </button>
      {row.gone && <small className="dim">no longer reviews: dropped on save</small>}
    </li>
  );
}

function StrictnessPicker({
  strictness,
  onPick,
}: {
  strictness: Strictness;
  onPick: (strictness: Strictness) => void;
}): ReactElement {
  const hint = STRICTNESS_CHOICES.find((c) => c.value === strictness)?.hint;
  return (
    <label>
      Strictness{' '}
      <select
        value={strictness}
        onChange={(e) => {
          onPick(e.target.value as Strictness);
        }}
      >
        {STRICTNESS_CHOICES.map((c) => (
          <option key={c.value} value={c.value}>
            {c.label}
          </option>
        ))}
      </select>
      {hint && <small className="dim"> {hint}</small>}
    </label>
  );
}

function AddStep({ addable, onAdd }: { addable: readonly string[]; onAdd: (agent: string) => void }): ReactElement {
  return (
    <label>
      Add a step{' '}
      <select
        value=""
        onChange={(e) => {
          onAdd(e.target.value);
        }}
      >
        <option value="">Pick a reviewer…</option>
        {addable.map((name) => (
          <option key={name} value={name}>
            {name}
          </option>
        ))}
      </select>
    </label>
  );
}
