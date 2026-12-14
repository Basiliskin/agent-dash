import type { AgentView, ProjectReview, ReviewStep, Strictness } from '@agent-board/events';

/** The three strictness levels, as the Projects page offers them, each with what it changes. */
export const STRICTNESS_CHOICES: readonly { value: Strictness; label: string; hint: string }[] = [
  { value: 'light', label: 'Light', hint: 'Only proven bugs and security holes send the work back.' },
  { value: 'normal', label: 'Normal', hint: 'A broken written project rule sends it back too.' },
  { value: 'strict', label: 'Strict', hint: 'Reviewers also list notes, which stop the card for you.' },
];

/** One line of a project's "Review steps" list. */
export interface ReviewStepRow {
  readonly agent: string;
  /** Its own strictness; the project's when absent. */
  readonly strictness?: Strictness;
  /** The agent no longer reviews, or its folder is gone: the next save drops it. */
  readonly gone?: true;
}

/** The agents that can be review steps: those whose agent.json says they review. */
export function reviewerNames(agents: readonly AgentView[]): string[] {
  return agents.filter((a) => a.reviews === true).map((a) => a.name);
}

/** The project's steps in order, each marked when its agent can no longer be one. */
export function reviewStepRows(review: ProjectReview, reviewers: readonly string[]): ReviewStepRow[] {
  return review.steps.map((s) => ({ ...s, ...(reviewers.includes(s.agent) ? {} : { gone: true as const }) }));
}

/** The reviewers not yet among the steps, for the "Add a step" picker. */
export function addableReviewers(rows: readonly ReviewStepRow[], reviewers: readonly string[]): string[] {
  return reviewers.filter((name) => !rows.some((r) => r.agent === name));
}

/** The steps with one more at the end. */
export function addStep(rows: readonly ReviewStepRow[], agent: string): ReviewStepRow[] {
  return [...rows, { agent }];
}

/** The steps without one. */
export function removeStep(rows: readonly ReviewStepRow[], agent: string): ReviewStepRow[] {
  return rows.filter((r) => r.agent !== agent);
}

/** The steps with one moved a place earlier (-1) or later (1); unchanged at either end. */
export function moveStep(rows: readonly ReviewStepRow[], agent: string, by: -1 | 1): ReviewStepRow[] {
  const from = rows.findIndex((r) => r.agent === agent);
  const to = from + by;
  if (from === -1 || to < 0 || to >= rows.length) return [...rows];
  const moved = rows.filter((_, i) => i !== from);
  moved.splice(to, 0, ...rows.slice(from, from + 1));
  return moved;
}

/** The steps with one held to its own strictness, or back to the project's (`undefined`). */
export function stepStrictness(
  rows: readonly ReviewStepRow[],
  agent: string,
  strictness: Strictness | undefined,
): ReviewStepRow[] {
  return rows.map((r) => {
    if (r.agent !== agent) return r;
    return strictness === undefined ? { agent: r.agent, ...(r.gone ? { gone: r.gone } : {}) } : { ...r, strictness };
  });
}

/** What to save: the steps whose agents still review, in order, with the project's strictness. */
export function reviewToSave(rows: readonly ReviewStepRow[], strictness: Strictness): ProjectReview {
  const steps = rows
    .filter((r) => r.gone !== true)
    .map((r): ReviewStep =>
      r.strictness === undefined ? { agent: r.agent } : { agent: r.agent, strictness: r.strictness },
    );
  return { steps, strictness };
}
