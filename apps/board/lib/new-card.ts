import type { AgentView, TemplateView } from '@agent-board/events';

/** A choice in the create form: a chain template, or a single agent. */
export interface ChainChoice {
  readonly value: string;
  readonly label: string;
  readonly hint: string;
}

/** The create form's choices: templates first, as their chain of agents, then each agent alone. */
export function chainChoices(
  templates: readonly TemplateView[],
  agents: readonly Pick<AgentView, 'name' | 'summary'>[],
): ChainChoice[] {
  return [
    ...templates.map((t) => ({
      value: `template:${t.name}`,
      label: `${t.name}: ${t.tasks.map((task) => task.agent).join(' → ')}`,
      hint: t.summary,
    })),
    ...agents.map((a) => ({ value: `agent:${a.name}`, label: `${a.name} alone`, hint: a.summary })),
  ];
}

export interface NewCardInput {
  readonly title: string;
  readonly goal: string;
  /** General work has no repo; repo work is the default. */
  readonly work?: 'general';
  /** The project the card belongs to; repo work runs in its folder. */
  readonly projectId?: string;
  readonly template?: string;
  readonly agent?: string;
}

/** Where a new card works: general work or the project's repo, and its project, if one is picked. */
export interface CardPlace {
  readonly general?: boolean;
  readonly projectId?: string;
}

/**
 * The request for a new card from the form's fields: the choice names either a template or an agent, `general`
 * asks for general work, with no repo, and an empty project id means no project.
 */
export function newCardInput(title: string, goal: string, choice: string, place: CardPlace = {}): NewCardInput {
  const base = {
    title,
    goal,
    ...(place.general ? { work: 'general' as const } : {}),
    ...(place.projectId ? { projectId: place.projectId } : {}),
  };
  if (choice.startsWith('template:')) return { ...base, template: choice.slice('template:'.length) };
  if (choice.startsWith('agent:')) return { ...base, agent: choice.slice('agent:'.length) };
  return base;
}

/** The form's choice between the two kinds of work. */
export const WORK_CHOICES = [
  { value: 'repo', label: "The project's repo" },
  { value: 'general', label: 'No repo: files and a report' },
] as const;
