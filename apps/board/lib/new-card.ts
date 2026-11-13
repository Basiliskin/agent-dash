import type { AgentView, TemplateView } from '@agent-board/events';

/** A choice in the create form: a chain template, or a single agent. */
export interface ChainChoice {
  readonly value: string;
  readonly label: string;
  readonly hint: string;
}

/** The create form's choices: templates first, as their chain of agents, then each agent alone. */
export function chainChoices(templates: readonly TemplateView[], agents: readonly AgentView[]): ChainChoice[] {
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
  readonly template?: string;
  readonly agent?: string;
}

/** The request for a new card from the form's fields; the choice names either a template or an agent. */
export function newCardInput(title: string, goal: string, choice: string): NewCardInput {
  if (choice.startsWith('template:')) return { title, goal, template: choice.slice('template:'.length) };
  if (choice.startsWith('agent:')) return { title, goal, agent: choice.slice('agent:'.length) };
  return { title, goal };
}
