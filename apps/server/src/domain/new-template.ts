import type { ChainStep, TemplateSaved } from '@agent-board/events';
import { DomainError, USER, type EventContext } from './card.js';

/** A template's name, which is also its file's: lowercase letters, digits and dashes. */
export const TEMPLATE_NAME = /^[a-z][a-z0-9-]*$/;

/** A template the user composed in the New card dialog, as they confirmed it. */
export interface NewTemplateInput {
  readonly name: string;
  readonly summary: string;
  readonly tasks: readonly ChainStep[];
}

/** A checked new template: a free name, a summary, and its chain. */
export interface NewTemplate {
  readonly name: string;
  readonly summary: string;
  readonly tasks: readonly ChainStep[];
}

/**
 * A chain the user composed, for one card or for a template: at least one task, each naming an agent and saying
 * what it does. The last task cannot be a checkpoint, since the card stops there anyway.
 */
export function chainSteps(steps: readonly ChainStep[]): ChainStep[] {
  if (steps.length === 0) throw new DomainError('A chain needs at least one task');
  const tasks = steps.map((step) => {
    const agent = step.agent.trim();
    const title = step.title.trim();
    if (agent === '') throw new DomainError('Each task of the chain needs an agent');
    if (title === '') throw new DomainError('Each task of the chain needs a title');
    return { agent, title, ...(step.checkpoint === undefined ? {} : { checkpoint: step.checkpoint }) };
  });
  if (tasks.at(-1)?.checkpoint !== undefined) {
    throw new DomainError('The last task cannot be a checkpoint: the card stops there anyway');
  }
  return tasks;
}

/** Checks a new template the way the template reader would read it, against the names taken now. */
export function newTemplate(input: NewTemplateInput, taken: readonly string[]): NewTemplate {
  const name = input.name.trim();
  if (!TEMPLATE_NAME.test(name)) {
    throw new DomainError('A template name needs lowercase letters, digits and dashes, starting with a letter');
  }
  if (taken.includes(name)) throw new DomainError(`There is already a template named ${name}`);
  const summary = input.summary.trim();
  if (summary === '') throw new DomainError('A template needs a line saying what it is for');
  return { name, summary, tasks: chainSteps(input.tasks) };
}

/** The event for making a template's file. */
export function templateSaved(template: NewTemplate, ctx: EventContext): TemplateSaved {
  return {
    id: ctx.nextId(),
    type: 'template.saved',
    at: ctx.at,
    name: template.name,
    actor: USER,
    summary: template.summary,
    tasks: template.tasks.map((task) => ({ ...task })),
  };
}
