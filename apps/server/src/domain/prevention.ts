import type {
  ChainStep,
  DroppedIdea,
  FailureAnalysisResult,
  PreventionMade,
  TaskFailureReason,
} from '@agent-board/events';
import {
  DomainError,
  SERVER,
  createCard,
  type Card,
  type Change,
  type EventContext,
  type FailureAnalysis,
  type Task,
} from './card.js';
import type { AnalysisAnswer, PreventionProposal } from './prevention-answer.js';
import type { Project } from './project.js';
import { PREVENTION_CAP } from './prevention-prompt.js';

/** The failures a failure analysis runs for: limits and crashes. Kills, cost limits and fixable answers never. */
export const PREVENTION_TRIGGERS: ReadonlySet<TaskFailureReason['kind']> = new Set([
  'turn_limit',
  'time_limit',
  'session_error',
  'resume_failed',
  'handoff_note_incomplete',
]);

/** The template prevention cards take. */
export const PREVENTION_TEMPLATE = 'build';

/**
 * Whether the failed task gets a failure analysis: it failed on a trigger, the card is repo work and not itself a
 * prevention card (the loop guard), and the task has had none yet, so failing again after a reject runs none.
 */
export function shouldAnalyse(card: Card, task: Task, analyses: readonly FailureAnalysis[]): boolean {
  return (
    task.status === 'failed' &&
    task.failure !== undefined &&
    PREVENTION_TRIGGERS.has(task.failure.kind) &&
    card.work.kind === 'repo' &&
    card.prevention === undefined &&
    !analyses.some((a) => a.taskId === task.id)
  );
}

function base(card: Card, analysis: Pick<FailureAnalysis, 'id' | 'taskId'>, ctx: EventContext) {
  return {
    id: ctx.nextId(),
    at: ctx.at,
    cardId: card.id,
    actor: SERVER,
    analysisId: analysis.id,
    taskId: analysis.taskId,
  };
}

/** Asks for the failed task's analysis. Refused when `shouldAnalyse` says no. */
export function requestAnalysis(
  card: Card,
  task: Task,
  analyses: readonly FailureAnalysis[],
  ctx: EventContext,
): Change & { analysis: FailureAnalysis } {
  if (!shouldAnalyse(card, task, analyses) || task.failure === undefined) {
    throw new DomainError(`Task ${task.id} gets no failure analysis`);
  }
  const analysis: FailureAnalysis = {
    id: ctx.nextId(),
    cardId: card.id,
    taskId: task.id,
    agent: task.agent,
    failure: task.failure,
    status: 'analysing',
    requestedAt: ctx.at,
  };
  const event = {
    ...base(card, analysis, ctx),
    type: 'prevention.requested' as const,
    agent: task.agent,
    failure: task.failure,
  };
  return { card, events: [event], analyses: [analysis], analysis };
}

function requireAnalysing(analysis: FailureAnalysis): void {
  if (analysis.status !== 'analysing') throw new DomainError(`Failure analysis ${analysis.id} is not analysing`);
}

/** Records why the analysis failed, and what it cost when known. No card is made. */
export function analysisFailed(
  card: Card,
  analysis: FailureAnalysis,
  failure: { message: string; costUsd?: number },
  ctx: EventContext,
): Change {
  requireAnalysing(analysis);
  const result: FailureAnalysisResult = { kind: 'failed', ...failure };
  return {
    card,
    events: [{ ...base(card, analysis, ctx), type: 'prevention.failed', ...failure }],
    analyses: [{ ...analysis, status: 'failed', result }],
  };
}

/** The new card's goal: the failure, the evidence, what to change on main, and the proof every builder owes. */
export function preventionGoal(proposal: PreventionProposal, failed: Card, analysis: FailureAnalysis): string {
  const { goal, evidence, changes, whyMainLacksIt, proof } = proposal;
  return [
    goal,
    '',
    `Made by the failure analysis of task ${analysis.taskId} (${analysis.agent}) on card "${failed.title}" (${failed.id}), which failed with ${analysis.failure.kind}.`,
    '',
    'Evidence from the failed session:',
    ...evidence.map((e) => `- line ${e.line}: ${e.why}`),
    '',
    'What to change on main:',
    ...changes.map((c) => `- ${c.file} (${c.lines}): ${c.what}`),
    '',
    `Why main does not fix it already: ${whyMainLacksIt}`,
    '',
    'Proof of no regressions:',
    proof.kind === 'test'
      ? `- Add a test that replays the failing pattern and fails before the fix: ${proof.how}`
      : `- The cause cannot be replayed in a test (sandbox or browser behaviour). Do this manual check instead and report it in your handoff note: ${proof.how}`,
    '- Pass `npm run check:full`.',
  ].join('\n');
}

/**
 * What planning starts from: the failed card as it is now, its project when it has one, every card, the build chain
 * and the session's answer.
 */
export interface PreventionPlan {
  readonly failed: Card;
  readonly project?: Pick<Project, 'name' | 'archived'>;
  readonly analysis: FailureAnalysis;
  readonly answer: AnalysisAnswer;
  readonly cards: readonly Card[];
  readonly tasks: readonly ChainStep[];
  readonly costUsd: number;
  readonly base: string;
  readonly commit: string;
}

/**
 * Makes a Backlog card with the build chain for each proposal, at most three, linked to the failed card and task.
 * A key repeated in the answer, or held by a prevention card not yet Done, makes no card. The failed card's own change
 * comes last and records what was made and dropped; save them all in one transaction. Refused when the failed card's
 * project is archived, since no card is made in an archived project.
 */
export function planPrevention(plan: PreventionPlan, ctx: EventContext): Change[] {
  const { failed, analysis, answer, project } = plan;
  requireAnalysing(analysis);
  if (project?.archived) throw new DomainError(`Project ${project.name} is archived, so no prevention card is made`);
  const dropped: DroppedIdea[] = [...answer.dropped];
  const kept: PreventionProposal[] = [];
  for (const proposal of answer.proposals) {
    const why = dropReason(proposal, kept, plan.cards);
    if (why) dropped.push({ idea: proposal.title, key: proposal.key, ...why });
    else kept.push(proposal);
  }
  const made = kept.map((p) => ({ key: p.key, change: newCard(p, plan, ctx) }));
  const summary: PreventionMade[] = made.map(({ key, change }) => ({
    cardId: change.card.id,
    key,
    title: change.card.title,
  }));
  const { costUsd } = plan;
  const result = { made: summary, dropped, costUsd, base: plan.base, commit: plan.commit };
  return [
    ...made.map((m) => m.change),
    {
      card: failed,
      events: [{ ...base(failed, analysis, ctx), type: 'prevention.analysed', ...result }],
      analyses: [{ ...analysis, status: 'done', result: { kind: 'done', ...result } }],
    },
  ];
}

function dropReason(
  proposal: PreventionProposal,
  kept: readonly PreventionProposal[],
  cards: readonly Card[],
): Pick<DroppedIdea, 'why' | 'duplicateOf'> | undefined {
  if (kept.some((k) => k.key === proposal.key)) return { why: 'Its key repeats an idea earlier in the answer' };
  const open = cards.find(
    (c) => c.prevention?.key === proposal.key && c.column !== 'done' && c.away?.kind !== 'deleted',
  );
  if (open) return { why: `Already open as card ${open.id}`, duplicateOf: open.id };
  if (kept.length >= PREVENTION_CAP) return { why: `Over the cap of ${String(PREVENTION_CAP)} cards per failure` };
  return undefined;
}

function newCard(proposal: PreventionProposal, plan: PreventionPlan, ctx: EventContext): Change {
  const { failed, analysis } = plan;
  return createCard(
    {
      title: proposal.title,
      goal: preventionGoal(proposal, failed, analysis),
      work: failed.work,
      ...(failed.projectId === undefined ? {} : { projectId: failed.projectId }),
      tasks: plan.tasks,
      template: PREVENTION_TEMPLATE,
      prevention: { cardId: failed.id, taskId: analysis.taskId, key: proposal.key },
    },
    ctx,
  );
}
