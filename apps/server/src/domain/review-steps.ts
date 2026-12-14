import type { ChainStep, HandoffNote, ReviewRequestReason, ReviewStep, Strictness } from '@agent-board/events';
import { DomainError } from './domain-error.js';

/** A card or task without a strictness of its own is held at Normal. */
export const DEFAULT_STRICTNESS: Strictness = 'normal';

const STRICTNESS: readonly Strictness[] = ['light', 'normal', 'strict'];

export function isStrictness(value: unknown): value is Strictness {
  return STRICTNESS.includes(value as Strictness);
}

/** What the board knows of each agent, to place review steps in a chain. */
export interface StepRules {
  readonly changesFiles: (agent: string) => boolean;
  readonly makesCards: (agent: string) => boolean;
}

/** What marks a task as a review step, copied onto whatever is made from it. */
export function reviewMarks(
  step: Pick<ChainStep, 'projectStep' | 'strictness'>,
): Pick<ChainStep, 'projectStep' | 'strictness'> {
  return {
    ...(step.projectStep ? { projectStep: true } : {}),
    ...(step.strictness === undefined ? {} : { strictness: step.strictness }),
  };
}

/** What a step carries beyond its agent and title: its stop and its review marks. */
export function stepMarks(
  step: Pick<ChainStep, 'checkpoint' | 'projectStep' | 'strictness'>,
): Pick<ChainStep, 'checkpoint' | 'projectStep' | 'strictness'> {
  return { ...(step.checkpoint === undefined ? {} : { checkpoint: step.checkpoint }), ...reviewMarks(step) };
}

/** A card's strictness, when it has one. */
export function strictnessField(card: { readonly strictness?: Strictness | undefined }): {
  strictness?: Strictness;
} {
  return card.strictness === undefined ? {} : { strictness: card.strictness };
}

/** What a new card is held to from what made it: its project's strictness, and whether it sets up its project. */
export function heldFields(card: { readonly strictness?: Strictness; readonly setsUpProject?: true }): {
  strictness?: Strictness;
  setsUpProject?: true;
} {
  return { ...strictnessField(card), ...(card.setsUpProject ? { setsUpProject: true } : {}) };
}

/**
 * The chain with the project's review steps after its work. A step whose agent already checks the work (a task after
 * the last one that changes files) marks that task; the others are added at the end, in the project's order. A chain
 * with no work, or one whose last task proposes cards, gets none: a review after it would have nothing to review, or
 * would take the card proposal's place.
 */
export function withReviewSteps(
  chain: readonly ChainStep[],
  steps: readonly ReviewStep[],
  rules: StepRules,
): ChainStep[] {
  const work = chain.map((t) => rules.changesFiles(t.agent)).lastIndexOf(true);
  const last = chain.at(-1);
  if (steps.length === 0 || work === -1 || (last && rules.makesCards(last.agent))) return [...chain];
  const checks = new Set(chain.slice(work + 1).map((t) => t.agent));
  const marked = chain.map((t, i) => {
    const step = i > work ? steps.find((s) => s.agent === t.agent) : undefined;
    return step ? { ...t, ...asStep(step) } : t;
  });
  const added = steps
    .filter((s) => !checks.has(s.agent))
    .map((s) => ({ agent: s.agent, title: `Review the change as ${s.agent}`, ...asStep(s) }));
  return [...marked, ...added];
}

function asStep(step: ReviewStep): Pick<ChainStep, 'projectStep' | 'strictness'> {
  return reviewMarks({ projectStep: true, ...(step.strictness === undefined ? {} : { strictness: step.strictness }) });
}

/** How hard the task holds its card: its own strictness, else the card's, else Normal. */
export function strictnessOf(
  card: { readonly strictness?: Strictness },
  task: { readonly strictness?: Strictness },
): Strictness {
  return task.strictness ?? card.strictness ?? DEFAULT_STRICTNESS;
}

/**
 * The project's review steps as the user sets them: each an agent that changes no files, named once, with a
 * strictness of its own only when it differs from the project's.
 */
export function checkReviewSteps(
  steps: readonly ReviewStep[],
  strictness: Strictness,
  reviewers: ReadonlySet<string>,
): ReviewStep[] {
  if (!isStrictness(strictness)) throw new DomainError('Strictness is light, normal or strict');
  const seen = new Set<string>();
  return steps.map((step) => {
    if (!reviewers.has(step.agent)) {
      throw new DomainError(
        `${step.agent} cannot be a review step: only an agent whose agent.json says "reviews": true can`,
      );
    }
    if (seen.has(step.agent)) throw new DomainError(`${step.agent} is a review step twice`);
    seen.add(step.agent);
    if (step.strictness !== undefined && !isStrictness(step.strictness)) {
      throw new DomainError('Strictness is light, normal or strict');
    }
    const own = step.strictness === undefined || step.strictness === strictness ? {} : { strictness: step.strictness };
    return { agent: step.agent, ...own };
  });
}

const STRICTNESS_NAME: Record<Strictness, string> = { light: 'Light', normal: 'Normal', strict: 'Strict' };

const BLOCKING_WHAT: Record<Strictness, string> = {
  light: 'a bug or a security hole',
  normal: 'a bug, a security hole, or a broken written project rule (CLAUDE.md, an ADR, the glossary, a design guide)',
  strict: 'a bug, a security hole, or a broken written project rule (CLAUDE.md, an ADR, the glossary, a design guide)',
};

const THE_REST: Record<Strictness, readonly string[]> = {
  light: [
    '- Everything else, a broken project rule included (style, taste, a simpler way, a risk you could not prove), goes in your handoff note’s Found or Risks.',
  ],
  normal: [
    '- Everything else (style, taste, a simpler way, a risk you could not prove) goes in your handoff note’s Found or Risks.',
  ],
  strict: [
    '- **Notes**: everything else worth the user’s time (a risk you could not prove, a weak design, a simpler way). Add a `## Notes` section after your handoff note: a numbered list, one note per item, each with its file and line. Notes stop the card for the user’s review; they never send the work back.',
  ],
};

/** How a review agent sorts what it finds, at the strictness its task holds the card. */
export function reviewInstructions(strictness: Strictness): string[] {
  return [
    `## How to sort what you find (strictness: ${STRICTNESS_NAME[strictness]})`,
    '',
    `- **Blocking**: ${BLOCKING_WHAT[strictness]}, that you can prove. The proof is a command that fails, a test you ran, or the rule quoted with where it is written. A suspicion without proof is never blocking.`,
    ...THE_REST[strictness],
    '',
    'When you have blocking findings, add a `## Blocking` section after your handoff note: a numbered list, one finding per item, each with its file and line, what goes wrong and its proof on the lines under it. The agent that fixes them sees only this section, so each finding must stand alone: put the command or test that shows the problem in the finding itself, never "the script above". The card then goes back to the agent that wrote the code with your findings, and you review again after it. Leave the section out when nothing is blocking. Do not propose plan edits or cards in the same message.',
  ];
}

/**
 * Why a finished task's note stops the card: blocking findings, which go back to the work, or a strict review step's
 * notes, which wait for the user. None when the note has neither, or notes below Strict.
 */
export function findingsStop(
  card: { readonly strictness?: Strictness },
  task: { readonly id: string; readonly strictness?: Strictness; readonly handoffNote?: HandoffNote },
): Extract<ReviewRequestReason, { kind: 'blocking_findings' | 'review_notes' }> | undefined {
  if (task.handoffNote?.blocking !== undefined) return { kind: 'blocking_findings', taskId: task.id };
  if (task.handoffNote?.notes === undefined || strictnessOf(card, task) !== 'strict') return undefined;
  return { kind: 'review_notes', taskId: task.id };
}
