import type { AgentView, CheckpointThen, TemplateView } from '@agent-board/events';

/**
 * One task of a chain composed in the New card dialog: its agent, what it does, and whether the card stops for the
 * user after it. The last task is never a checkpoint, since the card stops there anyway.
 */
export interface ComposedStep {
  readonly agent: string;
  readonly title: string;
  readonly checkpoint?: CheckpointThen;
}

/** What a new card's chain is, from the composed steps: what the server is sent. */
export type ChainPick =
  | { readonly template: string }
  | { readonly agent: string }
  | { readonly tasks: readonly ComposedStep[] }
  | Record<string, never>;

/** The template's steps, to change in the composer. */
export function templateSteps(template: TemplateView): ComposedStep[] {
  return template.tasks.map((t) => ({ ...t }));
}

/**
 * A new step's title: what the first template with that agent calls its task, such as "Check it in a browser", so a
 * composed chain reads like the templates; an agent in no template gets "Work as the <agent>".
 */
export function stepTitle(agent: string, templates: readonly TemplateView[]): string {
  const task = templates.flatMap((t) => t.tasks).find((t) => t.agent === agent);
  return task?.title ?? `Work as the ${agent}`;
}

/** The agents, as far as a new step needs them: whether the card stops after each one's tasks by default. */
export type StopDefaults = readonly Pick<AgentView, 'name' | 'checkpoint'>[];

/** The checkpoint a new step for the agent gets: its agent's default, such as the prototyper's; none for most. */
export function agentStop(agent: string, agents: StopDefaults): CheckpointThen | undefined {
  return agents.find((a) => a.name === agent)?.checkpoint;
}

/** The step, stopping after it when its agent stops by default and it does not stop already. */
export function withAgentStop<S extends ComposedStep>(step: S, agents: StopDefaults): S {
  const checkpoint = step.checkpoint ?? agentStop(step.agent, agents);
  return checkpoint === undefined ? step : { ...step, checkpoint };
}

/**
 * Adds the agent's step at the end. The step that was last could not stop the card, so it now gets its agent's
 * default stop, as the new step does once another follows it.
 */
export function addStep(
  steps: readonly ComposedStep[],
  agent: string,
  templates: readonly TemplateView[],
  agents: StopDefaults,
): ComposedStep[] {
  const added = withAgentStop({ agent, title: stepTitle(agent, templates) }, agents);
  const before = steps.map((step, i) => (i === steps.length - 1 ? withAgentStop(step, agents) : step));
  return lastIsNoStop([...before, added]);
}

/** Removes a step; the one left last stops being a checkpoint. */
export function removeStep(steps: readonly ComposedStep[], index: number): ComposedStep[] {
  return lastIsNoStop(steps.filter((_, i) => i !== index));
}

/** Makes a step a checkpoint, starting the next task fresh, or no longer one. The last step cannot be one. */
export function toggleCheckpoint(steps: readonly ComposedStep[], index: number): ComposedStep[] {
  return lastIsNoStop(
    steps.map((step, i) => {
      if (i !== index) return step;
      const { checkpoint, ...rest } = step;
      return checkpoint === undefined ? { ...rest, checkpoint: 'fresh' as const } : rest;
    }),
  );
}

function lastIsNoStop(steps: ComposedStep[]): ComposedStep[] {
  const last = steps.at(-1);
  if (last?.checkpoint === undefined) return steps;
  return [...steps.slice(0, -1), { agent: last.agent, title: last.title }];
}

/** Whether the template's chain starts with the composed agents, in order. Every template starts like no steps. */
export function startsLike(template: TemplateView, steps: readonly ComposedStep[]): boolean {
  return steps.every((step, i) => template.tasks[i]?.agent === step.agent);
}

/** The template whose chain is the composed one: the same agents, stopping after the same ones. */
export function exactTemplate(
  templates: readonly TemplateView[],
  steps: readonly ComposedStep[],
): TemplateView | undefined {
  return templates.find((t) => t.tasks.length === steps.length && steps.every((step, i) => sameStep(t, i, step)));
}

function sameStep(template: TemplateView, index: number, step: ComposedStep): boolean {
  const task = template.tasks[index];
  return task?.agent === step.agent && task.checkpoint === step.checkpoint;
}

/**
 * What the card gets: the template the steps match, one agent alone, or the steps as a chain for this card only. No
 * steps sends nothing, and the server gives the card its default agent.
 */
export function chainPick(steps: readonly ComposedStep[], templates: readonly TemplateView[]): ChainPick {
  const template = exactTemplate(templates, steps);
  if (template !== undefined) return { template: template.name };
  const [only] = steps;
  if (only !== undefined && steps.length === 1) return { agent: only.agent };
  if (steps.length === 0) return {};
  return { tasks: steps };
}

/** A name a template file can have, from what the user typed: "Grill & plan" is "grill-plan". */
export function templateName(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^[^a-z]+|-+$/g, '');
}

/** The body of `POST /templates`. */
export interface NewTemplateBody {
  readonly name: string;
  readonly summary: string;
  readonly tasks: readonly ComposedStep[];
}

/**
 * A new template from the composed steps: its file name from the name typed, and a summary written the way the
 * templates' are, its agents then what it is for, such as "griller → planner: for planning only".
 */
export function newTemplateBody(name: string, when: string, steps: readonly ComposedStep[]): NewTemplateBody {
  return {
    name: templateName(name),
    summary: `${steps.map((s) => s.agent).join(' → ')}: ${when.trim()}`,
    tasks: steps,
  };
}

/** Why the composed chain cannot be saved as a template yet, or nothing when it can. */
export function templateProblem(
  name: string,
  when: string,
  steps: readonly ComposedStep[],
  templates: readonly TemplateView[],
): string | undefined {
  const file = templateName(name);
  if (steps.length === 0) return 'Add an agent first';
  if (file === '') return 'Give it a name';
  if (templates.some((t) => t.name === file)) return `There is already a template named ${file}`;
  if (when.trim() === '') return 'Say what it is for';
  return undefined;
}
